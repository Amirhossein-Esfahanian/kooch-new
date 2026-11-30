using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationTimelineTests
{
    [Fact]
    public async Task SingleManualPreparation_UsesPersistedPaymentPreparedActivityOnce()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Pending);
        var detail = await h.Service.PrepareManualPaymentAsync(row.Id, h.SuperAdmin);
        var activity = await h.DbContext.ReservationActivities.SingleAsync(a => a.ActivityType == "PaymentPrepared");
        Assert.Equal(activity.OccurredAtUtc, Assert.Single(detail.Timeline, e => e.Type == ReservationTimelineEventType.PaymentPrepared).TimestampUtc);
        Assert.DoesNotContain(detail.Timeline, e => e.Type is ReservationTimelineEventType.Approved or ReservationTimelineEventType.RequestApproved);
        await h.Service.PrepareManualPaymentAsync(row.Id, h.SuperAdmin);
        Assert.Single((await h.Service.GetByIdAsync(row.Id)).Timeline, e => e.Type == ReservationTimelineEventType.PaymentPrepared);
    }

    [Fact]
    public async Task GroupPreparation_ProjectsEachMembersOwnActivity()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var first = await h.AddReservationAsync(ReservationStatus.Pending);
        var second = await h.AddReservationAsync(ReservationStatus.Pending, roomId: 31, roomTypeId: 21);
        var session = new BookingSession { SessionCode = "TIMELINE-ORDER", ClientId = 1, PropertyId = 10, GuestId = 40 };
        h.DbContext.BookingSessions.Add(session);
        await h.DbContext.SaveChangesAsync();
        first.BookingSessionId = second.BookingSessionId = session.Id;
        await h.DbContext.SaveChangesAsync();
        await h.Service.PrepareManualOrderPaymentAsync(first.Id,
            new() { ReservationIds = [first.Id, second.Id] }, h.SuperAdmin);
        foreach (var row in new[] { first, second })
        {
            var activity = await h.DbContext.ReservationActivities.SingleAsync(a => a.ReservationId == row.Id && a.ActivityType == "PaymentPrepared");
            var timeline = (await h.Service.GetByIdAsync(row.Id)).Timeline;
            Assert.Equal(activity.OccurredAtUtc, Assert.Single(timeline, e => e.Type == ReservationTimelineEventType.PaymentPrepared).TimestampUtc);
            Assert.DoesNotContain(timeline, e => e.Type is ReservationTimelineEventType.Approved or ReservationTimelineEventType.RequestApproved);
        }
    }

    [Fact]
    public async Task GenuineRequestApproval_IsNotPaymentPreparation()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.PendingApproval);
        var detail = await h.Service.ApproveAsync(row.Id, h.Owner);
        Assert.Single(detail.Timeline, e => e.Type == ReservationTimelineEventType.RequestApproved);
        Assert.DoesNotContain(detail.Timeline, e => e.Type is ReservationTimelineEventType.Approved or ReservationTimelineEventType.PaymentPrepared);
    }

    [Theory]
    [InlineData(ReservationStatus.Pending)]
    [InlineData(ReservationStatus.Confirmed)]
    [InlineData(ReservationStatus.Cancelled)]
    public async Task AmbiguousApprovalSnapshot_StaysNeutralRegardlessOfCurrentStatus(ReservationStatus status)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(status);
        row.ApprovedAtUtc = DateTime.UtcNow.AddDays(-1);
        row.ApprovedByUserId = 1;
        await h.DbContext.SaveChangesAsync();
        var events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Equal(row.ApprovedAtUtc, Assert.Single(events, e => e.Type == ReservationTimelineEventType.Approved).TimestampUtc);
        Assert.DoesNotContain(events, e => e.Type is ReservationTimelineEventType.PaymentPrepared or ReservationTimelineEventType.RequestApproved or ReservationTimelineEventType.Confirmed);
    }

    [Fact]
    public async Task DistinctActivityIdsAtSameTime_AreNotMerged_AndInternalActivitiesAreNotProjected()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Cancelled);
        var at = DateTime.UtcNow.AddDays(-1);
        row.ApprovedAtUtc = at;
        h.DbContext.ReservationActivities.AddRange(
            Activity(row, "PaymentPrepared", at), Activity(row, "Approved", at),
            Activity(row, "PaymentPrepared", at, ReservationActivityVisibility.Internal));
        await h.DbContext.SaveChangesAsync();
        var admin = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Single(admin, e => e.Type == ReservationTimelineEventType.PaymentPrepared);
        Assert.Single(admin, e => e.Type == ReservationTimelineEventType.RequestApproved);
        Assert.DoesNotContain(admin, e => e.Type == ReservationTimelineEventType.Approved);
        var guest = (await h.Service.GetByIdForGuestUserAsync(3, row.Id)).Timeline;
        Assert.Equal(admin.Select(e => (e.Type, e.TimestampUtc)), guest.Select(e => (e.Type, e.TimestampUtc)));
        Assert.All(guest, e => { Assert.Null(e.Actor); Assert.Null(e.ActorUserId); Assert.Null(e.Note); });
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ManualReceiptEvents_UseServerRegistrationAndReviewTimestamps_NotEnteredDate(bool shared)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        var sibling = await h.AddReservationAsync(ReservationStatus.Pending, roomId: 31, roomTypeId: 21);
        var at = DateTime.UtcNow.AddHours(-1);
        row.PaidAtUtc = row.ConfirmedAtUtc = row.ChangedAtUtc = at;
        var approved = Receipt(row, verifiedAt: at);
        if (shared)
        {
            var session = new BookingSession { SessionCode = "RECEIPT-ORDER", ClientId = 1, PropertyId = 10 };
            h.DbContext.BookingSessions.Add(session);
            await h.DbContext.SaveChangesAsync();
            row.BookingSessionId = sibling.BookingSessionId = session.Id;
            approved.ReservationId = null;
            approved.BookingSessionId = session.Id;
            approved.Items.Add(new() { ReservationId = row.Id, AllocatedAmount = 100, Currency = "IRR" });
        }
        var rejected = Receipt(row, rejectedAt: at.AddMinutes(-2));
        h.DbContext.Payments.AddRange(approved, rejected);
        h.DbContext.ReservationActivities.Add(Activity(row, "PaymentConfirmed", at.AddMilliseconds(20)));
        await h.DbContext.SaveChangesAsync();
        var events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Equal(2, events.Count(e => e.Type == ReservationTimelineEventType.ManualReceiptSubmitted));
        Assert.Contains(events, e => e.Type == ReservationTimelineEventType.ManualReceiptSubmitted && e.TimestampUtc == approved.CreatedAtUtc);
        Assert.Equal(at, Assert.Single(events, e => e.Type == ReservationTimelineEventType.PaymentApproved).TimestampUtc);
        Assert.Equal(at.AddMinutes(-2), Assert.Single(events, e => e.Type == ReservationTimelineEventType.PaymentRejected).TimestampUtc);
        Assert.Equal(at, Assert.Single(events, e => e.Type == ReservationTimelineEventType.Confirmed).TimestampUtc);
        Assert.DoesNotContain(events, e => e.Type == ReservationTimelineEventType.Paid);
        Assert.Equal(events.OrderBy(e => e.TimestampUtc).ThenBy(e => e.Type), events);
        var other = (await h.Service.GetByIdAsync(sibling.Id)).Timeline;
        Assert.DoesNotContain(other, e => e.Type is ReservationTimelineEventType.ManualReceiptSubmitted or ReservationTimelineEventType.Confirmed);
    }

    [Fact]
    public async Task PendingReceipt_HasOnlyServerRegistration_NotAnApprovalOrConfirmation()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Pending);
        var receipt = Receipt(row);
        receipt.Status = PaymentStatus.Pending;
        receipt.ManualDetails!.VerificationStatus = ManualPaymentVerificationStatus.PendingVerification;
        h.DbContext.Payments.Add(receipt);
        await h.DbContext.SaveChangesAsync();
        var events = (await h.Service.GetByIdForGuestUserAsync(3, row.Id)).Timeline;
        Assert.Equal(receipt.CreatedAtUtc, Assert.Single(events, e => e.Type == ReservationTimelineEventType.ManualReceiptSubmitted).TimestampUtc);
        Assert.DoesNotContain(events, e => e.Type is ReservationTimelineEventType.PaymentApproved or ReservationTimelineEventType.PaymentRejected or ReservationTimelineEventType.Confirmed);
    }

    [Fact]
    public async Task ConfirmedAndPaidAtSameInstant_AreDistinctFacts_WithoutCurrentStatusInference()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Cancelled);
        var at = DateTime.UtcNow.AddDays(-1);
        row.PaidAtUtc = row.ConfirmedAtUtc = row.ChangedAtUtc = at;
        await h.DbContext.SaveChangesAsync();
        var events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Single(events, e => e.Type == ReservationTimelineEventType.Paid);
        Assert.Equal(at, Assert.Single(events, e => e.Type == ReservationTimelineEventType.Confirmed).TimestampUtc);
    }

    [Fact]
    public async Task ConfirmationAudit_IsCanonical_ExpirationAndCreationUseStoredFacts()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Cancelled);
        var at = DateTime.UtcNow.AddDays(-1);
        row.ConfirmedAtUtc = at;
        row.ExpiredAtUtc = at.AddHours(1);
        h.DbContext.AuditLogs.Add(new() { UserId = 1, EntityId = row.Id, EntityType = nameof(Reservation),
            Action = AuditAction.BookingConfirmed, OccurredAtUtc = at.AddSeconds(2) });
        await h.DbContext.SaveChangesAsync();
        var events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Equal(at.AddSeconds(2), Assert.Single(events, e => e.Type == ReservationTimelineEventType.Confirmed).TimestampUtc);
        Assert.Equal(row.ExpiredAtUtc, Assert.Single(events, e => e.Type == ReservationTimelineEventType.ExpirationRecorded).TimestampUtc);
        Assert.Single(events, e => e.Type == ReservationTimelineEventType.AdminCreated);
        row.Source = ReservationSource.Website;
        await h.DbContext.SaveChangesAsync();
        Assert.Single((await h.Service.GetByIdAsync(row.Id)).Timeline, e => e.Type == ReservationTimelineEventType.GuestRequested);
    }

    [Theory]
    [InlineData("System marked the unpaid reservation as payment expired.", ReservationTimelineEventType.PaymentExpired)]
    [InlineData("Reservation payment window expired.", ReservationTimelineEventType.PaymentExpired)]
    [InlineData("Unknown historical expiration", ReservationTimelineEventType.ExpirationRecorded)]
    public async Task ExpirationMeaning_ComesFromRecordedOperation_NotCurrentStatus(string description, ReservationTimelineEventType type)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Cancelled);
        h.DbContext.AuditLogs.Add(new() { UserId = 1, EntityId = row.Id, EntityType = nameof(Reservation),
            Action = AuditAction.BookingExpired, OccurredAtUtc = DateTime.UtcNow, Description = description });
        await h.DbContext.SaveChangesAsync();
        Assert.Single((await h.Service.GetByIdAsync(row.Id)).Timeline, e => e.Type == type);
    }

    [Fact]
    public async Task ApprovalTimeout_IsNotMislabelledAsPaymentExpiration()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.PendingApproval, approvalExpiresAtUtc: DateTime.UtcNow.AddMinutes(-1));
        await h.Service.ExpireApprovalWindowAsync(row.Id);
        var events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        // The harness captures audit calls rather than persisting them. Seed that recorded call.
        var log = Assert.Single(h.AuditLogService.Entries, e => e.Action == AuditAction.BookingExpired);
        h.DbContext.AuditLogs.Add(new() { UserId = 1, EntityId = row.Id, EntityType = nameof(Reservation),
            Action = log.Action, OccurredAtUtc = row.ExpiredAtUtc!.Value, Description = log.Description });
        await h.DbContext.SaveChangesAsync();
        events = (await h.Service.GetByIdAsync(row.Id)).Timeline;
        Assert.Single(events, e => e.Type == ReservationTimelineEventType.ApprovalExpired);
        Assert.DoesNotContain(events, e => e.Type == ReservationTimelineEventType.PaymentExpired);
    }

    private static ReservationActivity Activity(Reservation row, string type, DateTime at,
        ReservationActivityVisibility visibility = ReservationActivityVisibility.PropertyVisible) => new()
    {
        ReservationId = row.Id, ActivityType = type, OccurredAtUtc = at, Visibility = visibility,
        ActorUserId = 1, ActorDisplayName = "PRIVATE ACTOR", Title = "PRIVATE TITLE", Details = "PRIVATE NOTE"
    };

    private static Payment Receipt(Reservation row, DateTime? verifiedAt = null, DateTime? rejectedAt = null) => new()
    {
        ReservationId = row.Id, Amount = 100, Currency = "IRR", Channel = PaymentChannel.Manual,
        Status = verifiedAt.HasValue ? PaymentStatus.Successful : PaymentStatus.Failed,
        ManualDetails = new()
        {
            Method = ManualPaymentMethod.BankTransfer, PaymentDate = new(2000, 1, 1),
            VerificationStatus = verifiedAt.HasValue ? ManualPaymentVerificationStatus.Approved : ManualPaymentVerificationStatus.Rejected,
            SubmittedAtUtc = DateTime.UtcNow, SubmittedByUserId = 1,
            VerifiedAtUtc = verifiedAt, VerifiedByUserId = verifiedAt.HasValue ? 1 : null,
            RejectedAtUtc = rejectedAt, RejectedByUserId = rejectedAt.HasValue ? 1 : null,
            Notes = "PRIVATE NOTE", RejectionReason = "PRIVATE REASON"
        }
    };
}
