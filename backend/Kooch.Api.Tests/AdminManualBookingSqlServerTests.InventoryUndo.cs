using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private async Task<Guid> UndoWrite(Seed seed, int remaining, params DateOnly[] dates)
    {
        await using var db = Open();
        var saved = await InventoryWriter(db).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, new() { RemainingCapacity = remaining, IsClosed = false,
                Items = (dates.Length == 0 ? new[] { Arrival } : dates).Select(date => new BulkInventoryCellItem
                    { RoomTypeId = seed.RoomTypeId, Date = date }).ToArray() });
        return saved.First().InventoryOperationId!.Value;
    }

    private async Task<InventoryUndoPreview> UndoPreview(Seed seed, Guid operation)
    {
        await using var db = Open();
        return await InventoryWriter(db).PreviewInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation);
    }

    private async Task<InventoryUndoResult> UndoApply(Seed seed, Guid operation)
    {
        var preview = await UndoPreview(seed, operation);
        Assert.True(preview.CanUndo, string.Join(", ", preview.Conflicts.Select(conflict => conflict.Code)));
        await using var db = Open();
        return await InventoryWriter(db).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            operation, new() { ReviewHash = preview.ReviewHash! });
    }

    private async Task UndoRejected(Seed seed, Guid operation, string code)
    {
        var preview = await UndoPreview(seed, operation);
        Assert.False(preview.CanUndo); Assert.Null(preview.ReviewHash);
        Assert.Contains(preview.Conflicts, conflict => conflict.Code == code);
        await using var db = Open();
        await Assert.ThrowsAsync<InventoryUndoConflictException>(() => InventoryWriter(db).ApplyInventoryUndoAsync(
            seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation, new() { ReviewHash = new string('A', 64) }));
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_SingleAndBulkRestoreExactValuesWithoutChangingReservations()
    {
        foreach (var bulk in new[] { false, true })
        {
            var seed = await SeedAsync();
            int reservationId;
            await using (var setup = Open())
            {
                reservationId = (await Reservations(setup).CreateAsync(Request(seed, 1),
                    (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
                await Reservations(setup).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
                foreach (var row in await setup.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync())
                { row.MinNightsOverride = 2; row.OriginalPrice = 20; row.Price = 10; row.IsClosed = true; }
                await setup.SaveChangesAsync();
            }
            Guid operation;
            if (bulk) operation = await UndoWrite(seed, 1, Arrival, Arrival.AddDays(1));
            else
            {
                await using var db = Open();
                operation = (await InventoryWriter(db).UpsertInventoryDayAsync(seed.AdminId, UserRole.SuperAdmin,
                    seed.PropertyId, new() { RoomTypeId = seed.RoomTypeId, Date = Arrival, RemainingCapacity = 1,
                        IsClosed = false })).InventoryOperationId!.Value;
            }
            var applied = await UndoApply(seed, operation);
            Assert.Equal(operation, applied.OperationId);
            await using var verify = Open();
            Assert.All(await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row =>
            { Assert.Equal(3, row.AvailableCount); Assert.True(row.IsClosed); Assert.Equal(2, row.MinNightsOverride);
                Assert.Equal(AvailabilityStatus.OnRequest, row.Status); Assert.Equal(10, row.Price); Assert.Equal(20, row.OriginalPrice); });
            var reservation = await verify.Reservations.SingleAsync(row => row.Id == reservationId);
            Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, reservation.Status); Assert.Equal(200, reservation.FinalAmount);
            var audit = await verify.AuditLogs.SingleAsync(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("InventoryUndo"));
            var json = JsonDocument.Parse(audit.NewValuesJson!).RootElement.GetProperty("InventoryUndo");
            Assert.Equal(operation.ToString(), json.GetProperty("OriginalOperationId").GetString());
            Assert.Equal(applied.UndoOperationId.ToString(), json.GetProperty("UndoOperationId").GetString());
            var revisions = json.GetProperty("Cells").EnumerateArray().ToArray();
            Assert.Equal(bulk ? 2 : 1, revisions.Length);
            Assert.All(revisions, revision =>
            {
                Assert.Equal(2, revision.GetProperty("SupersededRecord").GetProperty("AvailableCount").GetInt32());
                Assert.Equal(3, revision.GetProperty("RestoredRecord").GetProperty("AvailableCount").GetInt32());
                Assert.Equal(8, revision.GetProperty("RestoredFromRowVersion").GetBytesFromBase64().Length);
                Assert.NotEqual(revision.GetProperty("SupersededRecord").GetProperty("RowVersion").GetString(),
                    revision.GetProperty("RestoredRecord").GetProperty("RowVersion").GetString());
            });
        }
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_NewRecordRestoresAbsence_AndDuplicateIsRejected()
    {
        var seed = await SeedAsync(); var date = Arrival.AddDays(2);
        var operation = await UndoWrite(seed, 1, date);
        await UndoApply(seed, operation);
        await using var verify = Open();
        Assert.False(await verify.Availabilities.AnyAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == date));
        await UndoRejected(seed, operation, "AlreadyUndone");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_SequentialReverseOrderFollowsOnlyProvenUndoRevisions()
    {
        var seed = await SeedAsync();
        var a = await UndoWrite(seed, 1); var b = await UndoWrite(seed, 2); var c = await UndoWrite(seed, 0);
        await UndoRejected(seed, a, "InventoryChanged");
        await UndoApply(seed, c); await UndoApply(seed, b); await UndoApply(seed, a);
        await UndoRejected(seed, a, "AlreadyUndone");
        await using var verify = Open();
        Assert.Equal(3, (await verify.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount);
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_InventoryChangeAndRevertWithoutUndoIsAConflict()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1);
        await UndoWrite(seed, 2); await UndoWrite(seed, 1);
        await UndoRejected(seed, operation, "InventoryChanged");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_UnloggedInterveningChangeCannotBeLaunderedByALegitimateUndo()
    {
        var seed = await SeedAsync(); var a = await UndoWrite(seed, 1);
        await using (var edit = Open())
        {
            var row = await edit.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival);
            row.AvailableCount = 2; await edit.SaveChangesAsync(); row.AvailableCount = 1; await edit.SaveChangesAsync();
        }
        var b = await UndoWrite(seed, 2); await UndoApply(seed, b);
        await UndoRejected(seed, a, "InventoryChanged");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_ClaimChangeAndRevertIsDetectedByReservationVersion()
    {
        var seed = await SeedAsync(); int reservationId;
        await using (var setup = Open())
        {
            reservationId = (await Reservations(setup).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            await Reservations(setup).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
        }
        var operation = await UndoWrite(seed, 1);
        await using (var change = Open())
        {
            var row = await change.Reservations.SingleAsync(row => row.Id == reservationId);
            row.Status = ReservationStatus.Confirmed; await change.SaveChangesAsync();
            row.Status = ReservationStatus.ApprovedAwaitingPayment; await change.SaveChangesAsync();
        }
        await UndoRejected(seed, operation, "ReservationClaimsChanged");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_TransientClaimThatEndedAfterOperationStillBlocksUndo()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 2);
        await using (var change = Open())
        {
            var id = (await Reservations(change).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            await Reservations(change).ApproveAsync(id, (seed.AdminId, UserRole.SuperAdmin));
            var row = await change.Reservations.SingleAsync(row => row.Id == id);
            row.Status = ReservationStatus.PaymentExpired; await change.SaveChangesAsync();
        }
        await UndoRejected(seed, operation, "ReservationClaimsChanged");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_PhysicalCapacityChangeAndRevertIsDetectedByAudit()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1);
        await using (var change = Open())
            await PhysicalWriter(change).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, PhysicalReduction(4));
        await UndoRejected(seed, operation, "PhysicalCapacityChanged");
        await using (var change = Open())
            await PhysicalWriter(change).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, PhysicalReduction(3));
        await UndoRejected(seed, operation, "PhysicalCapacityChanged");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_OwnershipAndPropertyIsolationAreEnforced()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1); var other = await SeedAsync();
        await using var db = Open();
        var admin = new User { FirstName = "Other", LastName = "Admin", Role = UserRole.SuperAdmin };
        var denied = new User { FirstName = "Denied", LastName = "User", Role = UserRole.Client };
        db.Users.AddRange(admin, denied); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => InventoryWriter(db).PreviewInventoryUndoAsync(
            admin.Id, UserRole.SuperAdmin, seed.PropertyId, operation));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => InventoryWriter(db).ApplyInventoryUndoAsync(
            admin.Id, UserRole.SuperAdmin, seed.PropertyId, operation, new() { ReviewHash = new string('A', 64) }));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => InventoryWriter(db).PreviewInventoryUndoAsync(
            seed.AdminId, UserRole.SuperAdmin, other.PropertyId, operation));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => InventoryWriter(db).PreviewInventoryUndoAsync(
            denied.Id, UserRole.Client, seed.PropertyId, operation));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => InventoryWriter(db).ApplyInventoryUndoAsync(
            denied.Id, UserRole.Client, seed.PropertyId, operation, new() { ReviewHash = new string('A', 64) }));
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_StaleFingerprintRequiresRenewedReviewEvenAfterLegitimateRestoration()
    {
        var seed = await SeedAsync(); var a = await UndoWrite(seed, 1);
        var preview = await UndoPreview(seed, a);
        var b = await UndoWrite(seed, 2); await UndoApply(seed, b);
        await using var db = Open();
        var error = await Assert.ThrowsAsync<InventoryUndoConflictException>(() => InventoryWriter(db).ApplyInventoryUndoAsync(
            seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, a, new() { ReviewHash = preview.ReviewHash! }));
        Assert.Equal("InventoryUndoReviewChanged", error.Code); Assert.True(error.Preview.CanUndo);
        await UndoApply(seed, a);
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_CommitFailureRollsBackAllCellsAndCompensatingAudit()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1, Arrival, Arrival.AddDays(1));
        var preview = await UndoPreview(seed, operation); var gate = new CommitGate(fail: true);
        await using var db = Open(gate);
        var undo = InventoryWriter(db).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            operation, new() { ReviewHash = preview.ReviewHash! });
        try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); }
        finally { gate.Release.TrySetResult(); }
        await Assert.ThrowsAsync<IOException>(async () => await undo);
        await using var verify = Open();
        Assert.All(await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(1, row.AvailableCount));
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("InventoryUndo")));
        Assert.True((await UndoPreview(seed, operation)).CanUndo);
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_AuditInsertFailureRollsBackRestoration()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1); var preview = await UndoPreview(seed, operation);
        await using var db = Open(new FailUndoAuditInsert());
        await Assert.ThrowsAsync<IOException>(() => InventoryWriter(db).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! }));
        await using var verify = Open();
        Assert.Equal(1, (await verify.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount);
        Assert.True((await UndoPreview(seed, operation)).CanUndo);
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_ConcurrentDuplicateWaitsAndCannotUndoTwice()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1); var preview = await UndoPreview(seed, operation);
        var gate = new CommitGate(); var signal = new CommandSignal();
        await using var first = Open(gate); await using var second = Open(signal);
        var left = InventoryWriter(first).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            operation, new() { ReviewHash = preview.ReviewHash! });
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var right = InventoryWriter(second).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            operation, new() { ReviewHash = preview.ReviewHash! });
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        await left;
        var error = await Assert.ThrowsAsync<InventoryUndoConflictException>(async () => await right);
        Assert.Contains(error.Preview.Conflicts, conflict => conflict.Code == "AlreadyUndone");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_HistoricalInconsistentBeforeStateCannotBeRestored()
    {
        var seed = await SeedAsync();
        await using var db = Open();
        var id = (await Reservations(db).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
        await Reservations(db).ApproveAsync(id, (seed.AdminId, UserRole.SuperAdmin));
        (await db.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount = 0;
        await db.SaveChangesAsync();
        var request = new BulkInventoryCellsRequest { RemainingCapacity = 1,
            Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival }] };
        request.AdjustmentReviewHash = (await InventoryWriter(db).PreviewInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, request)).ReviewHash;
        request.ConfirmAdjustedCapacity = true;
        var operation = (await InventoryWriter(db).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, request)).Single().InventoryOperationId!.Value;
        await UndoRejected(seed, operation, "InconsistentHistoricalState");
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_NewRecordWithRelatedReservationCannotBeDeleted()
    {
        var seed = await SeedAsync(); var date = Arrival.AddDays(2); var operation = await UndoWrite(seed, 1, date);
        await using (var setup = Open())
        {
            setup.Reservations.Add(new Reservation { PropertyId = seed.PropertyId, RoomTypeId = seed.RoomTypeId,
                RoomId = seed.Rooms[0], ClientId = seed.AdminId, GuestId = seed.GuestId,
                ReservationNumber = "UNDO-" + Guid.NewGuid().ToString("N")[..20], CheckInDate = date, CheckOutDate = date.AddDays(1),
                AdultCount = 1, TotalPrice = 100, FinalAmount = 100, Status = ReservationStatus.PendingApproval });
            await setup.SaveChangesAsync();
        }
        await UndoRejected(seed, operation, "UnsafeRecordDeletion");
        await using var verify = Open();
        Assert.True(await verify.Availabilities.AnyAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == date));
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_OneConflictingCellRejectsTheEntireBulk()
    {
        var seed = await SeedAsync(); var operation = await UndoWrite(seed, 1, Arrival, Arrival.AddDays(1));
        await UndoWrite(seed, 2, Arrival.AddDays(1));
        await UndoRejected(seed, operation, "InventoryChanged");
        await using var verify = Open();
        var rows = await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).OrderBy(row => row.Date).ToArrayAsync();
        Assert.Equal(1, rows[0].AvailableCount); Assert.Equal(2, rows[1].AvailableCount);
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("InventoryUndo")));
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_DoesNotUndoLegacyPriceChanges()
    {
        var seed = await SeedAsync(); await using var db = Open();
        var operation = (await InventoryWriter(db).SetAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId,
            new() { StartDate = Arrival, EndDate = Arrival, RemainingCapacity = 1, Price = 200 })).Single().InventoryOperationId!.Value;
        await UndoRejected(seed, operation, "MixedPriceOperation");
        Assert.Equal(200, (await db.Availabilities.AsNoTracking().SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).Price);
    }

    [SqlServerWalletFact]
    public async Task InventoryUndo_AndReservationPreparationSerializeInBothOrders()
    {
        foreach (var undoFirst in new[] { true, false })
        {
            var seed = await SeedAsync(); int reservationId;
            await using (var setup = Open())
                reservationId = (await Reservations(setup).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            var operation = await UndoWrite(seed, 2); var preview = await UndoPreview(seed, operation);
            Assert.True(preview.CanUndo);
            var gate = new CommitGate(); var signal = new CommandSignal();
            await using var first = Open(gate); await using var second = Open(signal);
            Task left = undoFirst
                ? InventoryWriter(first).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
                    operation, new() { ReviewHash = preview.ReviewHash! })
                : Reservations(first).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            Task right = undoFirst
                ? Reservations(second).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin))
                : InventoryWriter(second).ApplyInventoryUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
                    operation, new() { ReviewHash = preview.ReviewHash! });
            try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
            finally { gate.Release.TrySetResult(); }
            await left;
            if (undoFirst) await right;
            else
            {
                var error = await Assert.ThrowsAsync<InventoryUndoConflictException>(async () => await right);
                Assert.Contains(error.Preview.Conflicts, conflict => conflict.Code == "ReservationClaimsChanged");
            }
            await using var verify = Open();
            Assert.Equal(undoFirst ? 3 : 2, (await verify.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount);
            Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, (await verify.Reservations.SingleAsync(row => row.Id == reservationId)).Status);
        }
    }

    private sealed class FailUndoAuditInsert : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.Context!.ChangeTracker.Entries<AuditLog>().Any(entry => entry.State == EntityState.Added &&
                entry.Entity.NewValuesJson?.Contains("InventoryUndo") == true)) throw new IOException("Injected Undo audit failure.");
            return ValueTask.FromResult(result);
        }
    }
}
