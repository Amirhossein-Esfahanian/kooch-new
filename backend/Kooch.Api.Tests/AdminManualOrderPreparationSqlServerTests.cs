using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    [SqlServerWalletFact]
    public async Task GroupPreparation_ThreeMembers_ShareDeadlineHoldAndSnapshotWithoutPayment()
    {
        foreach (var named in new[] { false, true })
        {
            var seed = await SeedReceivedAsync(named);
            await using (var snapshots = Open())
            {
                var title = await snapshots.SiteSettings.SingleOrDefaultAsync(row => row.Key == "pricing.currencyLabel");
                if (title is null) snapshots.SiteSettings.Add(new() { Key = "pricing.currencyLabel", Value = "عنوان زمان رزرو" });
                else title.Value = "عنوان زمان رزرو";
                await snapshots.SaveChangesAsync();
            }
            var ids = await PendingAvailableAsync(seed);
            await using (var settings = Open())
            {
                (await settings.SiteSettings.SingleAsync(row => row.Key == "pricing.currencyLabel")).Value = "عنوان جدید سایت";
                await settings.SaveChangesAsync();
            }
            await using (var db = Open())
            {
                var service = PreparationService(db);
                var preview = await service.GetManualOrderPreparationAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin));
                Assert.True(preview.CanPrepare);
                Assert.Equal(3, preview.EligibleCount);
                Assert.Equal(600m, preview.EligibleAmount);
                Assert.Equal("عنوان زمان رزرو", preview.CurrencyLabel);
                Assert.All(preview.Reservations, row => Assert.Equal("عنوان زمان رزرو", row.CurrencyLabel));
                Assert.Equal(ids, preview.Reservations.Select(row => row.ReservationId));
                var result = await service.PrepareManualOrderPaymentAsync(ids[0], new() { ReservationIds = ids }, (seed.AdminId, UserRole.SuperAdmin));
                Assert.All(result.Reservations, row => Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, row.Status));
                Assert.Single(result.Reservations.Select(row => row.PaymentExpiresAtUtc).Distinct());
            }
            await using var fresh = Open();
            var members = await fresh.Reservations.Where(row => ids.Contains(row.Id)).ToListAsync();
            Assert.All(members, row => { Assert.NotNull(row.PaymentExpiresAtUtc); Assert.Null(row.PaidAtUtc); Assert.Null(row.ConfirmedAtUtc); });
            Assert.Equal(3, await fresh.ReservationActivities.CountAsync(row => ids.Contains(row.ReservationId) && row.ActivityType == "PaymentPrepared"));
            Assert.False(await fresh.Payments.AnyAsync(row => row.BookingSessionId == members[0].BookingSessionId));
            Assert.Equal(0, (await new EffectiveAvailabilityService(fresh).GetRangeAsync([seed.RoomTypeId], Arrival, Arrival.AddDays(2)))
                [seed.RoomTypeId].Nights[Arrival].RemainingCapacity);
        }
    }

    [SqlServerWalletFact]
    public async Task GroupPreparation_CombinedCapacityAndStaleAvailableNight_RejectWholeSelection()
    {
        foreach (var onRequest in new[] { false, true })
        {
            var seed = await SeedReceivedAsync();
            var ids = await PendingAvailableAsync(seed);
            await using (var db = Open())
            {
                var service = PreparationService(db);
                Assert.True((await service.GetManualOrderPreparationAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin))).CanPrepare);
                foreach (var night in await db.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToListAsync())
                {
                    if (onRequest) night.Status = AvailabilityStatus.OnRequest;
                    else night.AvailableCount = 2; // Every member fits individually, but the group does not.
                }
                await db.SaveChangesAsync();
                var preview = await service.GetManualOrderPreparationAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin));
                Assert.False(preview.CanPrepare);
                if (!onRequest) { Assert.Equal(3, preview.EligibleCount); Assert.NotNull(preview.BlockingReason); }
                await Assert.ThrowsAsync<InvalidOperationException>(() => service.PrepareManualOrderPaymentAsync(ids[0],
                    new() { ReservationIds = ids }, (seed.AdminId, UserRole.SuperAdmin)));
            }
            foreach (var id in ids) await AssertStillPendingAsync(id);
        }
    }

    [SqlServerWalletFact]
    public async Task GroupPreparation_MixedStates_OnlyPendingChangesAndPreviousDeadlineIsPreserved()
    {
        foreach (var status in new[] { ReservationStatus.PendingApproval, ReservationStatus.Confirmed, ReservationStatus.Paid,
            ReservationStatus.Cancelled, ReservationStatus.Rejected, ReservationStatus.PaymentExpired })
        {
            var seed = await SeedReceivedAsync();
            var ids = await PendingAvailableAsync(seed);
            DateTime? priorDeadline;
            await using (var db = Open())
            {
                var service = PreparationService(db);
                priorDeadline = (await service.PrepareManualPaymentAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin))).PaymentExpiresAtUtc;
                (await db.Reservations.SingleAsync(row => row.Id == ids[1])).Status = status;
                await db.SaveChangesAsync();
            }
            await using (var db = Open())
            {
                var service = PreparationService(db);
                var preview = await service.GetManualOrderPreparationAsync(ids[2], (seed.AdminId, UserRole.SuperAdmin));
                Assert.True(preview.CanPrepare);
                Assert.Equal(1, preview.EligibleCount);
                var details = await service.GetByIdAsync(ids[0]);
                await service.ApplyAdminOrderSummaryAsync(details, (seed.AdminId, UserRole.SuperAdmin));
                await service.ApplyAdminManualPaymentActionsAsync(details, (seed.AdminId, UserRole.SuperAdmin));
                Assert.False(details.CanPrepareManualPayment);
                Assert.True(details.CanPrepareManualOrderPayment);
                Assert.All(preview.Reservations.Where(row => !row.Eligible), row => Assert.NotNull(row.ExclusionReason));
                await service.PrepareManualOrderPaymentAsync(ids[2], new() { ReservationIds = [ids[2]] }, (seed.AdminId, UserRole.SuperAdmin));
            }
            await using var fresh = Open();
            Assert.Equal(priorDeadline, (await fresh.Reservations.SingleAsync(row => row.Id == ids[0])).PaymentExpiresAtUtc);
            Assert.Equal(status, (await fresh.Reservations.SingleAsync(row => row.Id == ids[1])).Status);
            Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, (await fresh.Reservations.SingleAsync(row => row.Id == ids[2])).Status);
        }
    }

    [SqlServerWalletFact]
    public async Task GroupPreparation_PermissionsAndForeignMembers_CannotReadOrPrepare()
    {
        var seed = await SeedReceivedAsync();
        var ids = await PendingAvailableAsync(seed);
        var other = await SeedReceivedAsync();
        var foreign = await PendingAvailableAsync(other);
        await using (var db = Open())
        {
            var service = PreparationService(db);
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetManualOrderPreparationAsync(ids[0], (seed.AdminId, UserRole.Client)));
            var ownerId = (await db.Properties.SingleAsync(row => row.Id == seed.PropertyId)).OwnerId;
            (await db.Users.SingleAsync(row => row.Id == ownerId)).Role = UserRole.AdminAssistant;
            await db.SaveChangesAsync();
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.PrepareManualOrderPaymentAsync(ids[0],
                new() { ReservationIds = ids }, (ownerId, UserRole.AdminAssistant)));
            if (!await db.Permissions.AnyAsync(row => row.Key == PermissionKey.ManageReservations))
                db.Permissions.Add(new() { Key = PermissionKey.ManageReservations, Name = "Synthetic reservations" });
            db.UserPermissions.Add(new() { UserId = ownerId, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
            await db.SaveChangesAsync();
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetManualOrderPreparationAsync(foreign[0], (ownerId, UserRole.AdminAssistant)));
            await Assert.ThrowsAsync<ArgumentException>(() => service.PrepareManualOrderPaymentAsync(ids[0],
                new() { ReservationIds = [ids[0], foreign[0]] }, (ownerId, UserRole.AdminAssistant)));
            var ownSession = (await db.Reservations.AsNoTracking().SingleAsync(row => row.Id == ids[0])).BookingSessionId;
            (await db.Reservations.SingleAsync(row => row.Id == foreign[0])).BookingSessionId = ownSession;
            await db.SaveChangesAsync();
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetManualOrderPreparationAsync(ids[0], (ownerId, UserRole.AdminAssistant)));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.PrepareManualOrderPaymentAsync(ids[0],
                new() { ReservationIds = ids }, (ownerId, UserRole.AdminAssistant)));
        }
        foreach (var id in ids) await AssertStillPendingAsync(id);
        foreach (var id in foreign) await AssertStillPendingAsync(id);
    }

    [SqlServerWalletFact]
    public async Task GroupPreparation_FailureAfterWrite_RollsBackAllMembersHoldsAndAudit()
    {
        var seed = await SeedReceivedAsync();
        var ids = await PendingAvailableAsync(seed);
        var gate = new CommitGate(fail: true);
        await using (var db = Open(gate))
        {
            var prepare = PreparationService(db).PrepareManualOrderPaymentAsync(ids[0], new() { ReservationIds = ids }, (seed.AdminId, UserRole.SuperAdmin));
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            try { Assert.Equal(3, await db.Reservations.AsNoTracking().CountAsync(row => ids.Contains(row.Id) && row.Status == ReservationStatus.ApprovedAwaitingPayment)); }
            finally { gate.Release.TrySetResult(); }
            await Assert.ThrowsAsync<IOException>(() => prepare);
        }
        foreach (var id in ids) await AssertStillPendingAsync(id);
        await using var fresh = Open();
        Assert.False(await fresh.AuditLogs.AnyAsync(row => ids.Contains(row.EntityId ?? 0) && row.EntityType == nameof(Reservation) && row.Action == AuditAction.BookingApproved));
        Assert.Equal(3, (await new EffectiveAvailabilityService(fresh).GetRangeAsync([seed.RoomTypeId], Arrival, Arrival.AddDays(2)))
            [seed.RoomTypeId].Nights[Arrival].RemainingCapacity);
    }

    [SqlServerWalletFact]
    public async Task GroupPreparation_OverlappingRetries_KeepOneHoldDeadlineAndActivityPerMember()
    {
        var seed = await SeedReceivedAsync();
        var ids = await PendingAvailableAsync(seed);
        var gate = new CommitGate(); var signal = new CommandSignal();
        await using var firstDb = Open(gate);
        await using var secondDb = Open(signal);
        await secondDb.Reservations.Where(row => ids.Contains(row.Id)).ToListAsync(); // Deliberately stale tracked entities.
        var request = new ManualOrderPreparationRequest { ReservationIds = ids };
        var first = PreparationService(firstDb).PrepareManualOrderPaymentAsync(ids[0], request, (seed.AdminId, UserRole.SuperAdmin));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = PreparationService(secondDb).PrepareManualOrderPaymentAsync(ids[0], request, (seed.AdminId, UserRole.SuperAdmin));
        await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        await Task.Delay(200);
        Assert.False(second.IsCompleted);
        gate.Release.TrySetResult();
        var results = await Task.WhenAll(first, second).WaitAsync(TimeSpan.FromSeconds(45));
        Assert.Equal(results[0].Reservations.Select(row => row.PaymentExpiresAtUtc), results[1].Reservations.Select(row => row.PaymentExpiresAtUtc));
        await using var fresh = Open();
        var retry = await PreparationService(fresh).PrepareManualOrderPaymentAsync(ids[0], request, (seed.AdminId, UserRole.SuperAdmin));
        Assert.Equal(results[0].Reservations.Select(row => row.PaymentExpiresAtUtc), retry.Reservations.Select(row => row.PaymentExpiresAtUtc));
        Assert.Equal(3, await fresh.ReservationActivities.CountAsync(row => ids.Contains(row.ReservationId) && row.ActivityType == "PaymentPrepared"));
        Assert.Equal(0, (await new EffectiveAvailabilityService(fresh).GetRangeAsync([seed.RoomTypeId], Arrival, Arrival.AddDays(2)))
            [seed.RoomTypeId].Nights[Arrival].RemainingCapacity);
    }
}
