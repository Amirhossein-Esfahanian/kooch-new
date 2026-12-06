using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService(
    KoochDbContext dbContext,
    IReservationAvailabilityService availabilityService,
    IReservationPricingService pricingService,
    IReservationNumberGenerator reservationNumberGenerator,
    INotificationService notificationService,
    IReservationNotificationDispatcher notificationDispatcher,
    IAuditLogService auditLogService,
    IPermissionService permissionService,
    IPropertyAuthorizationService propertyAuthorizationService,
    IReservationStatusWorkflow statusWorkflow,
    IEffectiveAvailabilityService effectiveAvailabilityService,
    IHostEnvironment hostEnvironment,
    CancellationFinancialResolutionService? financialResolutionService = null,
    AdminManualPaymentService? receivedPaymentService = null) : IReservationService
{
    private const decimal MaximumStoredAmount = 9999999999999999.99m;

    public async Task ApplyPropertyGuestPhoneVisibilityAsync(
        int propertyId,
        ReservationResponse response,
        CancellationToken cancellationToken = default)
    {
        var showPhone = await dbContext.Properties.AsNoTracking()
            .Where(property => property.Id == propertyId)
            .Select(property => property.ShowGuestPhoneToPropertyUsers)
            .SingleOrDefaultAsync(cancellationToken);
        if (!showPhone) response.GuestMobile = null;
    }

    public async Task<PagedResult<ReservationListItemResponse>> SearchAsync(
        ReservationListQuery query,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        var allowedPropertyIds = await GetAdminReadablePropertyIdsAsync(currentUser.UserId, cancellationToken);
        return await SearchInternalAsync(query, null, null, allowedPropertyIds, cancellationToken,
            includePendingCancellationRequest: true, includeOrderSummary: true, preparationUser: currentUser);
    }

    private async Task<List<int>> GetAdminReadablePropertyIdsAsync(int userId, CancellationToken cancellationToken)
    {
        var propertyIds = await propertyAuthorizationService.GetAccessiblePropertiesAsync(
            userId,
            cancellationToken);
        var allowedPropertyIds = new List<int>();
        foreach (var propertyId in propertyIds)
        {
            if (await propertyAuthorizationService.HasPropertyPermissionAsync(
                    userId,
                    propertyId,
                    "bookings.view",
                    cancellationToken))
            {
                allowedPropertyIds.Add(propertyId);
            }
        }

        return allowedPropertyIds;
    }

    public async Task ApplyAdminOrderSummaryAsync(ReservationResponse response,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default)
    {
        response.BookingSessionCode = null;
        response.LinkedReservationCount = null;
        if (response.BookingSessionId is not { } sessionId) return;
        var allowed = await GetAdminReadablePropertyIdsAsync(currentUser.UserId, cancellationToken);
        var summaries = await ReadAdminOrderSummariesAsync([sessionId], allowed, cancellationToken);
        if (summaries.TryGetValue(sessionId, out var summary))
        {
            response.BookingSessionCode = summary.Code;
            response.LinkedReservationCount = summary.Count;
        }
    }

    private async Task<Dictionary<int, (string Code, int Count)>> ReadAdminOrderSummariesAsync(
        int[] sessionIds, IReadOnlyCollection<int>? allowedPropertyIds, CancellationToken cancellationToken)
    {
        var sessions = dbContext.BookingSessions.AsNoTracking().Where(session => sessionIds.Contains(session.Id));
        // The list and direct details share the same all-members scope check.
        if (allowedPropertyIds is not null)
            sessions = sessions.Where(session => allowedPropertyIds.Contains(session.PropertyId) && !session.Reservations.Any(reservation =>
                !allowedPropertyIds.Contains(reservation.PropertyId)));
        var rows = await sessions.Select(session => new
            { session.Id, session.SessionCode, Count = session.Reservations.Count() }).ToListAsync(cancellationToken);
        return rows.ToDictionary(row => row.Id, row => (row.SessionCode, row.Count));
    }

    public async Task<PagedResult<ReservationListItemResponse>> SearchByPropertyAsync(
        int propertyId,
        ReservationListQuery query,
        CancellationToken cancellationToken = default)
    {
        return await SearchInternalAsync(query, propertyId, null, null, cancellationToken);
    }

    public async Task<ReservationResponse> GetByIdAsync(
        int reservationId,
        int? propertyId = null,
        CancellationToken cancellationToken = default)
    {
        var reservation = await ReservationQuery()
            .SingleOrDefaultAsync(item =>
                    item.Id == reservationId &&
                    (!propertyId.HasValue || item.PropertyId == propertyId.Value),
                cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        reservation = await ExpireAndReloadIfNeededAsync(reservation, cancellationToken);
        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        if (propertyId.HasValue && !reservation.Property.ShowGuestPhoneToPropertyUsers)
        {
            response.GuestMobile = null;
        }
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        response.CouponDiscountAmount = await dbContext.CouponUsages.AsNoTracking()
            .Where(usage => usage.ReservationId == reservationId)
            .SumAsync(usage => (decimal?)usage.DiscountAmount, cancellationToken) ?? 0;

        response.PaidAmount = await ReservationPaymentBalance.PaidAsync(dbContext, reservation.Id, cancellationToken);
        response.RemainingAmount = Math.Max(0, reservation.FinalAmount - response.PaidAmount);
        response.IsPaymentEligible = !ReservationPaymentFlow.RequiresSessionPayment(reservation) &&
            IsPaymentEligible(reservation.Status, reservation.PaymentExpiresAtUtc, response.RemainingAmount, DateTime.UtcNow) &&
            !await ManualPaymentReviewProtection.PendingReceipts(dbContext)
                .AnyAsync(payment => payment.ReservationId == reservation.Id, cancellationToken) &&
            !await ManualOrderPaymentLink.HasOverlappingAttemptAsync(dbContext, [reservation.Id], null, cancellationToken);
        response.PayableAmount = response.IsPaymentEligible ? response.RemainingAmount : 0;
        if (await HasPendingCancellationRequestAsync(reservation.Id, cancellationToken))
            response.AllowedStatusTransitions = response.AllowedStatusTransitions.Where(status => status != ReservationStatus.Completed).ToArray();

        return response;
    }

    public async Task<ReservationCancellationFinancialStateResponse> GetCancellationFinancialStateAsync(
        int reservationId, CancellationToken cancellationToken = default)
    {
        if (await dbContext.ReservationFinancialSnapshots.AsNoTracking().AnyAsync(s => s.ReservationId == reservationId, cancellationToken))
            return await CancellationFunding.ReadAsync(dbContext, reservationId, DateTime.UtcNow, cancellationToken);
        var reservation = await dbContext.Reservations.AsNoTracking()
            .Where(r => r.Id == reservationId)
            .Select(r => new { r.PropertyId, r.BookingSessionId, r.Status })
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        // Match the successful direct-payment or booking-session allocation used by cancellation resolution.
        var paymentIds = await dbContext.Payments.IgnoreQueryFilters().AsNoTracking()
            .Where(p => p.Status == PaymentStatus.Successful &&
                (p.ReservationId == reservationId || dbContext.PaymentItems.IgnoreQueryFilters()
                    .Any(i => i.PaymentId == p.Id && i.ReservationId == reservationId)))
            .Select(p => p.Id).Take(2).ToListAsync(cancellationToken);
        if (paymentIds.Count > 1)
            throw new InvalidOperationException("Multiple successful payment allocations exist for this reservation.");

        var resolution = await dbContext.CancellationFinancialResolutions.IgnoreQueryFilters().AsNoTracking()
            .SingleOrDefaultAsync(r => r.ReservationId == reservationId, cancellationToken);
        var refund = await dbContext.RefundRecords.IgnoreQueryFilters().AsNoTracking()
            .SingleOrDefaultAsync(r => r.ReservationId == reservationId, cancellationToken);
        if (paymentIds.Count == 0)
        {
            if (resolution is not null || refund is not null)
                throw new InvalidOperationException("Cancellation financial history has no successful payment allocation.");
            return new ReservationCancellationFinancialStateResponse { PaidCancellation = false };
        }

        var payment = await dbContext.Payments.IgnoreQueryFilters().AsNoTracking()
            .SingleAsync(p => p.Id == paymentIds[0], cancellationToken);
        var item = await dbContext.PaymentItems.IgnoreQueryFilters().AsNoTracking()
            .SingleOrDefaultAsync(i => i.PaymentId == payment.Id && i.ReservationId == reservationId, cancellationToken);
        if (payment.ReservationId.HasValue
            ? payment.ReservationId != reservationId || payment.BookingSessionId.HasValue || item is not null
            : !payment.BookingSessionId.HasValue || item is null || payment.BookingSessionId != reservation.BookingSessionId)
            throw new InvalidOperationException("Payment allocation linkage is inconsistent.");
        var gross = item?.AllocatedAmount ?? payment.Amount;
        var currency = item?.Currency ?? payment.Currency;
        if (gross <= 0 || decimal.Round(gross, 2) != gross || gross > payment.Amount ||
            string.IsNullOrWhiteSpace(currency) || currency.Length != 3 || currency != payment.Currency)
            throw new InvalidOperationException("Payment allocation amount or currency is inconsistent.");

        var state = new ReservationCancellationFinancialStateResponse
        {
            PaidCancellation = true, GrossPaidAmount = gross, Currency = currency
        };
        if (resolution is not null)
        {
            if (reservation.Status != ReservationStatus.Cancelled || resolution.PaymentId != payment.Id ||
                resolution.PaymentItemId != item?.Id || resolution.PropertyId != reservation.PropertyId ||
                resolution.GrossPaidAmount != gross || resolution.Currency != currency ||
                resolution.GuestRefundAmount < 0 || resolution.FinalPropertyShare < 0 ||
                resolution.FinalKoochShare < 0 ||
                resolution.GuestRefundAmount + resolution.FinalPropertyShare + resolution.FinalKoochShare != gross ||
                refund is not null && (refund.CancellationFinancialResolutionId != resolution.Id ||
                    refund.PaymentId != payment.Id || refund.PaymentItemId != item?.Id ||
                    refund.Amount != resolution.GuestRefundAmount || refund.Currency != currency))
                throw new InvalidOperationException("Cancellation financial resolution and refund history are inconsistent.");

            state.Mode = resolution.Mode;
            state.GrossPaidAmount = resolution.GrossPaidAmount;
            state.Currency = resolution.Currency;
            state.GuestRefundAmount = resolution.GuestRefundAmount;
            state.FinalPropertyShare = resolution.FinalPropertyShare;
            state.FinalKoochShare = resolution.FinalKoochShare;
            state.RefundPending = resolution.GuestRefundAmount > 0 && refund is null;
        }
        else if (refund is not null)
        {
            if (refund.CancellationFinancialResolutionId.HasValue || refund.PaymentId != payment.Id ||
                refund.PaymentItemId != item?.Id || refund.PropertyId != reservation.PropertyId ||
                refund.Amount != gross || refund.Currency != currency)
                throw new InvalidOperationException("Legacy refund and payment allocation history are inconsistent.");
            state.AlreadyHandledByLegacyRefundV1 = true;
        }
        else if (reservation.Status == ReservationStatus.Cancelled)
            throw new InvalidOperationException("Paid cancelled reservation has no financial resolution or legacy refund.");

        return state;
    }

    public async Task<PagedResult<ReservationListItemResponse>> SearchByGuestUserAsync(
        int userId,
        ReservationListQuery query,
        CancellationToken cancellationToken = default)
    {
        var result = await SearchInternalAsync(query, null, userId, null, cancellationToken);
        var ids = result.Items.Select(row => row.ReservationId).ToArray();
        var owned = await dbContext.Reservations.AsNoTracking().ForGuestUser(userId)
            .Where(row => ids.Contains(row.Id)).ToDictionaryAsync(row => row.Id, cancellationToken);
        foreach (var row in result.Items)
        {
            var reservation = owned[row.ReservationId];
            row.PaidAmount = await ReservationPaymentBalance.PaidAsync(dbContext, row.ReservationId, cancellationToken);
            row.RemainingAmount = Math.Max(0, row.FinalAmount - row.PaidAmount);
            row.IsPaymentEligible =
                !reservation.PaidAtUtc.HasValue && row.PaidAmount == 0 &&
                IsPaymentEligible(row.Status, row.PaymentExpiresAtUtc, row.RemainingAmount, DateTime.UtcNow) &&
                await ReservationLinkPayment.CollectionBlockAsync(dbContext, row.ReservationId, cancellationToken) is null;
        }
        return result;
    }

    public async Task<ReservationResponse> GetByIdForGuestUserAsync(
        int userId,
        int reservationId,
        CancellationToken cancellationToken = default)
    {
        var reservation = await ReservationQuery().ForGuestUser(userId)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        reservation = await ExpireAndReloadIfNeededAsync(reservation, cancellationToken);
        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        RedactUnownedLegacyTraveler(response, reservation, userId);
        await ApplyGuestPropertyImageAsync(response, reservation, cancellationToken);
        await ApplyGuestPaymentSummaryAsync(response, reservation, userId, DateTime.UtcNow, cancellationToken);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        RedactGuestInternalPaymentMetadata(response, reservation);
        response.CouponDiscountAmount = await dbContext.CouponUsages.AsNoTracking()
            .Where(usage => usage.ReservationId == reservationId)
            .SumAsync(usage => (decimal?)usage.DiscountAmount, cancellationToken) ?? 0;

        return response;
    }

    public async Task<ReservationResponse> GetByNumberForGuestUserAsync(
        int userId,
        string reservationNumber,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(reservationNumber))
        {
            throw new KeyNotFoundException("Reservation not found.");
        }

        var normalizedReservationNumber = reservationNumber.Trim();
        var reservation = await ReservationQuery().ForGuestUser(userId)
            .SingleOrDefaultAsync(item => item.ReservationNumber == normalizedReservationNumber, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        reservation = await ExpireAndReloadIfNeededAsync(reservation, cancellationToken);
        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        RedactUnownedLegacyTraveler(response, reservation, userId);
        await ApplyGuestPropertyImageAsync(response, reservation, cancellationToken);
        await ApplyGuestPaymentSummaryAsync(response, reservation, userId, DateTime.UtcNow, cancellationToken);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        RedactGuestInternalPaymentMetadata(response, reservation);
        response.CouponDiscountAmount = await dbContext.CouponUsages.AsNoTracking()
            .Where(usage => usage.ReservationId == reservation.Id)
            .SumAsync(usage => (decimal?)usage.DiscountAmount, cancellationToken) ?? 0;

        return response;
    }

    public async Task<ManualBookingCreateResponse> CreateAsync(
        ReservationCreateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        await EnsureAdminReservationPermissionAsync(
            currentUser,
            request.PropertyId,
            "bookings.create",
            cancellationToken);
        ValidateDateRange(request.CheckInDate, request.CheckOutDate);
        if (request.Status.HasValue &&
            ReservationStatusNormalizer.Normalize(request.Status.Value) == ReservationStatus.Confirmed)
        {
            throw new InvalidOperationException(
                "A reservation cannot be created as confirmed without a successful payment.");
        }

        if (request.Adults < 1 || request.Children < 0 || request.ChildAges is null ||
            request.ChildAges.Count != request.Children || request.ChildAges.Any(age => age is < 0 or > 17))
            throw new ArgumentException("Guest counts and child ages are invalid.");

        var received = request.ReceivedPayment;
        var negotiated = request.NegotiatedPrices ?? throw new ArgumentException("Negotiated prices are invalid.");
        if (negotiated.Count > 0)
        {
            await EnsureAdminReservationPermissionAsync(currentUser, request.PropertyId, "bookings.edit", cancellationToken);
            if (negotiated.Count > 100 || negotiated.Any(item => item is null || item.UnitIndex < 0 || item.UnitIndex > 99 ||
                !item.Confirmed || string.IsNullOrWhiteSpace(item.Reason) || item.Reason.Trim().Length > 100 ||
                item.FinalAmount <= 0 || item.FinalAmount > MaximumStoredAmount || decimal.Round(item.FinalAmount, 2) != item.FinalAmount) ||
                negotiated.Select(item => item.UnitIndex).Distinct().Count() != negotiated.Count)
                throw new ArgumentException("نرخ توافقی باید مثبت، دارای دلیل حداکثر ۱۰۰ نویسه و صریحاً تأییدشده باشد.");
        }
        string? submissionKey = null;
        string? submissionHash = null;
        if (received is not null)
        {
            if (receivedPaymentService is null)
                throw new InvalidOperationException("Manual received-payment creation is not configured.");
            await receivedPaymentService.EnsureReceivedPaymentAccessAsync(currentUser.UserId, request.PropertyId, cancellationToken);
        }
        if (received is not null || negotiated.Count > 0)
        {
            submissionKey = BookingSessionService.NormalizeIdempotencyKey(received?.IdempotencyKey ?? request.IdempotencyKey);
            if (submissionKey is null || submissionKey.Length > 200)
                throw new ArgumentException("A submission idempotency key of up to 200 characters is required.");
            var hashRequest = JsonSerializer.SerializeToNode(request)!.AsObject();
            // Preserve hashes of received-payment submissions made before negotiated pricing existed.
            if (negotiated.Count == 0) hashRequest.Remove(nameof(request.NegotiatedPrices));
            if (request.IdempotencyKey is null) hashRequest.Remove(nameof(request.IdempotencyKey));
            submissionHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
                JsonSerializer.Serialize(new { Purpose = "AdminManualReceivedPaymentV1", Request = hashRequest }))));
        }

        // Use the same room-type lock order as checkout. All validation, authoritative
        // pricing and the graph save occur inside this transaction, before any notification.
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        if (submissionKey is not null)
        {
            // Same transaction-owned resource and persisted unique key as BookingSession creation.
            if (dbContext.Database.IsSqlServer())
            {
                var keyHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(submissionKey)));
                var resource = $"Kooch:BookingSession:{currentUser.UserId}:{keyHash}";
                await dbContext.Database.ExecuteSqlInterpolatedAsync($"""
                    DECLARE @result int;
                    EXEC @result = sys.sp_getapplock @Resource = {resource}, @LockMode = 'Exclusive',
                        @LockOwner = 'Transaction', @LockTimeout = 10000;
                    IF @result < 0 THROW 51000, 'Could not acquire the booking submission lock.', 1;
                    """, cancellationToken);
            }
            var previous = await dbContext.BookingSessions.IgnoreQueryFilters().AsNoTracking()
                .SingleOrDefaultAsync(session => session.ClientId == currentUser.UserId && session.IdempotencyKey == submissionKey,
                    cancellationToken);
            if (previous is not null)
            {
                if (previous.IsDeleted || previous.PropertyId != request.PropertyId || previous.RequestHash != submissionHash)
                    throw new InvalidOperationException("این شناسهٔ ثبت قبلاً با اطلاعات دیگری استفاده شده است.");
                var saved = await ReservationQuery().Where(reservation => reservation.BookingSessionId == previous.Id)
                    .OrderBy(reservation => reservation.Id).ToListAsync(cancellationToken);
                if (saved.Count == 0 || saved.Any(reservation => reservation.Source != ReservationSource.AdminCreated) ||
                    received is not null && !await dbContext.Payments.AsNoTracking().AnyAsync(payment => payment.BookingSessionId == previous.Id &&
                        payment.Channel == PaymentChannel.Manual && payment.Status == PaymentStatus.Successful &&
                        payment.IdempotencyKey == submissionKey, cancellationToken))
                    throw new InvalidOperationException("اطلاعات ثبت قبلی نیاز به بررسی دارد؛ دوباره ثبت نکنید.");
                await transaction.CommitAsync(cancellationToken);
                return new ManualBookingCreateResponse
                {
                    BookingSessionId = previous.Id, SessionCode = previous.SessionCode, Currency = previous.Currency, CurrencyLabel = previous.CurrencyLabel,
                    TotalAmount = saved.Sum(reservation => reservation.FinalAmount),
                    Reservations = saved.Select(reservation => ToResponse(reservation, reservation.Property,
                        reservation.RoomType, reservation.Guest)).ToArray()
                };
            }
        }
        var property = await PropertyApprovalWriteScope.LockApprovedForNewBookingAsync(
            dbContext, request.PropertyId, cancellationToken);
        var cancellationPolicy = request.CancellationPolicyId is { } policyId
            ? await dbContext.CancellationPolicies.AsNoTracking().SingleOrDefaultAsync(
                policy => policy.Id == policyId && policy.PropertyId == property.Id, cancellationToken)
                ?? throw new ArgumentException("شرایط لغو انتخاب‌شده متعلق به این اقامتگاه نیست یا در دسترس نیست.")
            : null;
        ReservationCancellationPolicy.ValidateReview(cancellationPolicy, request.CancellationPolicyReviewHash);
        var orderedRooms = await ResolveManualUnitsAsync(request, property.Id, cancellationToken);
        var identities = orderedRooms.Select(unit => (unit.RoomTypeId, unit.Id)).ToArray();
        foreach (var roomTypeId in orderedRooms.Select(room => room.RoomTypeId).Distinct().Order())
            await LockRoomTypeAsync(roomTypeId, cancellationToken);
        foreach (var roomId in orderedRooms.Where(unit => unit.Id.HasValue).Select(unit => unit.Id!.Value).Order())
        {
            if (dbContext.Database.IsSqlServer())
                _ = await dbContext.Rooms.FromSqlInterpolated(
                    $"SELECT * FROM Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {roomId}")
                    .AsNoTracking().SingleAsync(cancellationToken);
        }
        // Re-read protected attributes after acquiring creation locks.
        orderedRooms = await ResolveManualUnitsAsync(request, property.Id, cancellationToken);
        if (!identities.SequenceEqual(orderedRooms.Select(unit => (unit.RoomTypeId, unit.Id))))
            throw new InvalidOperationException("Selected rooms changed. Please select them again.");
        if (negotiated.Any(item => item.UnitIndex >= orderedRooms.Length ||
            orderedRooms[item.UnitIndex].RoomTypeId != item.RoomTypeId || orderedRooms[item.UnitIndex].Id != item.RoomId))
            throw new ManualBookingReviewChangedException();
        var guest = await dbContext.Guests.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == request.GuestId, cancellationToken)
            ?? throw new KeyNotFoundException("Guest not found.");
        var allocation = await AllocateManualGuestsAsync(property, orderedRooms.Select(room => room.RoomType).ToArray(),
            request.Adults, request.ChildAges, cancellationToken);

        var onRequest = new Dictionary<int, bool>();
        foreach (var group in orderedRooms.GroupBy(room => room.RoomTypeId))
        {
            var availability = await availabilityService.GetAvailabilityAsync(property.Id, group.Key,
                request.CheckInDate, request.CheckOutDate, group.Count(),
                excludedReservationId: null, cancellationToken: cancellationToken);
            ValidateAvailabilityForCreate(availability, group.Count());
            var effectiveRange = await effectiveAvailabilityService.GetRangeAsync([group.Key],
                request.CheckInDate, request.CheckOutDate, cancellationToken: cancellationToken);
            if (!effectiveRange.TryGetValue(group.Key, out var range) || !range.HasCapacityForFullRange(group.Count()))
                throw CapacityChangedException();
            await ValidateFinalCapacityAsync(group.Key, request.CheckInDate, request.CheckOutDate,
                group.Where(room => room.Id.HasValue).Select(room => room.Id!.Value).ToArray(), excludedReservationId: null,
                cancellationToken: cancellationToken);
            onRequest[group.Key] = availability.HasOnRequestNight;
            if (received is not null && (availability.HasOnRequestNight ||
                range.Nights.Values.Any(night => night.EffectiveStatus != AvailabilityStatus.Available || night.IsClosed)))
                throw new InvalidOperationException("ثبت دریافت کامل فقط برای تمام اتاق‌ها و شب‌های Available مجاز است.");
        }

        var now = DateTime.UtcNow;
        var session = new BookingSession
        {
            CurrencyLabel = await BookingCurrencyLabel.ReadAsync(dbContext, cancellationToken),
            ClientId = currentUser.UserId, GuestId = guest.Id, PropertyId = property.Id,
            CreatedByUserId = currentUser.UserId, IdempotencyKey = submissionKey, RequestHash = submissionHash
        };
        var responses = new List<ReservationResponse>();
        var originalAmounts = new List<decimal>();
        for (var index = 0; index < orderedRooms.Length; index++)
        {
            var room = orderedRooms[index];
            var occupants = allocation[index];
            var price = await pricingService.PreviewManualCreationPriceAsync(new ReservationPricePreviewRequest
            {
                PropertyId = property.Id, RoomTypeId = room.RoomTypeId,
                CheckInDate = request.CheckInDate, CheckOutDate = request.CheckOutDate,
                Adults = occupants.Adults, Children = occupants.ChildAges.Count,
                ChildAges = occupants.ChildAges, RoomCount = 1, GuestType = request.GuestType
            }, cancellationToken);
            if (price.PropertyId != property.Id || price.RoomTypeId != room.RoomTypeId ||
                price.FinalAmount < 0 || string.IsNullOrWhiteSpace(price.Currency))
                throw new InvalidOperationException("Invalid room pricing result.");
            if (index == 0) session.Currency = price.Currency;
            if (!string.Equals(session.Currency, price.Currency, StringComparison.Ordinal))
                throw new InvalidOperationException("All rooms in an order must use the same currency.");
            originalAmounts.Add(price.FinalAmount);
            var agreement = negotiated.SingleOrDefault(item => item.UnitIndex == index);
            if (agreement is not null && (agreement.OriginalAmount != price.FinalAmount || agreement.Currency != price.Currency))
                throw new ManualBookingReviewChangedException();
            var adjustment = agreement is null ? 0 : agreement.FinalAmount - price.FinalAmount;
            if (Math.Abs(adjustment) > MaximumStoredAmount) throw new ArgumentException("Manual adjustment is outside the supported range.");
            var status = request.Status ?? (onRequest[room.RoomTypeId]
                ? ReservationStatus.PendingApproval : ReservationStatus.Pending);
            statusWorkflow.ValidateManualCreationStatus(onRequest[room.RoomTypeId], status);
            var reservation = new Reservation
            {
                ClientId = currentUser.UserId, GuestId = guest.Id, PropertyId = property.Id,
                RoomTypeId = room.RoomTypeId, RoomId = room.Id,
                CheckInDate = request.CheckInDate, CheckOutDate = request.CheckOutDate,
                AdultCount = price.Adults, ChildCount = price.Children,
                TotalPrice = price.FinalAmount, BaseAmount = price.BaseAmount,
                DiscountAmount = price.DiscountAmount, ExtraGuestAmount = price.ExtraGuestAmount,
                ServiceFeeAmount = price.ServiceFeeAmount, ManualAdjustment = adjustment,
                FinalAmount = agreement?.FinalAmount ?? price.FinalAmount,
                Currency = price.Currency, Status = ReservationStatusNormalizer.Normalize(status),
                CurrencyLabel = session.CurrencyLabel,
                ApprovalExpiresAtUtc = status == ReservationStatus.PendingApproval
                    ? now.AddMinutes(await ReservationOwnerApprovalWindowSettings.GetMinutesAsync(dbContext, cancellationToken))
                    : null,
                Source = ReservationSource.AdminCreated, GuestNote = request.Notes,
                CreatedByUserId = currentUser.UserId
            };
            ReservationCancellationPolicy.Capture(reservation, cancellationPolicy, now);
            session.Reservations.Add(reservation);
            var response = ToResponse(reservation, property, room.RoomType, guest, request, price);
            response.RoomName = room.Room?.Name;
            responses.Add(response);
        }

        if ((received is not null || negotiated.Count > 0) && (request.ReviewedRoomAmounts is null ||
                !request.ReviewedRoomAmounts.SequenceEqual(originalAmounts)))
            throw new ManualBookingReviewChangedException();
        if (received is not null && (
                received.ConfirmedAmount != session.Reservations.Sum(item => item.FinalAmount) ||
                !string.Equals(received.Currency?.Trim(), session.Currency, StringComparison.OrdinalIgnoreCase)))
            throw new ManualBookingReviewChangedException();

        var codeGenerator = new BookingSessionCodeGenerator(dbContext);
        session.SessionCode = await codeGenerator.GenerateAsync(cancellationToken);
        var numbers = await reservationNumberGenerator.GenerateBatchAsync(orderedRooms.Length, now, cancellationToken);
        for (var index = 0; index < numbers.Count; index++)
            session.Reservations.ElementAt(index).ReservationNumber = numbers[index];
        dbContext.BookingSessions.Add(session);
        await codeGenerator.SaveWithSessionCodeRetryAsync(dbContext, reservationNumberGenerator, cancellationToken);
        foreach (var agreement in negotiated)
        {
            var row = session.Reservations.ElementAt(agreement.UnitIndex);
            auditLogService.Add(currentUser.UserId, AuditAction.PriceChanged, nameof(Reservation), row.Id, row.PropertyId,
                row.ReservationNumber, JsonSerializer.Serialize(new {
                    OldValue = 0m, NewValue = row.ManualAdjustment, Kind = "ManualCreationNegotiatedPrice",
                    Reason = agreement.Reason.Trim(), agreement.OriginalAmount, agreement.FinalAmount
                }));
        }
        if (negotiated.Count > 0) await dbContext.SaveChangesAsync(cancellationToken);
        if (received is not null)
        {
            await receivedPaymentService!.RecordCreationReceivedPaymentAsync(session, received, currentUser.UserId, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            // Return final paid values, never the pre-receipt Pending projection.
            var saved = await ReservationQuery().Where(reservation => reservation.BookingSessionId == session.Id)
                .OrderBy(reservation => reservation.Id).ToListAsync(cancellationToken);
            return new ManualBookingCreateResponse
            {
                BookingSessionId = session.Id, SessionCode = session.SessionCode, Currency = session.Currency, CurrencyLabel = session.CurrencyLabel,
                TotalAmount = saved.Sum(reservation => reservation.FinalAmount),
                Reservations = saved.Select(reservation => ToResponse(reservation, reservation.Property,
                    reservation.RoomType, reservation.Guest)).ToArray()
            };
        }
        for (var index = 0; index < orderedRooms.Length; index++)
        {
            var reservation = session.Reservations.ElementAt(index);
            responses[index].Id = reservation.Id;
            responses[index].ReservationId = reservation.Id;
            responses[index].ReservationNumber = reservation.ReservationNumber!;
            responses[index].BookingSessionId = session.Id;
            if (reservation.Status == ReservationStatus.PendingApproval)
                await notificationDispatcher.NotifyPendingApprovalAsync([reservation.Id], cancellationToken);
            else
                await ReservationGuestNotifications.SendExistingAsync(dbContext, notificationService, reservation,
                    CreateNotificationRequest(reservation, request, guest, onRequest[reservation.RoomTypeId]), cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        return new ManualBookingCreateResponse
        {
            BookingSessionId = session.Id, SessionCode = session.SessionCode,
            Currency = session.Currency, CurrencyLabel = session.CurrencyLabel, TotalAmount = session.Reservations.Sum(item => item.FinalAmount),
            Reservations = responses
        };
    }

    public async Task<ReservationPricePreviewResponse> PreviewManualBookingPriceAsync(
        ReservationPricePreviewRequest request, CancellationToken cancellationToken = default)
    {
        var hasManualSelections = request.ForManualCreation &&
            (request.RoomIds?.Count > 0 || request.RoomTypeSelections?.Count > 0);
        if (request.RoomCount == 1 && !hasManualSelections)
            return request.ForManualCreation
                ? await pricingService.PreviewManualCreationPriceAsync(request, cancellationToken)
                : await pricingService.PreviewReservationPriceAsync(request, cancellationToken);
        ValidateDateRange(request.CheckInDate, request.CheckOutDate);
        if (request.RoomCount is < 1 or > 100 || request.Children < 0 || request.ChildAges is null ||
            request.ChildAges.Count != request.Children)
            throw new ArgumentException("Room count and child ages are invalid.");
        var property = await dbContext.Properties.AsNoTracking().SingleOrDefaultAsync(p => p.Id == request.PropertyId, cancellationToken)
            ?? throw new KeyNotFoundException("Property not found.");
        RoomType[] types;
        if (hasManualSelections)
        {
            var units = await ResolveManualUnitsAsync(new ReservationCreateRequest
            {
                RoomIds = request.RoomIds!, RoomTypeSelections = request.RoomTypeSelections!
            }, property.Id, cancellationToken);
            if (units.Length != request.RoomCount)
                throw new ArgumentException("Room count must match the selected units.");
            types = units.Select(unit => unit.RoomType).ToArray();
        }
        else
        {
            var type = await dbContext.RoomTypes.AsNoTracking()
                .SingleOrDefaultAsync(t => t.Id == request.RoomTypeId && t.PropertyId == property.Id && t.IsActive, cancellationToken)
                ?? throw new KeyNotFoundException("Room type not found.");
            types = Enumerable.Repeat(type, request.RoomCount).ToArray();
        }
        var allocation = await AllocateManualGuestsAsync(property, types,
            request.Adults, request.ChildAges, cancellationToken);
        var prices = new List<ReservationPricePreviewResponse>();
        for (var index = 0; index < allocation.Count; index++)
        {
            var room = allocation[index];
            var perRoomRequest = new ReservationPricePreviewRequest
            {
                PropertyId = property.Id, RoomTypeId = types[index].Id, RatePlanId = request.RatePlanId,
                CheckInDate = request.CheckInDate, CheckOutDate = request.CheckOutDate, RoomCount = 1,
                Adults = room.Adults, Children = room.ChildAges.Count, ChildAges = room.ChildAges, GuestType = request.GuestType
            };
            prices.Add(request.ForManualCreation
                ? await pricingService.PreviewManualCreationPriceAsync(perRoomRequest, cancellationToken)
                : await pricingService.PreviewReservationPriceAsync(perRoomRequest, cancellationToken));
        }
        if (prices.Any(price => price.Currency != prices[0].Currency))
            throw new InvalidOperationException("All rooms in an order must use the same currency.");
        return new ReservationPricePreviewResponse
        {
            RoomPrices = prices.Select(price => new ManualRoomPricePreview(
                price.Adults, price.Children, price.FinalAmount, price.Currency)).ToArray(),
            PropertyId = property.Id, RoomTypeId = types[0].Id, GuestType = request.GuestType,
            CheckInDate = request.CheckInDate, CheckOutDate = request.CheckOutDate,
            NightsCount = request.CheckOutDate.DayNumber - request.CheckInDate.DayNumber, RoomCount = request.RoomCount,
            Adults = prices.Sum(price => price.Adults), Children = prices.Sum(price => price.Children), Currency = prices[0].Currency,
            BaseAmount = prices.Sum(price => price.BaseAmount), DiscountAmount = prices.Sum(price => price.DiscountAmount),
            ExtraGuestAmount = prices.Sum(price => price.ExtraGuestAmount), ChildAmount = prices.Sum(price => price.ChildAmount),
            ServiceFeeAmount = prices.Sum(price => price.ServiceFeeAmount), TaxAmount = prices.Sum(price => price.TaxAmount),
            FinalAmount = prices.Sum(price => price.FinalAmount),
            Nights = prices.SelectMany(price => price.Nights).GroupBy(night => night.Date).OrderBy(group => group.Key)
                .Select(group => new ReservationNightPriceSnapshot
                {
                    Date = group.Key, BasePrice = group.Sum(night => night.BasePrice),
                    ExtraGuestAmount = group.Sum(night => night.ExtraGuestAmount), ChildAmount = group.Sum(night => night.ChildAmount),
                    DiscountAmount = group.Sum(night => night.DiscountAmount), FinalAmount = group.Sum(night => night.FinalAmount)
                }).ToArray()
        };
    }

    private sealed record ManualBookingUnit(RoomType RoomType, Room? Room)
    {
        public int RoomTypeId => RoomType.Id;
        public int? Id => Room?.Id;
    }

    private async Task<ManualBookingUnit[]> ResolveManualUnitsAsync(ReservationCreateRequest request,
        int propertyId, CancellationToken ct)
    {
        if (request.RoomIds is null || request.RoomTypeSelections is null)
            throw new ArgumentException("Room selections are required.");
        var ids = request.RoomIds.Count > 0 ? request.RoomIds.ToArray()
            : request.RoomId > 0 ? [request.RoomId] : Array.Empty<int>();
        var selections = request.RoomTypeSelections;
        if (ids.Any(id => id <= 0) || ids.Distinct().Count() != ids.Length ||
            selections.Any(s => s is null || s.RoomTypeId <= 0 || s.Quantity is < 1 or > 100) ||
            selections.Select(s => s.RoomTypeId).Distinct().Count() != selections.Count ||
            ids.Length + selections.Sum(s => (long)s.Quantity) is < 1 or > 100)
            throw new ArgumentException("Select between 1 and 100 valid room units.");
        var rooms = await dbContext.Rooms.AsNoTracking().Include(r => r.RoomType)
            .Where(r => ids.Contains(r.Id)).ToListAsync(ct);
        if (rooms.Count != ids.Length || rooms.Any(r => !r.IsActive || !r.RoomType.IsActive || r.RoomType.TotalInventory <= 0))
            throw new KeyNotFoundException("An active selected room was not found.");
        if (rooms.Any(r => r.RoomType.PropertyId != propertyId || r.RoomType.InventoryMode != InventoryMode.NamedRooms))
            throw new ArgumentException("Named rooms must belong to this property and use NamedRooms inventory.");
        var typeIds = selections.Select(s => s.RoomTypeId).ToArray();
        var types = await dbContext.RoomTypes.AsNoTracking().Where(t => typeIds.Contains(t.Id)).ToListAsync(ct);
        if (types.Count != typeIds.Length || types.Any(t => !t.IsActive || t.TotalInventory <= 0 || t.PropertyId != propertyId ||
                t.InventoryMode != InventoryMode.TypeBasedInventory))
            throw new ArgumentException("Quantity selections require active TypeBased room types in this property.");
        return ids.Select(id => { var room = rooms.Single(r => r.Id == id); return new ManualBookingUnit(room.RoomType, room); })
            .Concat(selections.SelectMany(s => Enumerable.Repeat(new ManualBookingUnit(types.Single(t => t.Id == s.RoomTypeId), null), s.Quantity)))
            .ToArray();
    }

    private async Task<IReadOnlyList<RoomGuestAllocation>> AllocateManualGuestsAsync(Property property,
        IReadOnlyList<RoomType> types, int adults, IReadOnlyList<int> childAges, CancellationToken ct)
    {
        var resolver = new ChildPricingRuleResolver(dbContext);
        var rules = ChildOccupancyRules.FromResolved(resolver.Resolve(property.FreeChildAgeLimit,
            property.MaxFreeChildren, property.ChildPrice, await resolver.GetGlobalDefaultsAsync(ct)));
        var result = GuestRoomAllocator.Allocate(rules, adults, childAges, types.Select(type =>
            new GuestRoomTypeSelection(type.Id, new RoomTypeOccupancyCapacity(type.MaxAdults, type.MaxChildren,
                type.AllowExtraGuest, type.MaxExtraGuests), 1)).ToArray());
        if (!result.IsValid || result.Rooms.Any(room => room.Adults < 1))
            throw new InvalidOperationException("Guests cannot be accommodated in the selected rooms.");
        return result.Rooms;
    }

    public async Task<ReservationResponse> UpdateAsync(
        int reservationId,
        ReservationUpdateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        ValidateDateRange(request.CheckInDate, request.CheckOutDate);

        var reservation = await dbContext.Reservations
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Room)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsureAdminReservationPermissionAsync(
            currentUser,
            reservation.PropertyId,
            "bookings.edit",
            cancellationToken);

        if (IsTerminalReadOnly(reservation.Status))
        {
            throw new InvalidOperationException("Terminal reservations cannot be edited.");
        }

        if (reservation.TravelerSnapshotKind.HasValue)
        {
            if (request.GuestId.HasValue && request.GuestId != reservation.GuestId)
                throw new ArgumentException("A captured traveler's Guest association cannot be changed.");
        }
        else if (request.GuestId is null or <= 0)
        {
            throw new ArgumentException("Guest is required for a legacy reservation.");
        }

        if (IsLockedForFullEdit(reservation.Status))
        {
            EnsureLockedReservationOnlyNotes(reservation, request);
            var lockedStatusNotification = await ApplyRequestedStatusTransitionAsync(
                reservation,
                request.Status,
                currentUser,
                cancellationToken);
            reservation.GuestNote = request.Notes;
            reservation.UpdatedAtUtc = DateTime.UtcNow;
            reservation.UpdatedByUserId = currentUser.UserId;
            await using var lockedTransaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
            await dbContext.SaveChangesAsync(cancellationToken);
            await SendStatusNotificationAsync(
                reservation,
                lockedStatusNotification,
                cancellationToken);
            await lockedTransaction.CommitAsync(cancellationToken);
            return ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        }

        var roomType = await dbContext.RoomTypes.AsNoTracking()
            .SingleOrDefaultAsync(item =>
                    item.Id == request.RoomTypeId &&
                    item.PropertyId == reservation.PropertyId &&
                    item.IsActive,
                cancellationToken)
            ?? throw new KeyNotFoundException("Room type not found.");

        var guest = reservation.TravelerSnapshotKind.HasValue
            ? reservation.Guest
            : await dbContext.Guests.AsNoTracking()
                .SingleOrDefaultAsync(item => item.Id == request.GuestId, cancellationToken)
                ?? throw new KeyNotFoundException("Guest not found.");

        var selectedRoomIds = request.RoomIds.Distinct().ToList();
        var roomCount = selectedRoomIds.Count > 0 ? selectedRoomIds.Count : request.RoomCount;

        if (selectedRoomIds.Count > 0)
        {
            var validRoomCount = await dbContext.Rooms.AsNoTracking()
                .CountAsync(room =>
                        selectedRoomIds.Contains(room.Id) &&
                        room.RoomTypeId == request.RoomTypeId &&
                        room.IsActive,
                    cancellationToken);

            if (validRoomCount != selectedRoomIds.Count)
            {
                throw new ArgumentException("One or more selected rooms are invalid.");
            }
        }

        var availability = await availabilityService.GetAvailabilityAsync(
            reservation.PropertyId,
            request.RoomTypeId,
            request.CheckInDate,
            request.CheckOutDate,
            roomCount,
            excludedReservationId: reservationId,
            cancellationToken: cancellationToken);
        ValidateAvailabilityForCreate(availability, roomCount);
        await ValidateFinalCapacityAsync(
            request.RoomTypeId,
            request.CheckInDate,
            request.CheckOutDate,
            selectedRoomIds,
            excludedReservationId: reservationId,
            cancellationToken: cancellationToken);

        var pricePreview = await pricingService.PreviewReservationPriceAsync(
            new ReservationPricePreviewRequest
            {
                PropertyId = reservation.PropertyId,
                RoomTypeId = request.RoomTypeId,
                CheckInDate = request.CheckInDate,
                CheckOutDate = request.CheckOutDate,
                Adults = request.Adults,
                Children = request.Children,
                ChildAges = request.ChildAges,
                RoomCount = roomCount,
                GuestType = request.GuestType
            },
            cancellationToken);

        if (!reservation.TravelerSnapshotKind.HasValue)
            reservation.GuestId = request.GuestId;
        reservation.RoomTypeId = request.RoomTypeId;
        reservation.RoomId = selectedRoomIds.Count > 0 ? selectedRoomIds[0] : null;
        reservation.CheckInDate = request.CheckInDate;
        reservation.CheckOutDate = request.CheckOutDate;
        reservation.AdultCount = pricePreview.Adults;
        reservation.ChildCount = pricePreview.Children;
        reservation.TotalPrice = pricePreview.FinalAmount;
        reservation.BaseAmount = pricePreview.BaseAmount;
        reservation.DiscountAmount = pricePreview.DiscountAmount;
        reservation.ExtraGuestAmount = pricePreview.ExtraGuestAmount;
        reservation.ServiceFeeAmount = pricePreview.ServiceFeeAmount;
        reservation.FinalAmount = pricePreview.FinalAmount + reservation.ManualAdjustment;
        reservation.Currency = pricePreview.Currency;
        reservation.GuestNote = request.Notes;
        reservation.UpdatedAtUtc = DateTime.UtcNow;
        reservation.UpdatedByUserId = currentUser.UserId;

        var statusNotification = await ApplyRequestedStatusTransitionAsync(
            reservation,
            request.Status,
            currentUser,
            cancellationToken);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (reservation.Status == ReservationStatus.Rejected)
        {
            await AppendManualRejectionActivityAsync(reservation.Id, currentUser.UserId, cancellationToken);
        }
        await SendStatusNotificationAsync(reservation, statusNotification, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var response = ToResponse(reservation, reservation.Property, roomType, guest);
        response.GuestType = request.GuestType;
        response.RoomCount = pricePreview.RoomCount;
        response.ChildAmount = pricePreview.ChildAmount;
        response.TaxAmount = pricePreview.TaxAmount;
        return response;
    }

    public async Task<ReservationResponse> ApproveAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        var reservationSummary = await dbContext.Reservations.AsNoTracking()
            .Where(item => item.Id == reservationId)
            .Select(item => new
            {
                item.PropertyId,
                item.RoomTypeId,
                item.Status,
                item.Source,
                item.BookingSessionId
            })
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        if (!await CanApproveAsync(
                currentUser.UserId,
                currentUser.Role,
                reservationSummary.PropertyId,
                cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot approve this property's reservations.");
        }

        statusWorkflow.ValidateTransition(
            reservationSummary.Status,
            ReservationStatus.ApprovedAwaitingPayment);

        if (reservationSummary.BookingSessionId.HasValue &&
            reservationSummary.Source != ReservationSource.AdminCreated)
        {
            return await ApproveSessionReservationAsync(
                reservationId,
                reservationSummary.BookingSessionId.Value,
                currentUser,
                cancellationToken);
        }

        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        await LockRoomTypeAsync(reservationSummary.RoomTypeId, cancellationToken);
        var reservation = await LoadLockedReservationAsync(reservationId, cancellationToken);

        if (IsApprovalExpired(reservation, DateTime.UtcNow))
        {
            await ApplyOwnerApprovalTimeoutAsync(reservation, DateTime.UtcNow, cancellationToken);
            await dbContext.SaveChangesAsync(cancellationToken);
            await notificationDispatcher.NotifyOwnerApprovalTimeoutAsync(
                reservation.Id,
                cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            throw ApprovalDeadlineExpiredException();
        }

        statusWorkflow.ValidateTransition(
            reservation.Status,
            ReservationStatus.ApprovedAwaitingPayment);
        await ValidateApprovalCapacityAsync(reservation, cancellationToken);

        var statusNotification = await ApplyApprovalTransitionAsync(
            reservation,
            currentUser,
            cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
        await SendStatusNotificationAsync(reservation, statusNotification, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        return response;
    }

    private async Task<ReservationResponse> ApproveSessionReservationAsync(
        int reservationId,
        int bookingSessionId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        var roomTypeIds = await dbContext.Reservations.AsNoTracking()
            .Where(item => item.BookingSessionId == bookingSessionId)
            .Select(item => item.RoomTypeId)
            .Distinct()
            .Order()
            .ToListAsync(cancellationToken);
        foreach (var roomTypeId in roomTypeIds)
        {
            await LockRoomTypeAsync(roomTypeId, cancellationToken);
        }

        var reservations = await LoadLockedSessionReservationsAsync(
            bookingSessionId,
            cancellationToken);
        var reservation = reservations.SingleOrDefault(item => item.Id == reservationId)
            ?? throw new KeyNotFoundException("Reservation not found.");
        if (IsApprovalExpired(reservation, DateTime.UtcNow))
        {
            await ApplyOwnerApprovalTimeoutAsync(reservation, DateTime.UtcNow, cancellationToken);
            await dbContext.SaveChangesAsync(cancellationToken);
            await notificationDispatcher.NotifyOwnerApprovalTimeoutAsync(
                reservation.Id,
                cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            throw ApprovalDeadlineExpiredException();
        }
        statusWorkflow.ValidateTransition(
            reservation.Status,
            ReservationStatus.ApprovedAwaitingPayment);
        await ValidateApprovalCapacityAsync(reservation, cancellationToken);

        var completesApproval = reservations
            .Where(item => item.Id != reservationId)
            .All(item => item.Status == ReservationStatus.ApprovedAwaitingPayment);
        DateTime? commonDeadlineUtc = null;
        if (completesApproval)
        {
            commonDeadlineUtc = DateTime.UtcNow.AddMinutes(
                await ReservationPaymentWindowSettings.GetMinutesAsync(
                    dbContext,
                    cancellationToken));
        }

        var statusNotification = await ApplyApprovalTransitionAsync(
            reservation,
            currentUser,
            cancellationToken,
            commonDeadlineUtc);
        if (commonDeadlineUtc.HasValue)
        {
            foreach (var approvedReservation in reservations.Where(item =>
                         item.Status == ReservationStatus.ApprovedAwaitingPayment))
            {
                approvedReservation.PaymentExpiresAtUtc = commonDeadlineUtc;
            }
        }

        await dbContext.SaveChangesAsync(cancellationToken);
        await SendStatusNotificationAsync(reservation, statusNotification, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var response = ToResponse(
            reservation,
            reservation.Property,
            reservation.RoomType,
            reservation.Guest);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        return response;
    }

    public async Task<ReservationResponse> CancelAsync(
        int reservationId,
        ReservationCancellationRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        try { return await CancelCoreAsync(reservationId, request, currentUser, cancellationToken); }
        catch (DbUpdateException error) when (IsCancellationKeyCollision(error))
        {
            throw new InvalidOperationException("Cancellation idempotency key belongs to another reservation.", error);
        }
    }

    private async Task<ReservationResponse> CancelCoreAsync(
        int reservationId,
        ReservationCancellationRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken)
    {
        if (!request.Reason.HasValue)
        {
            throw new ArgumentException("Cancellation reason is required.");
        }
        if (!Enum.IsDefined(request.Reason.Value))
        {
            throw new ArgumentException("Cancellation reason is invalid.");
        }

        var explanation = request.Explanation?.Trim();
        if (string.IsNullOrWhiteSpace(explanation) || explanation.Length > 2000)
        {
            throw new ArgumentException("Cancellation explanation is required.");
        }

        var financial = request.FinancialResolution;
        var mode = financial?.Mode ?? CancellationFinancialResolutionMode.AutomaticFullRefundV1;
        if (!Enum.IsDefined(mode)) throw new ArgumentException("Cancellation financial mode is invalid.");
        if (mode == CancellationFinancialResolutionMode.AutomaticFullRefundV1 &&
            (financial?.GuestRefundAmount is not null || financial?.FinalPropertyShare is not null ||
             financial?.FinalKoochShare is not null))
            throw new ArgumentException("Automatic cancellation does not accept manual amounts.");
        var note = string.IsNullOrWhiteSpace(financial?.Note) ? null : financial.Note.Trim();
        if (note?.Length > 2000) throw new ArgumentException("Financial note cannot exceed 2000 characters.");
        var suppliedKey = request.IdempotencyKey?.Trim();
        if (suppliedKey is { Length: > 200 }) throw new ArgumentException("Cancellation idempotency key is too long.");
        if (suppliedKey is { Length: 0 }) suppliedKey = null;
        var fingerprint = CancellationFingerprint(request.Reason.Value, explanation, mode, financial, note);

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        // Serialize competing cancellations before loading state or invoking the finance resolver.
        await BookingFundingLock.ForReservationAsync(dbContext, reservationId, cancellationToken);
        if (dbContext.Database.IsSqlServer())
            _ = await dbContext.Reservations.FromSqlInterpolated(
                    $"SELECT * FROM [Reservations] WITH (UPDLOCK, HOLDLOCK) WHERE [Id] = {reservationId}")
                .IgnoreQueryFilters().AsNoTracking().Select(item => item.Id)
                .SingleOrDefaultAsync(cancellationToken);

        var reservation = await dbContext.Reservations
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsureAdminReservationPermissionAsync(
            currentUser,
            reservation.PropertyId,
            "bookings.cancel",
            cancellationToken);

        if (suppliedKey is not null)
        {
            var keyOwner = await dbContext.Reservations.IgnoreQueryFilters().AsNoTracking()
                .Where(item => item.CancellationIdempotencyKey == suppliedKey)
                .Select(item => (int?)item.Id).SingleOrDefaultAsync(cancellationToken);
            if (keyOwner.HasValue && keyOwner.Value != reservationId)
                throw new InvalidOperationException("Cancellation idempotency key belongs to another reservation.");
        }
        var paid = await dbContext.ReservationFinancialSnapshots.IgnoreQueryFilters().AnyAsync(s => s.ReservationId == reservationId, cancellationToken) ||
            await dbContext.Payments.IgnoreQueryFilters().AsNoTracking().AnyAsync(payment =>
            payment.Status == PaymentStatus.Successful &&
            (payment.ReservationId == reservationId || dbContext.PaymentItems.IgnoreQueryFilters()
                .Any(item => item.PaymentId == payment.Id && item.ReservationId == reservationId)), cancellationToken);
        if (paid && !await permissionService.HasPermissionAsync(currentUser.UserId,
                PermissionKey.ManagePayments, null, cancellationToken))
            throw new UnauthorizedAccessException("Paid cancellation requires ManagePayments.");

        if (reservation.Status == ReservationStatus.Cancelled)
        {
            if (suppliedKey is not null && reservation.CancellationIdempotencyKey == suppliedKey &&
                reservation.CancellationRequestFingerprint == fingerprint)
            {
                var replay = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
                replay.CancellationOutcome = await CancellationOutcomeAsync(reservationId, true, cancellationToken);
                await transaction.CommitAsync(cancellationToken);
                return replay;
            }
            throw new InvalidOperationException(reservation.CancellationIdempotencyKey == suppliedKey && suppliedKey is not null
                ? "Cancellation idempotency key was used with a different request."
                : "Reservation is already cancelled.");
        }

        if (paid)
        {
            if (suppliedKey is null) throw new ArgumentException("Paid cancellation requires an idempotency key.");
        }
        else if (financial is not null)
            throw new ArgumentException("Unpaid cancellation does not accept a financial resolution.");

        var key = suppliedKey ?? $"legacy-unpaid:{Guid.NewGuid():N}";

        statusWorkflow.ValidateTransition(reservation.Status, ReservationStatus.Cancelled);

        if (paid)
        {
            if (mode != CancellationFinancialResolutionMode.ManualFundingV2)
                await BookingWalletFunding.EnsureCashCancellationSupportedAsync(dbContext, reservationId, cancellationToken);
            var resolver = financialResolutionService ??
                throw new InvalidOperationException("Cancellation financial resolution service is not configured.");
            await resolver.ResolveAsync(new CancellationFinancialResolutionRequest
            {
                ReservationId = reservationId, Mode = mode, GuestRefundAmount = financial?.GuestRefundAmount,
                FinalPropertyShare = financial?.FinalPropertyShare, FinalKoochShare = financial?.FinalKoochShare,
                ForfeitedAmount = financial?.ForfeitedAmount, SourceDispositions = financial?.SourceDispositions,
                Reason = request.Reason.Value.ToString(), Note = note, IdempotencyKey = key
            }, currentUser.UserId, cancellationToken);
        }

        var now = DateTime.UtcNow;
        reservation.Status = ReservationStatus.Cancelled;
        reservation.CancellationReason = request.Reason.Value;
        reservation.CancellationNote = explanation;
        reservation.CancellationIdempotencyKey = key;
        reservation.CancellationRequestFingerprint = fingerprint;
        reservation.CancelledAtUtc = now;
        reservation.CancelledByUserId = currentUser.UserId;
        reservation.ChangedAtUtc = now;
        reservation.ChangedByUserId = currentUser.UserId;

        var pendingCancellationRequest = await dbContext.ReservationCancellationRequests
            .SingleOrDefaultAsync(item => item.ReservationId == reservationId &&
                item.Status == ReservationCancellationRequestStatus.Pending, cancellationToken);
        if (pendingCancellationRequest is not null)
        {
            pendingCancellationRequest.Status = ReservationCancellationRequestStatus.Resolved;
            pendingCancellationRequest.ResolvedAtUtc = now;
            pendingCancellationRequest.ResolvedByUserId = currentUser.UserId;
        }

        await new ReservationCashbackEntitlementService(dbContext)
            .VoidPendingForReservationAsync(reservationId, cancellationToken);

        await dbContext.SaveChangesAsync(cancellationToken);
        await new ReservationActivityService(dbContext, permissionService).AppendAsync(
            reservationId, currentUser.UserId, "Cancelled",
            ReservationActivityVisibility.PropertyVisible, "رزرو لغو شد",
            $"دلیل لغو: {CancellationActivityReason(request.Reason.Value)}",
            cancellationToken: cancellationToken);
        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        response.CancellationOutcome = await CancellationOutcomeAsync(reservationId, false, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        await ReservationGuestNotifications.SendExistingAsync(dbContext, notificationService, reservation,
            CreateReservationNotificationRequest(
                reservation,
                NotificationEventType.ReservationCancelled,
                $"Reservation {reservation.ReservationNumber} was cancelled."),
            cancellationToken);
        return response;
    }

    private static string CancellationActivityReason(ReservationCancellationReason reason) => reason switch
    {
        ReservationCancellationReason.GuestRequest => "درخواست مهمان",
        ReservationCancellationReason.NonPayment => "عدم پرداخت",
        ReservationCancellationReason.NoAvailability => "نبود ظرفیت",
        ReservationCancellationReason.PropertyRuleConflict => "تعارض با قوانین اقامتگاه",
        ReservationCancellationReason.DuplicateReservation => "رزرو تکراری",
        ReservationCancellationReason.InvalidGuestInformation => "اطلاعات نامعتبر مهمان",
        ReservationCancellationReason.PropertyMaintenanceOrForceMajeure => "تعمیرات اقامتگاه / شرایط اضطراری",
        ReservationCancellationReason.AdministrativeCorrection => "اصلاح اداری",
        ReservationCancellationReason.Other => "سایر موارد",
        ReservationCancellationReason.PaymentExpired => "انقضای مهلت پرداخت",
        _ => throw new ArgumentOutOfRangeException(nameof(reason))
    };

    private static string CancellationFingerprint(ReservationCancellationReason reason, string explanation,
        CancellationFinancialResolutionMode mode, ReservationCancellationFinancialRequest? financial, string? note)
    {
        if (mode != CancellationFinancialResolutionMode.ManualFundingV2 &&
            (financial?.SourceDispositions is not null || financial?.ForfeitedAmount is not null))
            throw new ArgumentException("Source decisions require ManualFundingV2.");
        // Preserve the exact historical V1 fingerprint bytes for replay of existing cancellations.
        if (mode != CancellationFinancialResolutionMode.ManualFundingV2)
        {
            var legacy = JsonSerializer.Serialize(new
            {
                Reason = (int)reason, Explanation = explanation, Mode = (int)mode,
                Guest = mode == CancellationFinancialResolutionMode.ManualOverride ? financial?.GuestRefundAmount?.ToString("F2", CultureInfo.InvariantCulture) : null,
                Property = mode == CancellationFinancialResolutionMode.ManualOverride ? financial?.FinalPropertyShare?.ToString("F2", CultureInfo.InvariantCulture) : null,
                Kooch = mode == CancellationFinancialResolutionMode.ManualOverride ? financial?.FinalKoochShare?.ToString("F2", CultureInfo.InvariantCulture) : null,
                Note = note
            });
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(legacy)));
        }
        var payload = JsonSerializer.Serialize(new
        {
            Reason = (int)reason, Explanation = explanation, Mode = (int)mode,
            Guest = mode == CancellationFinancialResolutionMode.ManualOverride ?
                financial?.GuestRefundAmount?.ToString("F2", CultureInfo.InvariantCulture) : null,
            Property = mode != CancellationFinancialResolutionMode.AutomaticFullRefundV1 ?
                financial?.FinalPropertyShare?.ToString("F2", CultureInfo.InvariantCulture) : null,
            Kooch = mode != CancellationFinancialResolutionMode.AutomaticFullRefundV1 ?
                financial?.FinalKoochShare?.ToString("F2", CultureInfo.InvariantCulture) : null,
            Note = note, Forfeit = financial?.ForfeitedAmount?.ToString("G29", CultureInfo.InvariantCulture),
            V2Property = mode == CancellationFinancialResolutionMode.ManualFundingV2 ? financial?.FinalPropertyShare?.ToString("G29", CultureInfo.InvariantCulture) : null,
            V2Kooch = mode == CancellationFinancialResolutionMode.ManualFundingV2 ? financial?.FinalKoochShare?.ToString("G29", CultureInfo.InvariantCulture) : null,
            V2Guest = mode == CancellationFinancialResolutionMode.ManualFundingV2 ? financial?.GuestRefundAmount?.ToString("G29", CultureInfo.InvariantCulture) : null,
            Sources = CancellationFunding.FingerprintSources(financial?.SourceDispositions)
        });
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(payload)));
    }

    private async Task<ReservationCancellationOutcomeResponse> CancellationOutcomeAsync(
        int reservationId, bool replay, CancellationToken cancellationToken)
    {
        var resolution = await dbContext.CancellationFinancialResolutions.IgnoreQueryFilters().AsNoTracking()
            .SingleOrDefaultAsync(item => item.ReservationId == reservationId, cancellationToken);
        if (resolution is not null)
        {
            var refunded = await dbContext.RefundRecords.IgnoreQueryFilters().AsNoTracking()
                .AnyAsync(item => item.ReservationId == reservationId, cancellationToken) ||
                await dbContext.CancellationCashRefundExecutions.AnyAsync(e => e.CancellationFinancialResolutionId == resolution.Id, cancellationToken);
            return new ReservationCancellationOutcomeResponse
            {
                PaidCancellation = true, FinancialMode = resolution.Mode,
                GrossPaidAmount = resolution.GrossPaidAmount, GuestRefundAmount = resolution.GuestRefundAmount,
                FinalPropertyShare = resolution.FinalPropertyShare, FinalKoochShare = resolution.FinalKoochShare,
                RefundPending = resolution.GuestRefundAmount > 0 && !refunded, IdempotentReplay = replay
            };
        }
        var legacy = await dbContext.RefundRecords.IgnoreQueryFilters().AsNoTracking()
            .SingleOrDefaultAsync(item => item.ReservationId == reservationId, cancellationToken);
        if (legacy is not null)
            return new ReservationCancellationOutcomeResponse
            {
                PaidCancellation = true, FinancialMode = CancellationFinancialResolutionMode.AutomaticFullRefundV1,
                GrossPaidAmount = legacy.Amount, GuestRefundAmount = legacy.Amount,
                FinalPropertyShare = 0, FinalKoochShare = 0,
                AlreadyHandledByLegacyRefundV1 = true, IdempotentReplay = replay
            };
        return new ReservationCancellationOutcomeResponse { IdempotentReplay = replay };
    }

    private static bool IsCancellationKeyCollision(DbUpdateException error) =>
        error.InnerException is SqlException sql && sql.Errors.Cast<SqlError>().Any(item =>
            item.Number is 2601 or 2627 && item.Message.Contains("IX_Reservations_CancellationIdempotencyKey", StringComparison.Ordinal)) ||
        error.InnerException is DbException providerError &&
            providerError.Message.Contains("Reservations.CancellationIdempotencyKey", StringComparison.Ordinal);

    public async Task<ReservationResponse> AdjustPriceAsync(
        int reservationId,
        ReservationPriceAdjustmentRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        if (request.Amount == 0)
        {
            throw new ArgumentException("Manual adjustment must be positive or negative.");
        }

        var reservation = await ReservationQuery()
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsureAdminReservationPermissionAsync(
            currentUser,
            reservation.PropertyId,
            "bookings.edit",
            cancellationToken);

        if (IsTerminalReadOnly(reservation.Status))
        {
            throw new InvalidOperationException("Terminal reservations are read-only.");
        }

        var finalAmount = reservation.TotalPrice + request.Amount;
        if (finalAmount < 0 || finalAmount > MaximumStoredAmount)
        {
            throw new ArgumentException("Final reservation amount is outside the supported range.");
        }

        var oldValue = reservation.ManualAdjustment;
        if (oldValue == request.Amount)
        {
            throw new ArgumentException("Manual adjustment has not changed.");
        }

        reservation.ManualAdjustment = request.Amount;
        reservation.FinalAmount = finalAmount;
        reservation.UpdatedByUserId = currentUser.UserId;
        auditLogService.Add(
            currentUser.UserId,
            AuditAction.PriceChanged,
            nameof(Reservation),
            reservation.Id,
            reservation.PropertyId,
            reservation.ReservationNumber,
            JsonSerializer.Serialize(new ManualAdjustmentAuditEntry(oldValue, request.Amount)));

        await dbContext.SaveChangesAsync(cancellationToken);

        var response = ToResponse(
            reservation,
            reservation.Property,
            reservation.RoomType,
            reservation.Guest);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        return response;
    }

    public Task<bool> ExpirePaymentWindowAsync(
        int reservationId,
        CancellationToken cancellationToken = default) =>
        ExpirePaymentWindowAtAsync(reservationId, DateTime.UtcNow, cancellationToken);

    public Task<bool> ExpireApprovalWindowAsync(
        int reservationId,
        CancellationToken cancellationToken = default) =>
        ExpireApprovalWindowAtAsync(reservationId, DateTime.UtcNow, cancellationToken);

    public async Task<int> ExpirePendingApprovalReservationsAsync(
        int batchSize,
        CancellationToken cancellationToken = default)
    {
        if (batchSize is < 1 or > 500)
        {
            throw new ArgumentOutOfRangeException(nameof(batchSize));
        }

        var now = DateTime.UtcNow;
        var reservationIds = await dbContext.Reservations.AsNoTracking()
            .Where(reservation =>
                reservation.Status == ReservationStatus.PendingApproval &&
                reservation.ApprovalExpiresAtUtc.HasValue &&
                reservation.ApprovalExpiresAtUtc.Value <= now)
            .OrderBy(reservation => reservation.ApprovalExpiresAtUtc)
            .ThenBy(reservation => reservation.Id)
            .Select(reservation => reservation.Id)
            .Take(batchSize)
            .ToListAsync(cancellationToken);

        var expiredCount = 0;
        foreach (var reservationId in reservationIds)
        {
            if (await ExpireApprovalWindowAtAsync(reservationId, now, cancellationToken))
            {
                expiredCount++;
            }
        }

        return expiredCount;
    }

    private async Task<bool> ExpireApprovalWindowAtAsync(
        int reservationId,
        DateTime now,
        CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        var reservation = await LoadLockedReservationAsync(reservationId, cancellationToken);
        if (!IsApprovalExpired(reservation, now))
        {
            return false;
        }

        await ApplyOwnerApprovalTimeoutAsync(reservation, now, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
        await notificationDispatcher.NotifyOwnerApprovalTimeoutAsync(
            reservation.Id,
            cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    public async Task<int> ExpireApprovedUnpaidReservationsAsync(
        int batchSize,
        CancellationToken cancellationToken = default)
    {
        if (batchSize is < 1 or > 500)
        {
            throw new ArgumentOutOfRangeException(nameof(batchSize));
        }

        var now = DateTime.UtcNow;
        var reviewCutoff = now.AddHours(-24);
        var pendingReceipts = ManualPaymentReviewProtection.PendingReceipts(dbContext);
        var reservationIds = await dbContext.Reservations.AsNoTracking()
            .Where(reservation =>
                reservation.Status == ReservationStatus.ApprovedAwaitingPayment &&
                reservation.PaymentExpiresAtUtc.HasValue &&
                reservation.PaymentExpiresAtUtc.Value <= now &&
                !reservation.PaidAtUtc.HasValue &&
                (reservation.PaymentExpiresAtUtc <= reviewCutoff || !pendingReceipts.Any(payment =>
                    payment.ReservationId == reservation.Id && payment.CreatedAtUtc < reservation.PaymentExpiresAtUtc)) &&
                (reservation.Payments
                    .Where(payment => payment.Status == PaymentStatus.Successful)
                    .Sum(payment => (decimal?)payment.Amount) ?? 0) < reservation.FinalAmount)
            .OrderBy(reservation => reservation.PaymentExpiresAtUtc)
            .ThenBy(reservation => reservation.Id)
            .Select(reservation => reservation.Id)
            .Take(batchSize)
            .ToListAsync(cancellationToken);

        var expiredCount = 0;
        foreach (var reservationId in reservationIds)
        {
            if (await ExpirePaymentWindowAtAsync(reservationId, now, cancellationToken))
            {
                expiredCount++;
            }
        }

        return expiredCount;
    }

    private async Task<bool> ExpirePaymentWindowAtAsync(
        int reservationId,
        DateTime now,
        CancellationToken cancellationToken)
    {
        var target = await ManualPaymentReviewProtection.ReadTargetAsync(dbContext, reservationId, cancellationToken);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);
        await ManualPaymentReviewProtection.LockAsync(dbContext, target, cancellationToken);
        var relatedPaymentIds = await GetRelatedPaymentIdsAsync(reservationId, cancellationToken);
        var hasSuccessfulPayment = await LockPaymentsAsync(
            relatedPaymentIds,
            cancellationToken);
        var reservation = await LoadLockedReservationAsync(reservationId, cancellationToken);
        await dbContext.Entry(reservation).ReloadAsync(cancellationToken);
        ManualPaymentReviewProtection.EnsureTarget(reservation, target);
        now = DateTime.UtcNow;
        if (reservation.Status != ReservationStatus.ApprovedAwaitingPayment ||
            reservation.PaymentExpiresAtUtc is null ||
            reservation.PaymentExpiresAtUtc > now ||
            reservation.PaidAtUtc.HasValue ||
            hasSuccessfulPayment ||
            await ManualPaymentReviewProtection.HasProtectionAsync(dbContext, reservation, now, cancellationToken))
        {
            return false;
        }

        reservation.Status = ReservationStatus.PaymentExpired;
        reservation.ExpiredAtUtc = now;
        reservation.ChangedAtUtc = now;
        reservation.ChangedByUserId = null;

        await InvalidateUnusedPaymentTokensAsync(
            reservation.Id,
            now,
            userId: null,
            cancellationToken);

        auditLogService.Add(
            reservation.ClientId,
            AuditAction.BookingExpired,
            nameof(Reservation),
            reservation.Id,
            reservation.PropertyId,
            reservation.ReservationNumber,
            "System marked the unpaid reservation as payment expired.");

        await dbContext.SaveChangesAsync(cancellationToken);
        await ReservationGuestNotifications.SendAsync(dbContext, notificationService, reservation,
            NotificationEventType.ReservationPaymentExpired,
            $"مهلت پرداخت رزرو {reservation.ReservationNumber} پایان یافت و این رزرو منقضی شد.",
            cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return true;
    }

    private Task<List<int>> GetRelatedPaymentIdsAsync(
        int reservationId,
        CancellationToken cancellationToken) =>
        dbContext.Payments.AsNoTracking()
            .Where(payment =>
                payment.ReservationId == reservationId ||
                payment.Items.Any(item => item.ReservationId == reservationId))
            .OrderBy(payment => payment.Id)
            .Select(payment => payment.Id)
            .ToListAsync(cancellationToken);

    private async Task<bool> LockPaymentsAsync(
        IReadOnlyCollection<int> paymentIds,
        CancellationToken cancellationToken)
    {
        var hasSuccessfulPayment = false;
        foreach (var paymentId in paymentIds.Order())
        {
            Payment payment;
            if (dbContext.Database.IsSqlServer())
            {
                payment = await dbContext.Payments
                    .FromSqlInterpolated(
                        $"SELECT * FROM Payments WITH (UPDLOCK, HOLDLOCK) WHERE Id = {paymentId}")
                    .SingleAsync(cancellationToken);
            }
            else
            {
                payment = await dbContext.Payments.SingleAsync(
                    item => item.Id == paymentId,
                    cancellationToken);
            }

            await dbContext.Entry(payment).ReloadAsync(cancellationToken);
            hasSuccessfulPayment |= payment.Status == PaymentStatus.Successful;
        }

        return hasSuccessfulPayment;
    }

    private async Task<Reservation> ExpireAndReloadIfNeededAsync(
        Reservation reservation,
        CancellationToken cancellationToken)
    {
        var approvalExpired = await ExpireApprovalWindowAsync(
            reservation.Id,
            cancellationToken);
        var paymentExpired = !approvalExpired &&
            await ExpirePaymentWindowAsync(reservation.Id, cancellationToken);
        if (!approvalExpired && !paymentExpired)
        {
            return reservation;
        }

        return await ReservationQuery()
            .SingleAsync(item => item.Id == reservation.Id, cancellationToken);
    }

    private async Task<(NotificationEventType EventType, string Message)?> ApplyRequestedStatusTransitionAsync(
        Reservation reservation,
        ReservationStatus? requestedStatus,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken)
    {
        if (!requestedStatus.HasValue ||
            ReservationStatusNormalizer.Normalize(requestedStatus.Value) ==
            ReservationStatusNormalizer.Normalize(reservation.Status))
        {
            return null;
        }

        if (ReservationStatusNormalizer.Normalize(requestedStatus.Value) ==
            ReservationStatus.ApprovedAwaitingPayment)
        {
            throw new InvalidOperationException(
                "Use the reservation approval endpoint to approve a reservation.");
        }

        return await ApplyStatusTransitionAsync(
            reservation,
            ReservationStatusNormalizer.Normalize(requestedStatus.Value),
            currentUser,
            cancellationToken);
    }

    private async Task<(NotificationEventType EventType, string Message)?> ApplyStatusTransitionAsync(
        Reservation reservation,
        ReservationStatus targetStatus,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken)
    {
        if (targetStatus == ReservationStatus.ApprovedAwaitingPayment)
        {
            throw new InvalidOperationException("Use ApproveAsync to approve a reservation.");
        }

        await EnsureStatusManagerAsync(currentUser, reservation.PropertyId, cancellationToken);
        if (targetStatus == ReservationStatus.Cancelled)
        {
            throw new InvalidOperationException("Use the reservation cancellation endpoint to cancel a reservation.");
        }

        statusWorkflow.ValidateTransition(reservation.Status, targetStatus);

        if (targetStatus == ReservationStatus.Completed &&
            await HasPendingCancellationRequestAsync(reservation.Id, cancellationToken))
            throw new InvalidOperationException("تا تعیین تکلیف درخواست لغو مهمان، تکمیل رزرو مجاز نیست.");

        if (targetStatus == ReservationStatus.Confirmed)
        {
            var hasSuccessfulPayment = await dbContext.Payments.AsNoTracking()
                .AnyAsync(payment =>
                        payment.Status == PaymentStatus.Successful &&
                        (payment.ReservationId == reservation.Id ||
                         payment.Items.Any(item => item.ReservationId == reservation.Id)),
                    cancellationToken);
            if (!hasSuccessfulPayment)
            {
                throw new InvalidOperationException(
                    "A reservation cannot be confirmed without a successful payment.");
            }
        }

        var now = DateTime.UtcNow;
        if (targetStatus == ReservationStatus.PaymentExpired &&
            (reservation.PaymentExpiresAtUtc is null || reservation.PaymentExpiresAtUtc > now))
        {
            throw new InvalidOperationException("Payment deadline has not expired yet.");
        }
        if (targetStatus == ReservationStatus.PaymentExpired)
        {
            var paidAmount = await dbContext.Payments.AsNoTracking()
                .Where(payment =>
                    payment.ReservationId == reservation.Id &&
                    payment.Status == PaymentStatus.Successful)
                .SumAsync(payment => (decimal?)payment.Amount, cancellationToken) ?? 0;
            if (reservation.PaidAtUtc.HasValue || paidAmount >= reservation.FinalAmount)
            {
                throw new InvalidOperationException("Paid reservations cannot be marked as payment expired.");
            }
        }

        reservation.Status = targetStatus;
        reservation.ChangedAtUtc = now;
        reservation.ChangedByUserId = currentUser.UserId;

        switch (targetStatus)
        {
            case ReservationStatus.Confirmed:
                reservation.ConfirmedAtUtc ??= now;
                break;
            case ReservationStatus.Paid:
                reservation.PaidAtUtc ??= now;
                reservation.ConfirmedAtUtc ??= now;
                break;
            case ReservationStatus.PaymentExpired:
                reservation.ExpiredAtUtc ??= now;
                await InvalidateUnusedPaymentTokensAsync(
                    reservation.Id,
                    now,
                    currentUser.UserId,
                    cancellationToken);
                auditLogService.Add(
                    currentUser.UserId,
                    AuditAction.BookingExpired,
                    nameof(Reservation),
                    reservation.Id,
                    reservation.PropertyId,
                    reservation.ReservationNumber,
                    "Reservation payment window expired.");
                break;
        }

        return TryGetStatusNotification(targetStatus, out var eventType, out var message)
            ? (eventType, string.Format(message, reservation.ReservationNumber))
            : null;
    }

    private async Task<(NotificationEventType EventType, string Message)?> ApplyApprovalTransitionAsync(
        Reservation reservation,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken,
        DateTime? paymentDeadlineUtc = null)
    {
        await EnsureStatusManagerAsync(currentUser, reservation.PropertyId, cancellationToken);
        statusWorkflow.ValidateTransition(
            reservation.Status,
            ReservationStatus.ApprovedAwaitingPayment);

        await SetReadyForPaymentAsync(reservation, currentUser, paymentDeadlineUtc, cancellationToken);
        auditLogService.Add(
            currentUser.UserId,
            AuditAction.BookingApproved,
            nameof(Reservation),
            reservation.Id,
            reservation.PropertyId,
            reservation.ReservationNumber,
            $"Reservation {reservation.ReservationNumber} was approved and is awaiting payment.");
        await new ReservationActivityService(dbContext).AppendAsync(
            reservation.Id, currentUser.UserId, "Approved",
            ReservationActivityVisibility.PropertyVisible, "درخواست رزرو تأیید شد",
            cancellationToken: cancellationToken);

        return TryGetStatusNotification(
                ReservationStatus.ApprovedAwaitingPayment,
                out var eventType,
                out var message)
            ? (eventType, string.Format(message, reservation.ReservationNumber))
            : null;
    }

    private async Task SetReadyForPaymentAsync(Reservation reservation,
        (int UserId, UserRole Role) currentUser, DateTime? paymentDeadlineUtc, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        reservation.Status = ReservationStatus.ApprovedAwaitingPayment;
        reservation.ChangedAtUtc = now;
        reservation.ChangedByUserId = currentUser.UserId;
        reservation.ApprovedAtUtc = now;
        reservation.ApprovedByUserId = currentUser.UserId;
        reservation.PaymentExpiresAtUtc = paymentDeadlineUtc ??
            now.AddMinutes(await ReservationPaymentWindowSettings.GetMinutesAsync(
                dbContext,
                cancellationToken));
    }

    private async Task InvalidateUnusedPaymentTokensAsync(
        int reservationId,
        DateTime invalidatedAtUtc,
        int? userId,
        CancellationToken cancellationToken)
    {
        var unusedPaymentTokens = await dbContext.ReservationPaymentLinkTokens
            .Where(token =>
                token.ReservationId == reservationId &&
                token.UsedAtUtc == null)
            .ToListAsync(cancellationToken);
        foreach (var token in unusedPaymentTokens)
        {
            token.UsedAtUtc = invalidatedAtUtc;
            token.UpdatedAtUtc = invalidatedAtUtc;
            token.UpdatedByUserId = userId;
        }
    }

    private async Task SendStatusNotificationAsync(
        Reservation reservation,
        (NotificationEventType EventType, string Message)? notification,
        CancellationToken cancellationToken)
    {
        if (!notification.HasValue) return;

        await ReservationGuestNotifications.SendExistingAsync(dbContext, notificationService, reservation,
            CreateReservationNotificationRequest(
                reservation,
                notification.Value.EventType,
                notification.Value.Message),
            cancellationToken);
    }

    public async Task<ReservationResponse> UpdateStatusAsync(
        int reservationId,
        ReservationStatusUpdateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        var targetStatus = ReservationStatusNormalizer.Normalize(request.Status);
        if (targetStatus == ReservationStatus.ApprovedAwaitingPayment)
        {
            return await ApproveAsync(reservationId, currentUser, cancellationToken);
        }

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        if (targetStatus == ReservationStatus.Completed)
            await BookingFundingLock.ForReservationAsync(dbContext, reservationId, cancellationToken);
        var reservationQuery = targetStatus == ReservationStatus.Completed && dbContext.Database.IsSqlServer()
            ? dbContext.Reservations.FromSqlInterpolated(
                $"SELECT * FROM Reservations WITH (UPDLOCK, HOLDLOCK) WHERE Id = {reservationId}")
            : dbContext.Reservations.AsQueryable();
        var reservation = await reservationQuery
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        var statusNotification = await ApplyStatusTransitionAsync(
            reservation,
            targetStatus,
            currentUser,
            cancellationToken);

        await dbContext.SaveChangesAsync(cancellationToken);
        if (reservation.Status == ReservationStatus.Rejected)
        {
            await AppendManualRejectionActivityAsync(reservation.Id, currentUser.UserId, cancellationToken);
        }
        await SendStatusNotificationAsync(reservation, statusNotification, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        var response = ToResponse(reservation, reservation.Property, reservation.RoomType, reservation.Guest);
        response.Timeline = await BuildTimelineAsync(reservation, cancellationToken);
        return response;
    }

    private Task<bool> HasPendingCancellationRequestAsync(int reservationId, CancellationToken ct) =>
        dbContext.ReservationCancellationRequests.AnyAsync(request => request.ReservationId == reservationId &&
            request.Status == ReservationCancellationRequestStatus.Pending, ct);

    public async Task<ReservationPaymentLinkResponse> GeneratePaymentLinkAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        var reservation = await dbContext.Reservations
            .Include(item => item.Payments)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsurePaymentLinkManagerAsync(currentUser, reservation.PropertyId, cancellationToken);

        return await CreateReservationPaymentLinkAsync(reservation, currentUser.UserId, cancellationToken);
    }

    public async Task<ReservationPaymentLinkResponse> GenerateGuestPaymentLinkAsync(
        int userId, string reservationNumber, CancellationToken cancellationToken = default)
    {
        var reservation = await dbContext.Reservations.ForGuestUser(userId)
            .Include(row => row.Payments)
            .SingleOrDefaultAsync(row => row.ReservationNumber == reservationNumber.Trim(), cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");
        var paid = await ReservationPaymentBalance.PaidAsync(dbContext, reservation.Id, cancellationToken);
        if (paid > 0) throw new InvalidOperationException("این رزرو پرداخت یا تأمین مالی قبلی دارد؛ بررسی مالی لازم است.");
        var blocker = await ReservationLinkPayment.CollectionBlockAsync(dbContext, reservation.Id, cancellationToken);
        if (blocker is not null) throw new InvalidOperationException(blocker);
        return await CreateReservationPaymentLinkAsync(reservation, userId, cancellationToken);
    }

    private async Task<ReservationPaymentLinkResponse> CreateReservationPaymentLinkAsync(
        Reservation reservation, int actorUserId, CancellationToken cancellationToken)
    {

        if (ReservationPaymentFlow.RequiresSessionPayment(reservation))
        {
            throw new InvalidOperationException(
                "Booking session reservations must use the session payment flow.");
        }

        if (reservation.Status != ReservationStatus.ApprovedAwaitingPayment)
        {
            throw new InvalidOperationException("Payment link can only be generated for reservations awaiting payment.");
        }

        if (string.IsNullOrWhiteSpace(reservation.ReservationNumber))
        {
            throw new InvalidOperationException("Reservation number is required to generate a payment link.");
        }

        var now = DateTime.UtcNow;
        if (reservation.PaymentExpiresAtUtc is null || reservation.PaymentExpiresAtUtc <= now)
        {
            throw new InvalidOperationException("Payment link cannot be generated because the payment window has expired.");
        }

        var paidAmount = reservation.Payments
            .Where(payment => payment.Status == PaymentStatus.Successful)
            .Sum(payment => payment.Amount);
        if (reservation.PaidAtUtc.HasValue ||
            reservation.Status == ReservationStatus.Paid ||
            paidAmount >= reservation.FinalAmount)
        {
            throw new InvalidOperationException("Payment link cannot be generated for a paid reservation.");
        }

        var activeTokens = await dbContext.ReservationPaymentLinkTokens
            .Where(token =>
                token.ReservationId == reservation.Id &&
                token.OrderSnapshotJson == null &&
                token.UsedAtUtc == null &&
                token.ExpiresAtUtc > now)
            .ToListAsync(cancellationToken);
        foreach (var token in activeTokens)
        {
            token.UsedAtUtc = now;
            token.UpdatedAtUtc = now;
            token.UpdatedByUserId = actorUserId;
        }

        var rawToken = CreateRawToken();
        var paymentLinkToken = new ReservationPaymentLinkToken
        {
            ReservationId = reservation.Id,
            TokenHash = HashToken(rawToken),
            ExpiresAtUtc = reservation.PaymentExpiresAtUtc.Value,
            CreatedByUserId = actorUserId
        };

        dbContext.ReservationPaymentLinkTokens.Add(paymentLinkToken);
        await dbContext.SaveChangesAsync(cancellationToken);

        return new ReservationPaymentLinkResponse
        {
            ReservationId = reservation.Id,
            ReservationNumber = reservation.ReservationNumber,
            PaymentLink = $"/account/reservations/{Uri.EscapeDataString(reservation.ReservationNumber)}/payment?token={Uri.EscapeDataString(rawToken)}",
            ExpiresAtUtc = paymentLinkToken.ExpiresAtUtc
        };
    }

    public async Task<ReservationPaymentLinkResponse> SendPaymentLinkAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        var paymentLink = await GeneratePaymentLinkAsync(reservationId, currentUser, cancellationToken);
        var reservation = await dbContext.Reservations
            .AsNoTracking()
            .Include(item => item.Guest)
            .SingleOrDefaultAsync(item => item.Id == reservationId, cancellationToken)
            ?? throw new KeyNotFoundException("Reservation not found.");

        await notificationService.SendAsync(
            new NotificationRequest
            {
                EventType = NotificationEventType.ReservationPaymentLinkCreated,
                RecipientUserId = reservation.ClientId,
                RecipientGuestId = reservation.GuestId,
                Mobile = reservation.Guest?.Mobile,
                Email = reservation.Guest?.Email,
                Subject = reservation.ReservationNumber,
                Message = $"Payment link was created for reservation {reservation.ReservationNumber}.",
                DataJson = JsonSerializer.Serialize(new
                {
                    reservationId = reservation.Id,
                    reservationNumber = reservation.ReservationNumber,
                    reservation.PropertyId,
                    reservation.RoomTypeId,
                    reservation.GuestId,
                    paymentLink = paymentLink.PaymentLink,
                    paymentLink.ExpiresAtUtc
                }),
                Channels = NotificationChannel.Sms | NotificationChannel.Email
            },
            cancellationToken);

        return new ReservationPaymentLinkResponse
        {
            ReservationId = paymentLink.ReservationId,
            ReservationNumber = paymentLink.ReservationNumber,
            PaymentLink = hostEnvironment.IsDevelopment() ? paymentLink.PaymentLink : string.Empty,
            DevPaymentLink = hostEnvironment.IsDevelopment() ? paymentLink.PaymentLink : null,
            ExpiresAtUtc = paymentLink.ExpiresAtUtc
        };
    }

    private static void ValidateDateRange(DateOnly checkInDate, DateOnly checkOutDate)
    {
        if (checkInDate >= checkOutDate)
        {
            throw new ArgumentException("Check-in date must be before check-out date.");
        }
    }

    private static void ValidateAvailabilityForCreate(ReservationAvailabilityResult availability, int roomCount)
    {
        if (availability.Nights.Count == 0)
        {
            throw new InvalidOperationException("Reservation must include at least one night.");
        }

        foreach (var night in availability.Nights)
        {
            if (night.IsClosed || night.Status == AvailabilityStatus.Unavailable)
            {
                throw new InvalidOperationException("Room type is unavailable for the selected dates.");
            }

            if (night.Status == AvailabilityStatus.Available && night.AvailableCount < roomCount)
            {
                throw new InvalidOperationException("Not enough capacity for the selected dates.");
            }

            if (night.Status is not AvailabilityStatus.Available and not AvailabilityStatus.OnRequest)
            {
                throw new InvalidOperationException("Room type is unavailable for the selected dates.");
            }
        }
    }

    private async Task LockRoomTypeAsync(int roomTypeId, CancellationToken cancellationToken)
    {
        if (dbContext.Database.IsSqlServer())
        {
            await dbContext.RoomTypes
                .FromSqlInterpolated($"SELECT * FROM RoomTypes WITH (UPDLOCK, HOLDLOCK) WHERE Id = {roomTypeId}")
                .AsNoTracking()
                .SingleAsync(cancellationToken);
            return;
        }

        await dbContext.RoomTypes.AsNoTracking()
            .SingleAsync(roomType => roomType.Id == roomTypeId, cancellationToken);
    }

    private async Task<Reservation> LoadLockedReservationAsync(
        int reservationId,
        CancellationToken cancellationToken)
    {
        var query = dbContext.Database.IsSqlServer()
            ? dbContext.Reservations.FromSqlInterpolated(
                $"SELECT * FROM Reservations WITH (UPDLOCK, HOLDLOCK) WHERE Id = {reservationId}")
            : dbContext.Reservations.Where(reservation => reservation.Id == reservationId);
        return await query
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser)
            .SingleAsync(cancellationToken);
    }

    private async Task<List<Reservation>> LoadLockedSessionReservationsAsync(
        int bookingSessionId,
        CancellationToken cancellationToken)
    {
        var query = dbContext.Database.IsSqlServer()
            ? dbContext.Reservations.FromSqlInterpolated(
                $"SELECT * FROM Reservations WITH (UPDLOCK, HOLDLOCK) WHERE BookingSessionId = {bookingSessionId}")
            : dbContext.Reservations.Where(
                reservation => reservation.BookingSessionId == bookingSessionId);
        return await query
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser)
            .OrderBy(item => item.Id)
            .ToListAsync(cancellationToken);
    }

    private async Task<EffectiveRoomTypeAvailability> ValidateApprovalCapacityAsync(
        Reservation reservation,
        CancellationToken cancellationToken)
    {
        var availability = await effectiveAvailabilityService.GetRangeAsync(
            [reservation.RoomTypeId],
            reservation.CheckInDate,
            reservation.CheckOutDate,
            reservation.Id,
            cancellationToken);
        if (!availability.TryGetValue(reservation.RoomTypeId, out var roomTypeAvailability) ||
            !roomTypeAvailability.HasCapacityForFullRange(1) ||
            reservation.RoomId.HasValue &&
            roomTypeAvailability.ClaimedRoomIds.Contains(reservation.RoomId.Value))
        {
            throw CapacityChangedException();
        }
        return roomTypeAvailability;
    }

    private async Task ValidateFinalCapacityAsync(
        int roomTypeId,
        DateOnly checkInDate,
        DateOnly checkOutDate,
        IReadOnlyCollection<int> selectedRoomIds,
        int? excludedReservationId,
        CancellationToken cancellationToken)
    {
        var effectiveAvailability = await effectiveAvailabilityService.GetRangeAsync(
            [roomTypeId],
            checkInDate,
            checkOutDate,
            excludedReservationId,
            cancellationToken: cancellationToken);
        var claimedRoomIds = effectiveAvailability[roomTypeId].ClaimedRoomIds;
        if (selectedRoomIds.Any(claimedRoomIds.Contains))
        {
            throw CapacityChangedException();
        }
    }

    private static InvalidOperationException CapacityChangedException() =>
        new("Availability changed. There is no longer enough capacity for the selected dates.");

    private async Task ApplyOwnerApprovalTimeoutAsync(
        Reservation reservation,
        DateTime now,
        CancellationToken cancellationToken)
    {
        reservation.Status = ReservationStatus.Rejected;
        reservation.ExpiredAtUtc = now;
        reservation.ChangedAtUtc = now;
        reservation.ChangedByUserId = null;
        auditLogService.Add(
            reservation.ClientId,
            AuditAction.BookingExpired,
            nameof(Reservation),
            reservation.Id,
            reservation.PropertyId,
            reservation.ReservationNumber,
            $"{ReservationRejectionReasons.OwnerApprovalTimeout}: reservation {reservation.ReservationNumber} was automatically rejected.");
        await new ReservationActivityService(dbContext).AppendAsync(
            reservation.Id, null, "Rejected",
            ReservationActivityVisibility.PropertyVisible, "درخواست رزرو به‌دلیل پایان مهلت تأیید رد شد",
            cancellationToken: cancellationToken);
    }

    private Task AppendManualRejectionActivityAsync(
        int reservationId,
        int actorUserId,
        CancellationToken cancellationToken) =>
        new ReservationActivityService(dbContext).AppendAsync(
            reservationId, actorUserId, "Rejected",
            ReservationActivityVisibility.PropertyVisible, "درخواست رزرو رد شد",
            cancellationToken: cancellationToken);

    private static bool IsApprovalExpired(Reservation reservation, DateTime now) =>
        ReservationStatusNormalizer.Normalize(reservation.Status) == ReservationStatus.PendingApproval &&
        reservation.ApprovalExpiresAtUtc.HasValue &&
        reservation.ApprovalExpiresAtUtc.Value <= now;

    private static InvalidOperationException ApprovalDeadlineExpiredException() =>
        new("The owner approval deadline has expired.");

    private async Task<bool> CanApproveAsync(
        int userId,
        UserRole role,
        int propertyId,
        CancellationToken cancellationToken)
    {
        return await permissionService.CanAsync(
            userId,
            propertyId,
            "bookings.edit",
            cancellationToken);
    }

    private async Task EnsureAdminReservationPermissionAsync(
        (int UserId, UserRole Role) currentUser,
        int propertyId,
        string permissionKey,
        CancellationToken cancellationToken)
    {
        if (currentUser.Role is not (UserRole.SuperAdmin or UserRole.AdminAssistant) ||
            !await permissionService.CanAsync(
                currentUser.UserId,
                propertyId,
                permissionKey,
                cancellationToken))
        {
            throw new UnauthorizedAccessException("Only admin or admin-assistant users can modify reservations.");
        }
    }

    private async Task EnsureStatusManagerAsync(
        (int UserId, UserRole Role) currentUser,
        int propertyId,
        CancellationToken cancellationToken)
    {
        if (!await permissionService.CanAsync(
                currentUser.UserId,
                propertyId,
                "bookings.edit",
                cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot change reservation status.");
        }
    }

    private async Task EnsurePaymentLinkManagerAsync(
        (int UserId, UserRole Role) currentUser,
        int propertyId,
        CancellationToken cancellationToken)
    {
        if (!await permissionService.CanAsync(
                currentUser.UserId,
                propertyId,
                "bookings.edit",
                cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot generate reservation payment links.");
        }
    }

    private static bool IsLockedForFullEdit(ReservationStatus status) =>
        status == ReservationStatus.Paid;

    private static bool IsTerminalReadOnly(ReservationStatus status) =>
        status is ReservationStatus.Cancelled or
            ReservationStatus.Rejected or
            ReservationStatus.PaymentExpired or
            ReservationStatus.CapacityLost or
            ReservationStatus.Completed;

    private static void EnsureLockedReservationOnlyNotes(
        Reservation reservation,
        ReservationUpdateRequest request)
    {
        var selectedRoomIds = request.RoomIds.Distinct().ToList();
        var selectedRoomId = selectedRoomIds.Count > 0 ? selectedRoomIds[0] : (int?)null;

        var changesRestrictedFields =
            (!reservation.TravelerSnapshotKind.HasValue && request.GuestId != reservation.GuestId) ||
            request.RoomTypeId != reservation.RoomTypeId ||
            selectedRoomId != reservation.RoomId ||
            request.CheckInDate != reservation.CheckInDate ||
            request.CheckOutDate != reservation.CheckOutDate ||
            request.Adults != reservation.AdultCount ||
            request.Children != reservation.ChildCount;

        if (changesRestrictedFields)
        {
            throw new InvalidOperationException("Paid or confirmed reservations can only update notes.");
        }
    }


    private IQueryable<Reservation> ReservationQuery() =>
        dbContext.Reservations
            .AsNoTracking()
            .Include(item => item.Property)
            .Include(item => item.RoomType)
            .Include(item => item.Room)
            .Include(item => item.Guest)
            .Include(item => item.Client)
            .Include(item => item.ApprovedByUser);

    private async Task<IReadOnlyList<ReservationTimelineEventResponse>> BuildTimelineAsync(
        Reservation reservation,
        CancellationToken cancellationToken)
    {
        var approvalActivities = await dbContext.ReservationActivities.AsNoTracking()
            .Where(activity => activity.ReservationId == reservation.Id &&
                activity.Visibility == ReservationActivityVisibility.PropertyVisible &&
                (activity.ActivityType == "PaymentPrepared" || activity.ActivityType == "Approved"))
            .OrderBy(activity => activity.OccurredAtUtc).ThenBy(activity => activity.Id)
            .ToListAsync(cancellationToken);
        var manualReceipts = await dbContext.Payments.AsNoTracking()
            .Include(payment => payment.ManualDetails)
            .Where(payment => payment.Channel == PaymentChannel.Manual && payment.ManualDetails != null &&
                !payment.ManualDetails.IsDeleted &&
                (payment.ReservationId == reservation.Id && payment.BookingSessionId == null ||
                    payment.Items.Any(item => item.ReservationId == reservation.Id)))
            .OrderBy(payment => payment.Id).ToListAsync(cancellationToken);
        var recordedPayments = await dbContext.Payments.AsNoTracking()
            .Where(payment => payment.Status == PaymentStatus.Successful && payment.PaidAtUtc != null &&
                (payment.ReservationId == reservation.Id && payment.BookingSessionId == null ||
                    payment.Items.Any(item => item.ReservationId == reservation.Id)) &&
                (payment.Channel != PaymentChannel.Manual || payment.ManualDetails == null ||
                    !payment.ManualDetails.VerifiedAtUtc.HasValue))
            .Select(payment => new { payment.PaidAtUtc, payment.CreatedByUserId })
            .ToListAsync(cancellationToken);
        var paymentLinks = await dbContext.ReservationPaymentLinkTokens.AsNoTracking()
            .Where(token => token.ReservationId == reservation.Id)
            .Select(token => new
            {
                token.CreatedAtUtc,
                token.CreatedByUserId
            })
            .ToListAsync(cancellationToken);
        var auditLogs = await dbContext.AuditLogs.AsNoTracking()
            .Where(log =>
                log.EntityType == nameof(Reservation) &&
                log.EntityId == reservation.Id &&
                (log.Action == AuditAction.BookingConfirmed ||
                 log.Action == AuditAction.BookingCancelled ||
                 log.Action == AuditAction.PriceChanged || log.Action == AuditAction.BookingExpired))
            .Select(log => new
            {
                log.Action,
                log.UserId,
                log.OccurredAtUtc,
                log.Description
            })
            .ToListAsync(cancellationToken);

        var userIds = paymentLinks
            .Select(item => item.CreatedByUserId)
            .Concat(recordedPayments.Select(item => item.CreatedByUserId))
            .Concat(auditLogs.Select(item => (int?)item.UserId))
            .Concat(approvalActivities.Select(item => item.ActorUserId))
            .Concat(manualReceipts.SelectMany(payment => new[] { payment.ManualDetails!.SubmittedByUserId,
                payment.ManualDetails.VerifiedByUserId, payment.ManualDetails.RejectedByUserId }))
            .Append(reservation.CreatedByUserId ?? reservation.ClientId)
            .Append(reservation.UpdatedByUserId)
            .Append(reservation.ChangedByUserId)
            .Append(reservation.ApprovedByUserId)
            .Append(reservation.CancelledByUserId)
            .Where(userId => userId.HasValue)
            .Select(userId => userId!.Value)
            .Distinct()
            .ToList();
        var actors = await dbContext.Users.AsNoTracking()
            .Where(user => userIds.Contains(user.Id))
            .Select(user => new
            {
                user.Id,
                user.FirstName,
                user.LastName,
                user.Email
            })
            .ToDictionaryAsync(
                user => user.Id,
                user => (user.FirstName + " " + user.LastName).Trim() == ""
                    ? user.Email
                    : (user.FirstName + " " + user.LastName).Trim(),
                cancellationToken);

        string? ActorName(int? userId) =>
            userId.HasValue && actors.TryGetValue(userId.Value, out var actor)
                ? actor
                : null;

        var events = new List<ReservationTimelineEventResponse>();
        var createdByUserId = reservation.CreatedByUserId ?? reservation.ClientId;
        events.Add(new ReservationTimelineEventResponse
        {
            Type = reservation.Source switch
            {
                ReservationSource.AdminCreated => ReservationTimelineEventType.AdminCreated,
                ReservationSource.Website => ReservationTimelineEventType.GuestRequested,
                _ => ReservationTimelineEventType.Created
            },
            TimestampUtc = reservation.CreatedAtUtc,
            ActorUserId = createdByUserId,
            Actor = ActorName(createdByUserId) ?? FormatUserName(reservation.Client)
        });

        if (reservation.UpdatedAtUtc.HasValue &&
            reservation.UpdatedAtUtc.Value > reservation.CreatedAtUtc &&
            !IsLifecycleTimestamp(reservation, reservation.UpdatedAtUtc.Value) &&
            !auditLogs.Any(log =>
                log.Action == AuditAction.PriceChanged &&
                SameTimestamp(reservation.UpdatedAtUtc.Value, log.OccurredAtUtc)))
        {
            var updatedByUserId = reservation.UpdatedByUserId ?? reservation.ChangedByUserId;
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.Updated,
                TimestampUtc = reservation.UpdatedAtUtc.Value,
                ActorUserId = updatedByUserId,
                Actor = ActorName(updatedByUserId)
            });
        }

        // Both preparation paths and genuine request approval write ApprovedAtUtc.
        // Their persisted activity type identifies the operation; time/status cannot.
        events.AddRange(approvalActivities.Select(activity => new ReservationTimelineEventResponse
        {
            Type = activity.ActivityType == "PaymentPrepared"
                ? ReservationTimelineEventType.PaymentPrepared : ReservationTimelineEventType.RequestApproved,
            TimestampUtc = activity.OccurredAtUtc,
            ActorUserId = activity.ActorUserId,
            Actor = activity.ActorDisplayName
        }));
        if (reservation.ApprovedAtUtc.HasValue && approvalActivities.Count == 0)
        {
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.Approved,
                TimestampUtc = reservation.ApprovedAtUtc.Value,
                ActorUserId = reservation.ApprovedByUserId,
                Actor = ActorName(reservation.ApprovedByUserId) ??
                        FormatUserName(reservation.ApprovedByUser)
            });
        }

        events.AddRange(paymentLinks.Select(link => new ReservationTimelineEventResponse
        {
            Type = ReservationTimelineEventType.PaymentLinkCreated,
            TimestampUtc = link.CreatedAtUtc,
            ActorUserId = link.CreatedByUserId,
            Actor = ActorName(link.CreatedByUserId)
        }));

        foreach (var receipt in manualReceipts)
        {
            var details = receipt.ManualDetails!;
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.ManualReceiptSubmitted,
                TimestampUtc = receipt.CreatedAtUtc,
                ActorUserId = details.SubmittedByUserId,
                Actor = ActorName(details.SubmittedByUserId)
            });
            if (details.VerifiedAtUtc is { } verifiedAt)
                events.Add(new ReservationTimelineEventResponse
                {
                    Type = ReservationTimelineEventType.PaymentApproved, TimestampUtc = verifiedAt,
                    ActorUserId = details.VerifiedByUserId, Actor = ActorName(details.VerifiedByUserId)
                });
            if (details.RejectedAtUtc is { } rejectedAt)
                events.Add(new ReservationTimelineEventResponse
                {
                    Type = ReservationTimelineEventType.PaymentRejected, TimestampUtc = rejectedAt,
                    ActorUserId = details.RejectedByUserId, Actor = ActorName(details.RejectedByUserId)
                });
        }

        // A payment row is projected once, even if it has both a direct reference and
        // an allocation. Its manual verification is canonical for that same receipt.
        events.AddRange(recordedPayments.Select(payment => new ReservationTimelineEventResponse
        {
            Type = ReservationTimelineEventType.Paid, TimestampUtc = payment.PaidAtUtc!.Value,
            ActorUserId = payment.CreatedByUserId, Actor = ActorName(payment.CreatedByUserId)
        }));
        // Only use the denormalized snapshot when no explicit payment history exists.
        if (reservation.PaidAtUtc.HasValue && recordedPayments.Count == 0 &&
            !manualReceipts.Any(payment => payment.ManualDetails!.VerifiedAtUtc.HasValue))
        {
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.Paid,
                TimestampUtc = reservation.PaidAtUtc.Value
            });
        }

        if (reservation.ConfirmedAtUtc.HasValue && !auditLogs.Any(log => log.Action == AuditAction.BookingConfirmed))
        {
            var changedByUserId = SameTimestamp(
                reservation.ConfirmedAtUtc.Value,
                reservation.ChangedAtUtc)
                ? reservation.ChangedByUserId
                : null;
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.Confirmed,
                TimestampUtc = reservation.ConfirmedAtUtc.Value,
                ActorUserId = changedByUserId,
                Actor = ActorName(changedByUserId),
                Status = ReservationStatus.Confirmed
            });
        }

        if (reservation.ExpiredAtUtc.HasValue && !auditLogs.Any(log => log.Action == AuditAction.BookingExpired))
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.ExpirationRecorded, TimestampUtc = reservation.ExpiredAtUtc.Value
            });

        if (reservation.ChangedAtUtc.HasValue &&
            !SameTimestamp(reservation.ChangedAtUtc.Value, reservation.ApprovedAtUtc) &&
            !SameTimestamp(reservation.ChangedAtUtc.Value, reservation.PaidAtUtc) &&
            !SameTimestamp(reservation.ChangedAtUtc.Value, reservation.ConfirmedAtUtc) &&
            !SameTimestamp(reservation.ChangedAtUtc.Value, reservation.ExpiredAtUtc) &&
            !SameTimestamp(reservation.ChangedAtUtc.Value, reservation.CancelledAtUtc))
        {
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.StatusChanged,
                TimestampUtc = reservation.ChangedAtUtc.Value,
                ActorUserId = reservation.ChangedByUserId,
                Actor = ActorName(reservation.ChangedByUserId)
            });
        }

        foreach (var auditLog in auditLogs.Where(log =>
                     log.Action == AuditAction.BookingConfirmed || log.Action == AuditAction.BookingExpired))
        {
            events.Add(new ReservationTimelineEventResponse
            {
                Type = auditLog.Action == AuditAction.BookingConfirmed
                    ? ReservationTimelineEventType.Confirmed : ExpirationEventType(auditLog.Description),
                TimestampUtc = auditLog.OccurredAtUtc,
                ActorUserId = auditLog.UserId,
                Actor = ActorName(auditLog.UserId),
                Status = auditLog.Action == AuditAction.BookingConfirmed ? ReservationStatus.Confirmed : null,
                Note = auditLog.Description
            });
        }

        foreach (var auditLog in auditLogs.Where(log => log.Action == AuditAction.PriceChanged))
        {
            var change = ParseManualAdjustmentAuditEntry(auditLog.Description);
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.PriceAdjusted,
                TimestampUtc = auditLog.OccurredAtUtc,
                ActorUserId = auditLog.UserId,
                Actor = ActorName(auditLog.UserId),
                OldAmount = change?.OldValue,
                NewAmount = change?.NewValue
            });
        }

        if (reservation.CancelledAtUtc.HasValue)
        {
            events.Add(new ReservationTimelineEventResponse
            {
                Type = ReservationTimelineEventType.Cancelled,
                TimestampUtc = reservation.CancelledAtUtc.Value,
                ActorUserId = reservation.CancelledByUserId,
                Actor = ActorName(reservation.CancelledByUserId),
                CancellationReason = reservation.CancellationReason,
                Note = reservation.CancellationNote
            });
        }
        else
        {
            events.AddRange(auditLogs
                .Where(log => log.Action == AuditAction.BookingCancelled)
                .Select(log => new ReservationTimelineEventResponse
                {
                    Type = ReservationTimelineEventType.Cancelled,
                    TimestampUtc = log.OccurredAtUtc,
                    ActorUserId = log.UserId,
                    Actor = ActorName(log.UserId),
                    Note = log.Description
                }));
        }

        return events
            .OrderBy(item => item.TimestampUtc)
            .ThenBy(item => item.Type)
            .ToList();
    }

    private static bool IsLifecycleTimestamp(Reservation reservation, DateTime timestamp) =>
        SameTimestamp(timestamp, reservation.ApprovedAtUtc) ||
        SameTimestamp(timestamp, reservation.PaidAtUtc) ||
        SameTimestamp(timestamp, reservation.ConfirmedAtUtc) ||
        SameTimestamp(timestamp, reservation.ExpiredAtUtc) ||
        SameTimestamp(timestamp, reservation.CancelledAtUtc) ||
        SameTimestamp(timestamp, reservation.ChangedAtUtc);

    private static ReservationTimelineEventType ExpirationEventType(string? description) => description switch
    {
        "System marked the unpaid reservation as payment expired." or "Reservation payment window expired."
            => ReservationTimelineEventType.PaymentExpired,
        { } value when value.StartsWith($"{ReservationRejectionReasons.OwnerApprovalTimeout}:", StringComparison.Ordinal)
            => ReservationTimelineEventType.ApprovalExpired,
        _ => ReservationTimelineEventType.ExpirationRecorded
    };

    private static bool SameTimestamp(DateTime timestamp, DateTime? other) =>
        other.HasValue && timestamp == other.Value;

    private static ManualAdjustmentAuditEntry? ParseManualAdjustmentAuditEntry(string? description)
    {
        if (string.IsNullOrWhiteSpace(description)) return null;

        try
        {
            return JsonSerializer.Deserialize<ManualAdjustmentAuditEntry>(description);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private async Task<PagedResult<ReservationListItemResponse>> SearchInternalAsync(
        ReservationListQuery query,
        int? scopedPropertyId,
        int? scopedUserId,
        IReadOnlyCollection<int>? allowedPropertyIds,
        CancellationToken cancellationToken,
        bool includePendingCancellationRequest = false,
        bool includeOrderSummary = false,
        (int UserId, UserRole Role)? preparationUser = null)
    {
        await ExpireApprovedUnpaidReservationsAsync(100, cancellationToken);
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);
        var reservations = ApplyFilters(
            dbContext.Reservations.AsNoTracking(),
            query,
            scopedPropertyId,
            scopedUserId,
            allowedPropertyIds);
        if (includePendingCancellationRequest && query.PendingCancellationRequest == true)
            reservations = reservations.Where(reservation => dbContext.ReservationCancellationRequests.Any(request =>
                request.ReservationId == reservation.Id &&
                request.Status == ReservationCancellationRequestStatus.Pending));
        if (query.RequiresPaymentPreparation == true)
        {
            var eligibleIds = new List<int>();
            if (preparationUser.HasValue)
            {
                var candidates = await reservations.Where(row => row.Source == ReservationSource.AdminCreated &&
                    row.Status == ReservationStatus.Pending).Include(row => row.RoomType).ToListAsync(cancellationToken);
                foreach (var candidate in candidates)
                    if (await CanPrepareManualPaymentAsync(candidate, preparationUser.Value, cancellationToken))
                        eligibleIds.Add(candidate.Id);
            }
            reservations = reservations.Where(row => eligibleIds.Contains(row.Id));
        }
        var totalCount = await reservations.CountAsync(cancellationToken);
        var rows = await ApplySort(reservations, query.Sort)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(reservation => new ReservationListProjection
            {
                BookingSessionId = reservation.BookingSessionId,
                Id = reservation.Id,
                ReservationNumber = reservation.ReservationNumber,
                PropertyId = reservation.PropertyId,
                PropertyName = reservation.Property.Name,
                RoomTypeId = reservation.RoomTypeId,
                RoomTypeName = reservation.RoomType.Name,
                RoomId = reservation.RoomId,
                RoomName = reservation.Room == null ? null : reservation.Room.Name,
                GuestId = reservation.TravelerSnapshotKind.HasValue ||
                    scopedUserId.HasValue && (reservation.Guest == null || reservation.Guest.UserId != scopedUserId)
                    ? null : reservation.GuestId,
                GuestFirstName = reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerFirstNameSnapshot :
                    reservation.Guest != null && (!scopedUserId.HasValue || reservation.Guest.UserId == scopedUserId)
                    ? reservation.Guest.FirstName : null,
                GuestLastName = reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerLastNameSnapshot :
                    reservation.Guest != null && (!scopedUserId.HasValue || reservation.Guest.UserId == scopedUserId)
                    ? reservation.Guest.LastName : null,
                GuestMobile = scopedPropertyId.HasValue && !reservation.Property.ShowGuestPhoneToPropertyUsers ? null :
                    reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerMobileSnapshot :
                    reservation.Guest != null && (!scopedUserId.HasValue || reservation.Guest.UserId == scopedUserId)
                    ? reservation.Guest.Mobile : null,
                CheckInDate = reservation.CheckInDate,
                CheckOutDate = reservation.CheckOutDate,
                Adults = reservation.AdultCount,
                Children = reservation.ChildCount,
                ManualAdjustment = reservation.ManualAdjustment,
                TotalPrice = reservation.TotalPrice,
                FinalAmount = reservation.FinalAmount,
                PaidAmount = (reservation.Payments
                    .Where(payment => payment.Status == PaymentStatus.Successful)
                    .Sum(payment => (decimal?)payment.Amount) ?? 0) +
                    (reservation.Source == ReservationSource.AdminCreated
                        ? reservation.PaymentItems.Where(item => item.Payment.Channel == PaymentChannel.Manual &&
                            item.Payment.Status == PaymentStatus.Successful).Sum(item => (decimal?)item.AllocatedAmount) ?? 0
                        : 0),
                Currency = reservation.Currency,
                CurrencyLabel = reservation.CurrencyLabel,
                Status = reservation.Status,
                HasPendingCancellationRequest = includePendingCancellationRequest &&
                    dbContext.ReservationCancellationRequests.Any(request =>
                        request.ReservationId == reservation.Id &&
                        request.Status == ReservationCancellationRequestStatus.Pending),
                Source = reservation.Source,
                CreatedAtUtc = reservation.CreatedAtUtc,
                PaidAtUtc = reservation.PaidAtUtc,
                ApprovalExpiresAtUtc = reservation.ApprovalExpiresAtUtc,
                PaymentExpiresAtUtc = reservation.PaymentExpiresAtUtc
            })
            .ToListAsync(cancellationToken);

        if (includeOrderSummary)
        {
            var sessionIds = rows.Where(row => row.BookingSessionId.HasValue)
                .Select(row => row.BookingSessionId!.Value).Distinct().ToArray();
            var summaries = await ReadAdminOrderSummariesAsync(sessionIds, allowedPropertyIds, cancellationToken);
            foreach (var row in rows)
            {
                if (row.BookingSessionId is { } sessionId && summaries.TryGetValue(sessionId, out var summary))
                {
                    row.BookingSessionCode = summary.Code;
                    row.LinkedReservationCount = summary.Count;
                }
            }
        }

        var now = DateTime.UtcNow;
        return new PagedResult<ReservationListItemResponse>
        {
            Items = rows.Select(row => ToListItemResponse(row, now)).ToList(),
            TotalCount = totalCount,
            Page = page,
            PageSize = pageSize,
            TotalPages = totalCount == 0 ? 0 : (int)Math.Ceiling(totalCount / (double)pageSize)
        };
    }

    private static IQueryable<Reservation> ApplyFilters(
        IQueryable<Reservation> query,
        ReservationListQuery filters,
        int? scopedPropertyId,
        int? scopedUserId,
        IReadOnlyCollection<int>? allowedPropertyIds)
    {
        if (allowedPropertyIds is not null)
        {
            query = query.Where(reservation => allowedPropertyIds.Contains(reservation.PropertyId));
        }

        if (scopedUserId.HasValue)
        {
            query = query.ForGuestUser(scopedUserId.Value);
        }

        if (scopedPropertyId.HasValue)
        {
            query = query.Where(reservation => reservation.PropertyId == scopedPropertyId.Value);
        }
        else if (filters.PropertyId.HasValue)
        {
            query = query.Where(reservation => reservation.PropertyId == filters.PropertyId.Value);
        }

        if (filters.Status.HasValue)
        {
            var status = ReservationStatusNormalizer.Normalize(filters.Status.Value);
            query = status switch
            {
                ReservationStatus.PendingApproval => query.Where(reservation =>
                    reservation.Status == ReservationStatus.PendingApproval ||
                    reservation.Status == ReservationStatusNormalizer.LegacyPendingApproval),
                ReservationStatus.PaymentExpired => query.Where(reservation =>
                    reservation.Status == ReservationStatus.PaymentExpired ||
                    reservation.Status == ReservationStatusNormalizer.LegacyPaymentExpired),
                _ => query.Where(reservation => reservation.Status == status)
            };
        }

        if (!string.IsNullOrWhiteSpace(filters.ReservationNumber))
        {
            var reservationNumber = filters.ReservationNumber.Trim();
            query = query.Where(reservation =>
                reservation.ReservationNumber != null &&
                reservation.ReservationNumber.Contains(reservationNumber));
        }

        if (filters.RoomTypeId.HasValue)
        {
            query = query.Where(reservation => reservation.RoomTypeId == filters.RoomTypeId.Value);
        }

        if (filters.RoomId.HasValue)
        {
            query = query.Where(reservation => reservation.RoomId == filters.RoomId.Value);
        }

        if (!string.IsNullOrWhiteSpace(filters.RoomSearch))
        {
            var search = filters.RoomSearch.Trim();
            query = query.Where(reservation =>
                reservation.RoomType.Name.Contains(search) ||
                reservation.Room != null &&
                (reservation.Room.Name.Contains(search) ||
                 reservation.Room.EnglishName != null && reservation.Room.EnglishName.Contains(search)));
        }

        if (!string.IsNullOrWhiteSpace(filters.GuestSearch))
        {
            var search = filters.GuestSearch.Trim();
            query = query.Where(reservation =>
                reservation.TravelerSnapshotKind.HasValue
                ? (reservation.TravelerFirstNameSnapshot != null && reservation.TravelerFirstNameSnapshot.Contains(search) ||
                   reservation.TravelerLastNameSnapshot != null && reservation.TravelerLastNameSnapshot.Contains(search) ||
                   reservation.TravelerMobileSnapshot != null && reservation.TravelerMobileSnapshot.Contains(search) ||
                   reservation.TravelerEmailSnapshot != null && reservation.TravelerEmailSnapshot.Contains(search))
                : reservation.Guest != null &&
                (!scopedUserId.HasValue || reservation.Guest.UserId == scopedUserId) &&
                (reservation.Guest.FirstName.Contains(search) ||
                 reservation.Guest.LastName.Contains(search) ||
                 reservation.Guest.Mobile != null && reservation.Guest.Mobile.Contains(search) ||
                 reservation.Guest.Email != null && reservation.Guest.Email.Contains(search)));
        }

        if (filters.BookingMode.HasValue)
        {
            query = filters.BookingMode.Value == ReservationBookingModeFilter.OnRequest
                ? query.Where(reservation =>
                    reservation.Status == ReservationStatus.PendingApproval ||
                    reservation.Status == ReservationStatusNormalizer.LegacyPendingApproval ||
                    reservation.Status == ReservationStatus.ApprovedAwaitingPayment ||
                    reservation.Status == ReservationStatus.PaymentExpired ||
                    reservation.Status == ReservationStatusNormalizer.LegacyPaymentExpired ||
                    reservation.Status == ReservationStatus.CapacityLost)
                : query.Where(reservation =>
                    reservation.Status != ReservationStatus.PendingApproval &&
                    reservation.Status != ReservationStatusNormalizer.LegacyPendingApproval &&
                    reservation.Status != ReservationStatus.ApprovedAwaitingPayment &&
                    reservation.Status != ReservationStatus.PaymentExpired &&
                    reservation.Status != ReservationStatusNormalizer.LegacyPaymentExpired &&
                    reservation.Status != ReservationStatus.CapacityLost);
        }

        if (filters.CheckInFrom.HasValue)
        {
            query = query.Where(reservation => reservation.CheckInDate >= filters.CheckInFrom.Value);
        }

        if (filters.CheckInTo.HasValue)
        {
            query = query.Where(reservation => reservation.CheckInDate <= filters.CheckInTo.Value);
        }

        if (filters.CheckOutFrom.HasValue)
        {
            query = query.Where(reservation => reservation.CheckOutDate >= filters.CheckOutFrom.Value);
        }

        if (filters.CheckOutTo.HasValue)
        {
            query = query.Where(reservation => reservation.CheckOutDate <= filters.CheckOutTo.Value);
        }

        if (filters.CreatedFrom.HasValue)
        {
            query = query.Where(reservation => reservation.CreatedAtUtc >= filters.CreatedFrom.Value);
        }

        if (filters.CreatedTo.HasValue)
        {
            var createdTo = filters.CreatedTo.Value.TimeOfDay == TimeSpan.Zero
                ? filters.CreatedTo.Value.Date.AddDays(1).AddTicks(-1)
                : filters.CreatedTo.Value;
            query = query.Where(reservation => reservation.CreatedAtUtc <= createdTo);
        }

        if (filters.TotalPriceMin.HasValue)
        {
            query = query.Where(reservation => reservation.FinalAmount >= filters.TotalPriceMin.Value);
        }

        if (filters.TotalPriceMax.HasValue)
        {
            query = query.Where(reservation => reservation.FinalAmount <= filters.TotalPriceMax.Value);
        }

        if (filters.PaidAmountMin.HasValue || filters.PaidAmountMax.HasValue ||
            filters.RemainingAmountMin.HasValue || filters.RemainingAmountMax.HasValue)
        {
            var balances = query.Select(reservation => new
            {
                Reservation = reservation,
                Paid = (reservation.Payments.Where(payment => payment.Status == PaymentStatus.Successful)
                    .Sum(payment => (decimal?)payment.Amount) ?? 0) +
                    (reservation.Source == ReservationSource.AdminCreated
                        ? reservation.PaymentItems.Where(item => item.Payment.Channel == PaymentChannel.Manual &&
                            item.Payment.Status == PaymentStatus.Successful).Sum(item => (decimal?)item.AllocatedAmount) ?? 0
                        : 0)
            });
            if (filters.PaidAmountMin.HasValue) balances = balances.Where(item => item.Paid >= filters.PaidAmountMin.Value);
            if (filters.PaidAmountMax.HasValue) balances = balances.Where(item => item.Paid <= filters.PaidAmountMax.Value);
            if (filters.RemainingAmountMin.HasValue) balances = balances.Where(item =>
                item.Reservation.FinalAmount - item.Paid >= filters.RemainingAmountMin.Value);
            if (filters.RemainingAmountMax.HasValue) balances = balances.Where(item =>
                item.Reservation.FinalAmount - item.Paid <= filters.RemainingAmountMax.Value);
            query = balances.Select(item => item.Reservation);
        }

        if (filters.Source.HasValue)
        {
            query = query.Where(reservation => reservation.Source == filters.Source.Value);
        }

        if (!string.IsNullOrWhiteSpace(filters.CreatedBy))
        {
            var search = filters.CreatedBy.Trim();
            query = query.Where(reservation =>
                reservation.Client.FirstName.Contains(search) ||
                reservation.Client.LastName.Contains(search) ||
                reservation.Client.Email.Contains(search) ||
                reservation.Client.PhoneNumber != null && reservation.Client.PhoneNumber.Contains(search));
        }

        if (filters.PaymentStatus.HasValue)
        {
            query = query.Where(reservation =>
                reservation.Payments.Any(payment => payment.Status == filters.PaymentStatus.Value) ||
                (reservation.Source == ReservationSource.AdminCreated && reservation.PaymentItems.Any(item =>
                    item.Payment.Channel == PaymentChannel.Manual && item.Payment.Status == filters.PaymentStatus.Value)));
        }

        if (filters.PaymentDeadlineFrom.HasValue)
        {
            query = query.Where(reservation =>
                reservation.PaymentExpiresAtUtc.HasValue &&
                reservation.PaymentExpiresAtUtc.Value >= filters.PaymentDeadlineFrom.Value);
        }

        if (filters.PaymentDeadlineTo.HasValue)
        {
            query = query.Where(reservation =>
                reservation.PaymentExpiresAtUtc.HasValue &&
                reservation.PaymentExpiresAtUtc.Value <= filters.PaymentDeadlineTo.Value);
        }

        return query;
    }

    private static IQueryable<Reservation> ApplySort(IQueryable<Reservation> query, string? sort)
    {
        return sort?.Trim().ToLowerInvariant() switch
        {
            "created" or "createdasc" => query.OrderBy(reservation => reservation.CreatedAtUtc),
            "checkin" or "checkinasc" => query.OrderBy(reservation => reservation.CheckInDate)
                .ThenBy(reservation => reservation.CreatedAtUtc),
            "checkindesc" => query.OrderByDescending(reservation => reservation.CheckInDate)
                .ThenByDescending(reservation => reservation.CreatedAtUtc),
            "status" or "statusasc" => query.OrderBy(reservation => reservation.Status)
                .ThenByDescending(reservation => reservation.CreatedAtUtc),
            "statusdesc" => query.OrderByDescending(reservation => reservation.Status)
                .ThenByDescending(reservation => reservation.CreatedAtUtc),
            "reservationnumber" or "reservationnumberasc" => query.OrderBy(reservation => reservation.ReservationNumber),
            "reservationnumberdesc" => query.OrderByDescending(reservation => reservation.ReservationNumber),
            _ => query.OrderByDescending(reservation => reservation.CreatedAtUtc)
        };
    }

    private static ReservationListItemResponse ToListItemResponse(Reservation reservation) =>
        new()
        {
            ReservationId = reservation.Id,
            Id = reservation.Id,
            ReservationNumber = reservation.ReservationNumber ?? string.Empty,
            PropertyId = reservation.PropertyId,
            PropertyName = reservation.Property.Name,
            RoomTypeId = reservation.RoomTypeId,
            RoomTypeName = reservation.RoomType.Name,
            RoomId = reservation.RoomId,
            RoomName = reservation.Room?.Name,
            GuestId = reservation.GuestId,
            GuestFullName = reservation.Guest?.FullName ?? string.Empty,
            GuestMobile = reservation.Guest?.Mobile,
            CheckInDate = reservation.CheckInDate,
            CheckOutDate = reservation.CheckOutDate,
            NightsCount = reservation.CheckOutDate.DayNumber - reservation.CheckInDate.DayNumber,
            Adults = reservation.AdultCount,
            Children = reservation.ChildCount,
            RoomCount = 1,
            CalculatedPrice = reservation.TotalPrice,
            ManualAdjustment = reservation.ManualAdjustment,
            FinalAmount = reservation.FinalAmount,
            TotalPrice = reservation.TotalPrice,
            PaidAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? reservation.FinalAmount
                : 0,
            RemainingAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? 0
                : reservation.FinalAmount,
            Currency = reservation.Currency,
            CurrencyLabel = reservation.CurrencyLabel,
            Status = ReservationStatusNormalizer.Normalize(reservation.Status),
            Source = reservation.Source,
            CreatedAtUtc = reservation.CreatedAtUtc,
            ApprovalExpiresAtUtc = reservation.ApprovalExpiresAtUtc,
            PaymentExpiresAtUtc = reservation.PaymentExpiresAtUtc,
            IsPaymentExpired = IsPaymentExpired(reservation.Status, reservation.PaymentExpiresAtUtc, DateTime.UtcNow),
            IsPaymentEligible = IsPaymentEligible(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                    ? 0
                    : reservation.FinalAmount,
                DateTime.UtcNow),
            RemainingPaymentSeconds = GetRemainingPaymentSeconds(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                DateTime.UtcNow)
        };

    private static ReservationListItemResponse ToListItemResponse(
        ReservationListProjection row,
        DateTime now)
    {
        var guestName = $"{row.GuestFirstName} {row.GuestLastName}".Trim();

        return new ReservationListItemResponse
        {
            BookingSessionId = row.BookingSessionId,
            BookingSessionCode = row.BookingSessionCode,
            LinkedReservationCount = row.LinkedReservationCount,
            ReservationId = row.Id,
            Id = row.Id,
            ReservationNumber = row.ReservationNumber ?? string.Empty,
            PropertyId = row.PropertyId,
            PropertyName = row.PropertyName,
            RoomTypeId = row.RoomTypeId,
            RoomTypeName = row.RoomTypeName,
            RoomId = row.RoomId,
            RoomName = row.RoomName,
            GuestId = row.GuestId,
            GuestFullName = guestName,
            GuestMobile = row.GuestMobile,
            CheckInDate = row.CheckInDate,
            CheckOutDate = row.CheckOutDate,
            NightsCount = row.CheckOutDate.DayNumber - row.CheckInDate.DayNumber,
            Adults = row.Adults,
            Children = row.Children,
            RoomCount = 1,
            CalculatedPrice = row.TotalPrice,
            ManualAdjustment = row.ManualAdjustment,
            TotalPrice = row.TotalPrice,
            FinalAmount = row.FinalAmount,
            PaidAmount = row.PaidAmount,
            RemainingAmount = Math.Max(0, row.FinalAmount - row.PaidAmount),
            Currency = row.Currency,
            CurrencyLabel = row.CurrencyLabel,
            Status = ReservationStatusNormalizer.Normalize(row.Status),
            HasPendingCancellationRequest = row.HasPendingCancellationRequest,
            Source = row.Source,
            CreatedAtUtc = row.CreatedAtUtc,
            ApprovalExpiresAtUtc = row.ApprovalExpiresAtUtc,
            PaymentExpiresAtUtc = row.PaymentExpiresAtUtc,
            IsPaymentExpired = IsPaymentExpired(row.Status, row.PaymentExpiresAtUtc, now),
            IsPaymentEligible = IsPaymentEligible(
                row.Status,
                row.PaymentExpiresAtUtc,
                Math.Max(0, row.FinalAmount - row.PaidAmount),
                now),
            RemainingPaymentSeconds = GetRemainingPaymentSeconds(row.Status, row.PaymentExpiresAtUtc, now)
        };
    }

    private static NotificationRequest CreateNotificationRequest(
        Reservation reservation,
        ReservationCreateRequest request,
        Guest guest,
        bool isOnRequest)
    {
        return new NotificationRequest
        {
            EventType = isOnRequest
                ? NotificationEventType.ReservationPendingApproval
                : NotificationEventType.ReservationCreated,
            RecipientUserId = reservation.ClientId,
            RecipientGuestId = request.GuestId,
            Mobile = guest.Mobile,
            Email = guest.Email,
            Subject = reservation.ReservationNumber,
            Message = $"Reservation {reservation.ReservationNumber} was created.",
            DataJson = JsonSerializer.Serialize(new
            {
                reservationId = reservation.Id,
                reservationNumber = reservation.ReservationNumber,
                reservation.PropertyId,
                reservation.RoomTypeId,
                reservation.GuestId,
                reservation.CheckInDate,
                reservation.CheckOutDate,
                isOnRequest
            }),
            Channels = NotificationChannel.InApp
        };
    }

    private static void RedactUnownedLegacyTraveler(ReservationResponse response, Reservation reservation, int userId)
    {
        if (reservation.TravelerSnapshotKind.HasValue || reservation.Guest?.UserId == userId) return;
        response.GuestId = null;
        response.GuestFullName = string.Empty;
        response.GuestMobile = null;
        response.GuestEmail = null;
        response.GuestNationalCode = null;
        response.GuestPassportNumber = null;
        response.GuestNationality = null;
    }

    private ReservationResponse ToResponse(
        Reservation reservation,
        Property property,
        RoomType roomType,
        Guest guest,
        ReservationCreateRequest request,
        ReservationPricePreviewResponse pricePreview)
    {
        return new ReservationResponse
        {
            BookingSessionId = reservation.BookingSessionId,
            ReservationId = reservation.Id,
            Id = reservation.Id,
            ReservationNumber = reservation.ReservationNumber ?? string.Empty,
            PropertyId = reservation.PropertyId,
            PropertyName = property.Name,
            RoomTypeId = reservation.RoomTypeId,
            RoomTypeName = roomType.Name,
            RatePlanId = reservation.RatePlanId,
            RatePlanName = reservation.RatePlanNameSnapshot,
            CancellationPolicySnapshot = ReservationCancellationPolicy.Read(reservation),
            MealPlanName = reservation.MealPlanNameSnapshot,
            RoomId = reservation.RoomId,
            RoomName = reservation.Room?.Name,
            GuestId = reservation.GuestId,
            GuestFullName = guest.FullName,
            GuestMobile = guest.Mobile,
            GuestEmail = guest.Email,
            GuestNationalCode = guest.NationalCode,
            GuestPassportNumber = guest.PassportNumber,
            GuestNationality = guest.Nationality,
            CheckInDate = reservation.CheckInDate,
            CheckOutDate = reservation.CheckOutDate,
            NightsCount = reservation.CheckOutDate.DayNumber - reservation.CheckInDate.DayNumber,
            Adults = reservation.AdultCount,
            Children = reservation.ChildCount,
            RoomCount = pricePreview.RoomCount,
            GuestType = request.GuestType,
            CalculatedPrice = reservation.TotalPrice,
            ManualAdjustment = reservation.ManualAdjustment,
            TotalPrice = reservation.TotalPrice,
            PaidAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? reservation.FinalAmount
                : 0,
            BaseAmount = reservation.BaseAmount,
            DiscountAmount = reservation.DiscountAmount,
            ExtraGuestAmount = reservation.ExtraGuestAmount,
            ServiceFeeAmount = reservation.ServiceFeeAmount,
            ChildAmount = pricePreview.ChildAmount,
            TaxAmount = pricePreview.TaxAmount,
            FinalAmount = reservation.FinalAmount,
            RemainingAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? 0
                : reservation.FinalAmount,
            PayableAmount = reservation.Status == ReservationStatusNormalizer.LegacyPendingApproval || reservation.Status == ReservationStatus.PendingApproval
                ? 0
                : reservation.FinalAmount,
            Currency = reservation.Currency,
            CurrencyLabel = reservation.CurrencyLabel,
            Status = ReservationStatusNormalizer.Normalize(reservation.Status),
            Source = reservation.Source,
            Notes = reservation.GuestNote,
            HoldUntilUtc = reservation.HoldUntilUtc,
            CreatedByUserId = reservation.CreatedByUserId ?? reservation.ClientId,
            CreatedBy = FormatUserName(reservation.Client),
            ApprovedAtUtc = reservation.ApprovedAtUtc,
            ApprovedByUserId = reservation.ApprovedByUserId,
            ApprovedBy = FormatUserName(reservation.ApprovedByUser),
            PaidAtUtc = reservation.PaidAtUtc,
            ConfirmedAtUtc = reservation.ConfirmedAtUtc,
            CancelledAtUtc = reservation.CancelledAtUtc,
            CancelledByUserId = reservation.CancelledByUserId,
            CancellationReason = reservation.CancellationReason,
            CancellationNote = reservation.CancellationNote,
            ExpiredAtUtc = reservation.ExpiredAtUtc,
            ChangedAtUtc = reservation.ChangedAtUtc,
            ChangedByUserId = reservation.ChangedByUserId,
            CreatedAtUtc = reservation.CreatedAtUtc,
            ApprovalExpiresAtUtc = reservation.ApprovalExpiresAtUtc,
            PaymentExpiresAtUtc = reservation.PaymentExpiresAtUtc,
            IsPaymentExpired = IsPaymentExpired(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                DateTime.UtcNow),
            RemainingPaymentSeconds = GetRemainingPaymentSeconds(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                DateTime.UtcNow),
            AllowedStatusTransitions = GetAllowedStatusTransitions(reservation)
        };
    }

    private static bool IsPaymentExpired(
        ReservationStatus status,
        DateTime? paymentExpiresAtUtc,
        DateTime now)
    {
        return status == ReservationStatus.ApprovedAwaitingPayment &&
               paymentExpiresAtUtc.HasValue &&
               paymentExpiresAtUtc.Value <= now;
    }

    private static bool IsPaymentEligible(
        ReservationStatus status,
        DateTime? paymentExpiresAtUtc,
        decimal remainingAmount,
        DateTime now)
    {
        return ReservationStatusNormalizer.Normalize(status) == ReservationStatus.ApprovedAwaitingPayment &&
               paymentExpiresAtUtc.HasValue &&
               paymentExpiresAtUtc.Value > now &&
               remainingAmount > 0;
    }

    private static int? GetRemainingPaymentSeconds(
        ReservationStatus status,
        DateTime? paymentExpiresAtUtc,
        DateTime now)
    {
        if (status != ReservationStatus.ApprovedAwaitingPayment ||
            !paymentExpiresAtUtc.HasValue)
        {
            return null;
        }

        var remainingSeconds = (int)Math.Ceiling((paymentExpiresAtUtc.Value - now).TotalSeconds);
        return Math.Max(0, remainingSeconds);
    }

    private IReadOnlyList<ReservationStatus> GetAllowedStatusTransitions(Reservation reservation)
    {
        var now = DateTime.UtcNow;
        return statusWorkflow.GetAllowedTransitions(reservation.Status)
            .Where(status =>
                status != ReservationStatus.PaymentExpired ||
                reservation.PaymentExpiresAtUtc.HasValue &&
                reservation.PaymentExpiresAtUtc.Value <= now)
            .ToList();
    }

    private static string CreateRawToken()
    {
        Span<byte> bytes = stackalloc byte[32];
        RandomNumberGenerator.Fill(bytes);
        return Convert.ToBase64String(bytes)
            .Replace("+", "-", StringComparison.Ordinal)
            .Replace("/", "_", StringComparison.Ordinal)
            .TrimEnd('=');
    }

    private static string HashToken(string rawToken)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken.Trim()));
        return Convert.ToHexString(bytes);
    }

    private static bool TryGetStatusNotification(
        ReservationStatus status,
        out NotificationEventType eventType,
        out string message)
    {
        switch (status)
        {
            case ReservationStatus.ApprovedAwaitingPayment:
                eventType = NotificationEventType.ReservationApprovedAwaitingPayment;
                message = "Reservation {0} was approved and is awaiting payment.";
                return true;
            case ReservationStatus.Confirmed:
                eventType = NotificationEventType.ReservationConfirmed;
                message = "Reservation {0} was confirmed.";
                return true;
            case ReservationStatus.Cancelled:
                eventType = NotificationEventType.ReservationCancelled;
                message = "Reservation {0} was cancelled.";
                return true;
            case ReservationStatus.PaymentExpired:
                eventType = NotificationEventType.ReservationPaymentExpired;
                message = "Payment window expired for reservation {0}.";
                return true;
            case ReservationStatus.Rejected:
                eventType = NotificationEventType.ReservationRejected;
                message = "درخواست رزرو {0} توسط اقامتگاه تأیید نشد.";
                return true;
            default:
                eventType = default;
                message = string.Empty;
                return false;
        }
    }

    private static string? FormatUserName(User? user)
    {
        if (user is null)
        {
            return null;
        }

        var fullName = $"{user.FirstName} {user.LastName}".Trim();
        return string.IsNullOrWhiteSpace(fullName) ? user.Email ?? string.Empty : fullName;
    }

    private static NotificationRequest CreateReservationNotificationRequest(
        Reservation reservation,
        NotificationEventType eventType,
        string message) =>
        new()
        {
            EventType = eventType,
            RecipientUserId = reservation.ClientId,
            RecipientGuestId = reservation.GuestId,
            PropertyId = reservation.PropertyId,
            ReservationId = reservation.Id,
            Mobile = reservation.Guest?.Mobile,
            Email = reservation.Guest?.Email,
            Subject = reservation.ReservationNumber,
            Message = message,
            DataJson = JsonSerializer.Serialize(new
            {
                reservationId = reservation.Id,
                reservationNumber = reservation.ReservationNumber,
                reservation.PropertyId,
                reservation.RoomTypeId,
                reservation.GuestId,
                reservation.CheckInDate,
                reservation.CheckOutDate,
                reservation.ApprovalExpiresAtUtc,
                reservation.PaymentExpiresAtUtc
            }),
            DedupeKey = $"reservation:{reservation.Id}:{eventType}:guest:{reservation.ClientId}",
            Channels = eventType is NotificationEventType.ReservationApprovedAwaitingPayment or
                NotificationEventType.ReservationRejected
                ? ResolveGuestChannels(reservation.Guest?.Mobile, reservation.Guest?.Email)
                : NotificationChannel.InApp
        };

    private static NotificationChannel ResolveGuestChannels(string? mobile, string? email)
    {
        var channels = NotificationChannel.InApp;
        if (!string.IsNullOrWhiteSpace(mobile)) channels |= NotificationChannel.Sms;
        if (!string.IsNullOrWhiteSpace(email)) channels |= NotificationChannel.Email;
        return channels;
    }

    private ReservationResponse ToResponse(
        Reservation reservation,
        Property property,
        RoomType roomType,
        Guest? guest)
    {
        return new ReservationResponse
        {
            BookingSessionId = reservation.BookingSessionId,
            ReservationId = reservation.Id,
            Id = reservation.Id,
            ReservationNumber = reservation.ReservationNumber ?? string.Empty,
            PropertyId = reservation.PropertyId,
            PropertyName = property.Name,
            RoomTypeId = reservation.RoomTypeId,
            RoomTypeName = roomType.Name,
            RatePlanId = reservation.RatePlanId,
            RatePlanName = reservation.RatePlanNameSnapshot,
            CancellationPolicySnapshot = ReservationCancellationPolicy.Read(reservation),
            MealPlanName = reservation.MealPlanNameSnapshot,
            RoomId = reservation.RoomId,
            RoomName = reservation.Room?.Name,
            GuestId = reservation.TravelerSnapshotKind.HasValue ? null : reservation.GuestId,
            GuestFullName = reservation.TravelerSnapshotKind.HasValue
                ? $"{reservation.TravelerFirstNameSnapshot} {reservation.TravelerLastNameSnapshot}".Trim()
                : guest?.FullName ?? string.Empty,
            GuestMobile = reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerMobileSnapshot : guest?.Mobile,
            GuestEmail = reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerEmailSnapshot : guest?.Email,
            GuestNationalCode = reservation.TravelerSnapshotKind.HasValue ? reservation.TravelerNationalCodeSnapshot : guest?.NationalCode,
            GuestPassportNumber = reservation.TravelerSnapshotKind.HasValue ? null : guest?.PassportNumber,
            GuestNationality = reservation.TravelerSnapshotKind.HasValue ? null : guest?.Nationality,
            CheckInDate = reservation.CheckInDate,
            CheckOutDate = reservation.CheckOutDate,
            NightsCount = reservation.CheckOutDate.DayNumber - reservation.CheckInDate.DayNumber,
            Adults = reservation.AdultCount,
            Children = reservation.ChildCount,
            RoomCount = 1,
            CalculatedPrice = reservation.TotalPrice,
            ManualAdjustment = reservation.ManualAdjustment,
            TotalPrice = reservation.TotalPrice,
            PaidAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? reservation.FinalAmount
                : 0,
            BaseAmount = reservation.BaseAmount,
            DiscountAmount = reservation.DiscountAmount,
            ExtraGuestAmount = reservation.ExtraGuestAmount,
            ServiceFeeAmount = reservation.ServiceFeeAmount,
            FinalAmount = reservation.FinalAmount,
            RemainingAmount = reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                ? 0
                : reservation.FinalAmount,
            PayableAmount = reservation.Status == ReservationStatusNormalizer.LegacyPendingApproval || reservation.Status == ReservationStatus.PendingApproval
                ? 0
                : reservation.FinalAmount,
            Currency = reservation.Currency,
            CurrencyLabel = reservation.CurrencyLabel,
            Status = ReservationStatusNormalizer.Normalize(reservation.Status),
            Source = reservation.Source,
            Notes = reservation.GuestNote,
            HoldUntilUtc = reservation.HoldUntilUtc,
            CreatedByUserId = reservation.CreatedByUserId ?? reservation.ClientId,
            CreatedBy = FormatUserName(reservation.Client),
            ApprovedAtUtc = reservation.ApprovedAtUtc,
            ApprovedByUserId = reservation.ApprovedByUserId,
            ApprovedBy = FormatUserName(reservation.ApprovedByUser),
            PaidAtUtc = reservation.PaidAtUtc,
            ConfirmedAtUtc = reservation.ConfirmedAtUtc,
            CancelledAtUtc = reservation.CancelledAtUtc,
            CancelledByUserId = reservation.CancelledByUserId,
            CancellationReason = reservation.CancellationReason,
            CancellationNote = reservation.CancellationNote,
            ExpiredAtUtc = reservation.ExpiredAtUtc,
            ChangedAtUtc = reservation.ChangedAtUtc,
            ChangedByUserId = reservation.ChangedByUserId,
            CreatedAtUtc = reservation.CreatedAtUtc,
            ApprovalExpiresAtUtc = reservation.ApprovalExpiresAtUtc,
            PaymentExpiresAtUtc = reservation.PaymentExpiresAtUtc,
            IsPaymentExpired = IsPaymentExpired(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                DateTime.UtcNow),
            IsPaymentEligible = IsPaymentEligible(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                reservation.PaidAtUtc.HasValue || reservation.Status == ReservationStatus.Paid
                    ? 0
                    : reservation.FinalAmount,
                DateTime.UtcNow),
            RemainingPaymentSeconds = GetRemainingPaymentSeconds(
                reservation.Status,
                reservation.PaymentExpiresAtUtc,
                DateTime.UtcNow),
            AllowedStatusTransitions = GetAllowedStatusTransitions(reservation)
        };
    }

    private sealed class ReservationListProjection
    {
        public int? BookingSessionId { get; set; }
        public string? BookingSessionCode { get; set; }
        public int? LinkedReservationCount { get; set; }
        public int Id { get; set; }
        public string? ReservationNumber { get; set; }
        public int PropertyId { get; set; }
        public string PropertyName { get; set; } = string.Empty;
        public int RoomTypeId { get; set; }
        public string RoomTypeName { get; set; } = string.Empty;
        public int? RoomId { get; set; }
        public string? RoomName { get; set; }
        public int? GuestId { get; set; }
        public string? GuestFirstName { get; set; }
        public string? GuestLastName { get; set; }
        public string? GuestMobile { get; set; }
        public DateOnly CheckInDate { get; set; }
        public DateOnly CheckOutDate { get; set; }
        public int Adults { get; set; }
        public int Children { get; set; }
        public decimal ManualAdjustment { get; set; }
        public decimal TotalPrice { get; set; }
        public decimal FinalAmount { get; set; }
        public decimal PaidAmount { get; set; }
        public string? CurrencyLabel { get; set; }
        public string Currency { get; set; } = "IRR";
        public ReservationStatus Status { get; set; }
        public bool HasPendingCancellationRequest { get; set; }
        public ReservationSource Source { get; set; }
        public DateTime CreatedAtUtc { get; set; }
        public DateTime? PaidAtUtc { get; set; }
        public DateTime? ApprovalExpiresAtUtc { get; set; }
        public DateTime? PaymentExpiresAtUtc { get; set; }
    }

    private sealed record ManualAdjustmentAuditEntry(decimal OldValue, decimal NewValue);
}
