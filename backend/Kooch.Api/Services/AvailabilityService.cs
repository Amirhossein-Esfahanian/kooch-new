using Kooch.Api.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class AvailabilityService(
    KoochDbContext dbContext,
    IPropertyAccessService propertyAccessService,
    IAuditLogService auditLogService,
    IEffectiveAvailabilityService effectiveAvailabilityService) : IAvailabilityService
{
    public async Task<PropertyInventoryResponse> GetPropertyInventoryAsync(
        int userId,
        UserRole role,
        int propertyId,
        DateOnly from,
        DateOnly to,
        CancellationToken cancellationToken = default)
    {
        ValidateDateRange(from, to);
        await EnsureCanManagePropertyAsync(userId, role, propertyId, cancellationToken);

        return await BuildPropertyInventoryAsync(propertyId, from, to, cancellationToken);
    }

    public async Task<PropertyInventoryResponse> BulkUpdateInventoryAsync(
        int userId,
        UserRole role,
        int propertyId,
        BulkInventoryRequest request,
        CancellationToken cancellationToken = default)
    {
        ValidateDateRange(request.StartDate, request.EndDate);
        await EnsureCanManagePropertyAsync(userId, role, propertyId, cancellationToken);

        var roomTypes = await dbContext.RoomTypes
            .Where(roomType => roomType.PropertyId == propertyId &&
                               roomType.IsActive &&
                               (!request.RoomTypeId.HasValue || roomType.Id == request.RoomTypeId.Value))
            .ToListAsync(cancellationToken);

        if (request.RoomTypeId.HasValue && roomTypes.Count == 0)
        {
            throw new KeyNotFoundException("Room type not found.");
        }

        var roomTypeIds = roomTypes.Select(roomType => roomType.Id).ToArray();
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var plans = await PlanInventoryUpdatesAsync(propertyId,
            roomTypeIds.SelectMany(id => InventoryDates(request.StartDate, request.EndDate).Select(date => (id, date))),
            request, request.AvailableCount == 0 ? AvailabilityStatus.Unavailable : AvailabilityStatus.Available, cancellationToken);
        ApplyInventoryPlans(plans);

        auditLogService.RecordInventoryChanges(userId, propertyId, roomTypeIds);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);

        var monthStart = new DateOnly(request.StartDate.Year, request.StartDate.Month, 1);
        var monthEnd = monthStart.AddMonths(1).AddDays(-1);
        return await BuildPropertyInventoryAsync(propertyId, monthStart, monthEnd, cancellationToken);
    }

    public async Task<IReadOnlyList<InventoryDayResponse>> BulkUpdateInventoryCellsAsync(
        int userId,
        UserRole role,
        int propertyId,
        BulkInventoryCellsRequest request,
        CancellationToken cancellationToken = default)
    {
        await EnsureCanManagePropertyAsync(userId, role, propertyId, cancellationToken);
        if (request.Items.Count == 0)
        {
            throw new ArgumentException("At least one inventory cell is required.");
        }

        var roomTypeIds = request.Items.Select(item => item.RoomTypeId).Distinct().ToArray();
        var roomTypes = await dbContext.RoomTypes
            .Where(roomType => roomType.PropertyId == propertyId &&
                               roomType.IsActive &&
                               roomTypeIds.Contains(roomType.Id))
            .ToDictionaryAsync(roomType => roomType.Id, cancellationToken);

        if (roomTypes.Count != roomTypeIds.Length)
        {
            throw new KeyNotFoundException("One or more room types were not found.");
        }

        var dates = request.Items.Select(item => item.Date).Distinct().ToArray();
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var plans = await PlanInventoryUpdatesAsync(propertyId, request.Items.Select(item => (item.RoomTypeId, item.Date)),
            request, AvailabilityStatus.Available, cancellationToken);
        var updated = ApplyInventoryPlans(plans);

        auditLogService.RecordInventoryChanges(userId, propertyId, roomTypeIds);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        var effectiveNights = await GetEffectiveNightsAsync(roomTypeIds, dates.Min(), dates.Max(), cancellationToken);
        return updated
            .OrderBy(item => item.Date)
            .ThenBy(item => item.RoomTypeId)
            .Select(item => MapInventoryDay(item.Id, item.RoomTypeId,
                effectiveNights[(item.RoomTypeId, item.Date)]))
            .ToList();
    }

    public async Task<InventoryDayResponse> UpsertInventoryDayAsync(
        int userId,
        UserRole role,
        int propertyId,
        UpsertInventoryRequest request,
        CancellationToken cancellationToken = default)
    {
        await EnsureCanManagePropertyAsync(userId, role, propertyId, cancellationToken);

        var roomType = await dbContext.RoomTypes
            .SingleOrDefaultAsync(item => item.Id == request.RoomTypeId &&
                                          item.PropertyId == propertyId &&
                                          item.IsActive,
                cancellationToken)
            ?? throw new KeyNotFoundException("Room type not found.");

        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var plans = await PlanInventoryUpdatesAsync(propertyId, [(roomType.Id, request.Date)], request,
            request.AvailableCount == 0 ? AvailabilityStatus.Unavailable : AvailabilityStatus.Available, cancellationToken);
        var availability = ApplyInventoryPlans(plans).Single();
        auditLogService.RecordInventoryChanges(userId, propertyId, [roomType.Id]);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        var effectiveNight = (await GetEffectiveNightsAsync(
            [roomType.Id],
            request.Date,
            request.Date,
            cancellationToken))[(roomType.Id, request.Date)];

        return MapInventoryDay(availability?.Id, roomType.Id, effectiveNight);
    }

    public async Task<InventoryDayResponse> UpdateInventoryDayAsync(
        int userId,
        UserRole role,
        int availabilityId,
        int availableCount,
        CancellationToken cancellationToken = default)
        => await UpdateInventoryDayAsync(userId, role, availabilityId,
            new UpsertInventoryRequest { AvailableCount = availableCount }, cancellationToken);

    public async Task<InventoryDayResponse> UpdateInventoryDayAsync(
        int userId, UserRole role, int availabilityId, UpsertInventoryRequest request,
        CancellationToken cancellationToken = default)
    {
        var availability = await dbContext.Availabilities
            .AsNoTracking()
            .Include(item => item.RoomType)
            .ThenInclude(roomType => roomType.Property)
            .SingleOrDefaultAsync(item => item.Id == availabilityId, cancellationToken)
            ?? throw new KeyNotFoundException("Availability row not found.");

        await EnsureCanManagePropertyAsync(userId, role, availability.RoomType.PropertyId, cancellationToken);
        if (request.RoomTypeId != 0 && request.RoomTypeId != availability.RoomTypeId ||
            request.Date != default && request.Date != availability.Date)
            throw new ArgumentException("شناسهٔ اتاق یا تاریخ با رکورد موجودی مطابقت ندارد.");
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var plans = await PlanInventoryUpdatesAsync(availability.RoomType.PropertyId,
            [(availability.RoomTypeId, availability.Date)], request,
            request.AvailableCount == 0 ? AvailabilityStatus.Unavailable : AvailabilityStatus.Available, cancellationToken);
        availability = ApplyInventoryPlans(plans).Single();
        auditLogService.RecordInventoryChanges(userId, availability.RoomType.PropertyId, [availability.RoomTypeId]);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        var effectiveNight = (await GetEffectiveNightsAsync(
            [availability.RoomTypeId],
            availability.Date,
            availability.Date,
            cancellationToken))[(availability.RoomTypeId, availability.Date)];

        return MapInventoryDay(availability.Id, availability.RoomTypeId, effectiveNight);
    }

    public async Task<IReadOnlyList<AvailabilityResponse>> GetAsync(
        int userId,
        UserRole role,
        int roomTypeId,
        DateOnly from,
        DateOnly to,
        CancellationToken cancellationToken = default)
    {
        ValidateDateRange(from, to);
        await EnsureCanManageAsync(userId, role, roomTypeId, cancellationToken);

        var rows = await dbContext.Availabilities.AsNoTracking()
            .Where(availability => availability.RoomTypeId == roomTypeId &&
                                   availability.Date >= from &&
                                   availability.Date <= to)
            .OrderBy(availability => availability.Date)
            .ToListAsync(cancellationToken);
        var effectiveNights = await GetEffectiveNightsAsync([roomTypeId], from, to, cancellationToken);
        return rows.Select(availability =>
            {
                var effectiveNight = effectiveNights[(availability.RoomTypeId, availability.Date)];
                return new AvailabilityResponse
                {
                    Id = availability.Id,
                    RoomTypeId = availability.RoomTypeId,
                    Date = availability.Date,
                    Price = availability.Price,
                    OriginalPrice = availability.OriginalPrice,
                    AvailableCount = effectiveNight.RemainingCapacity,
                    Status = effectiveNight.EffectiveStatus,
                    MinNightsOverride = availability.MinNightsOverride
                };
            })
            .ToList();
    }

    public async Task<IReadOnlyList<AvailabilityResponse>> SetAsync(
        int userId,
        UserRole role,
        int roomTypeId,
        SetAvailabilityRequest request,
        CancellationToken cancellationToken = default)
    {
        ValidateDateRange(request.StartDate, request.EndDate);
        var roomType = await EnsureCanManageAsync(userId, role, roomTypeId, cancellationToken);
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var plans = await PlanInventoryUpdatesAsync(roomType.PropertyId,
            InventoryDates(request.StartDate, request.EndDate).Select(date => (roomTypeId, date)), request,
            AvailabilityStatus.Available, cancellationToken);
        foreach (var availability in ApplyInventoryPlans(plans))
        {
            availability.Price = request.Price;
            availability.OriginalPrice = request.OriginalPrice;
            availability.MinNightsOverride = request.MinNightsOverride;
        }

        auditLogService.RecordInventoryChanges(userId, roomType.PropertyId, [roomType.Id]);
        await dbContext.SaveChangesAsync(cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return await GetAsync(
            userId,
            role,
            roomTypeId,
            request.StartDate,
            request.EndDate,
            cancellationToken);
    }

    private async Task<PropertyInventoryResponse> BuildPropertyInventoryAsync(
        int propertyId,
        DateOnly monthStart,
        DateOnly monthEnd,
        CancellationToken cancellationToken)
    {
        var roomTypes = await dbContext.RoomTypes.AsNoTracking()
            .Where(roomType => roomType.PropertyId == propertyId && roomType.IsActive)
            .OrderBy(roomType => roomType.Name)
            .Select(roomType => new
            {
                roomType.Id,
                roomType.Name,
                roomType.RoomKind,
                roomType.InventoryMode,
                roomType.TotalInventory
            })
            .ToListAsync(cancellationToken);

        var roomTypeIds = roomTypes.Select(roomType => roomType.Id).ToArray();
        var availabilityRows = await dbContext.Availabilities.AsNoTracking()
            .Where(availability => roomTypeIds.Contains(availability.RoomTypeId) &&
                                   availability.Date >= monthStart &&
                                   availability.Date <= monthEnd)
            .ToListAsync(cancellationToken);
        var availabilityMap = availabilityRows.ToDictionary(row => (row.RoomTypeId, row.Date));
        var effectiveNights = await GetEffectiveNightsAsync(roomTypeIds, monthStart, monthEnd, cancellationToken);
        var days = Enumerable.Range(0, monthEnd.DayNumber - monthStart.DayNumber + 1)
            .Select(offset => monthStart.AddDays(offset))
            .ToList();

        return new PropertyInventoryResponse
        {
            PropertyId = propertyId,
            Month = $"{monthStart.Year:D4}-{monthStart.Month:D2}",
            StartDate = monthStart,
            EndDate = monthEnd,
            RoomTypes = roomTypes.Select(roomType => new InventoryRoomTypeResponse
            {
                RoomTypeId = roomType.Id,
                Name = roomType.Name,
                RoomKind = roomType.RoomKind,
                InventoryMode = roomType.InventoryMode,
                TotalInventory = roomType.TotalInventory,
                Days = days.Select(date =>
                {
                    availabilityMap.TryGetValue((roomType.Id, date), out var availability);
                    var effectiveNight = effectiveNights[(roomType.Id, date)];
                    return MapInventoryDay(availability?.Id, roomType.Id, effectiveNight);
                }).ToList()
            }).ToList()
        };
    }

    private static InventoryDayResponse MapInventoryDay(
        int? availabilityId, int roomTypeId, EffectiveAvailabilityNight night) => new()
    {
        AvailabilityId = availabilityId,
        RoomTypeId = roomTypeId,
        Date = night.Date,
        AvailableCount = night.RemainingCapacity,
        Status = night.EffectiveStatus,
        ConfiguredCapacity = night.ConfiguredCapacity,
        ConfiguredStatus = night.ConfiguredStatus,
        ClaimedCapacity = night.ClaimedCapacity,
        IsClosed = night.IsClosed
    };

    private Availability UpsertInventoryEntity(
        RoomType roomType,
        DateOnly date,
        int availableCount,
        Availability? availability,
        AvailabilityStatus? status = null)
    {
        if (availability is null)
        {
            availability = new Availability
            {
                RoomTypeId = roomType.Id,
                Date = date,
                Price = roomType.BasePrice ?? 0
            };
            dbContext.Availabilities.Add(availability);
        }

        availability.AvailableCount = availableCount;
        availability.Status = status ?? (availableCount == 0 ? AvailabilityStatus.Unavailable : AvailabilityStatus.Available);
        availability.IsClosed = availability.Status == AvailabilityStatus.Unavailable;
        return availability;
    }

    private async Task<Dictionary<(int RoomTypeId, DateOnly Date), EffectiveAvailabilityNight>> GetEffectiveNightsAsync(
        IReadOnlyCollection<int> roomTypeIds,
        DateOnly from,
        DateOnly to,
        CancellationToken cancellationToken)
    {
        var ranges = await effectiveAvailabilityService.GetRangeAsync(
            roomTypeIds,
            from,
            to.AddDays(1),
            cancellationToken: cancellationToken);
        return ranges.Values
            .SelectMany(range => range.Nights.Values.Select(night =>
                new KeyValuePair<(int RoomTypeId, DateOnly Date), EffectiveAvailabilityNight>(
                    (range.RoomTypeId, night.Date),
                    night)))
            .ToDictionary(item => item.Key, item => item.Value);
    }

    private async Task EnsureCanManagePropertyAsync(
        int userId,
        UserRole role,
        int propertyId,
        CancellationToken cancellationToken)
    {
        var propertyExists = await dbContext.Properties.AsNoTracking()
            .AnyAsync(item => item.Id == propertyId, cancellationToken);
        if (!propertyExists)
        {
            throw new KeyNotFoundException("Property not found.");
        }

        if (!await propertyAccessService.CanManageAvailabilityAsync(userId, role, propertyId, cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot manage availability for this property.");
        }
    }

    private async Task<RoomType> EnsureCanManageAsync(
        int userId,
        UserRole role,
        int roomTypeId,
        CancellationToken cancellationToken)
    {
        var roomType = await dbContext.RoomTypes.AsNoTracking()
            .Include(item => item.Property)
            .Where(item => item.Id == roomTypeId)
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Room type not found.");

        if (!await propertyAccessService.CanManageAvailabilityAsync(userId, role, roomType.PropertyId, cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot manage availability for this room type.");
        }

        return roomType;
    }

    private static void ValidateDateRange(DateOnly from, DateOnly to)
    {
        if (from > to)
        {
            throw new ArgumentException("The start date must be on or before the end date.");
        }
    }

}
