using System.Text.Json;
using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private async Task<Guid> PricingUndoWrite(Seed seed, decimal amount)
    {
        await using var db = Open();
        return (await PriceWriter(db).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            PriceUpdate(seed, amount)))[0].PricingOperationId!.Value;
    }

    private async Task<PricingUndoPreview> PricingPreview(Seed seed, Guid operation)
    {
        await using var db = Open();
        return await PriceWriter(db).PreviewPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation);
    }

    private async Task<PricingUndoResult> PricingApply(Seed seed, Guid operation)
    {
        var preview = await PricingPreview(seed, operation);
        Assert.True(preview.CanUndo, string.Join(", ", preview.Conflicts.Select(conflict => conflict.Code)));
        await using var db = Open();
        return await PriceWriter(db).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            operation, new() { ReviewHash = preview.ReviewHash! });
    }

    private async Task PricingUndoRejected(Seed seed, Guid operation, string code)
    {
        var preview = await PricingPreview(seed, operation);
        Assert.False(preview.CanUndo); Assert.Null(preview.ReviewHash);
        Assert.Contains(preview.Conflicts, conflict => conflict.Code == code);
        await using var db = Open();
        var error = await Assert.ThrowsAsync<PricingUndoConflictException>(() => PriceWriter(db).ApplyPricingUndoAsync(
            seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation, new() { ReviewHash = new string('A', 64) }));
        Assert.Equal("PricingUndoConflict", error.Code);
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_BulkRestoresMultipleRoomsWithExactHistoryAndCompensatingAudit()
    {
        var seed = await SeedAsync(); int otherRoom;
        await using (var setup = Open())
        {
            var room = new RoomType { PropertyId = seed.PropertyId, Name = "Undo second", Slug = $"undo-{Guid.NewGuid():N}", IsActive = true };
            setup.RoomTypes.Add(room); await setup.SaveChangesAsync(); otherRoom = room.Id;
            setup.RoomDailyPrices.Add(new() { RoomTypeId = otherRoom, Date = Arrival, BasePrice = 80.25m });
            await setup.SaveChangesAsync();
        }
        Guid operation;
        await using (var write = Open())
        {
            var request = PriceUpdate(seed, 150.75m);
            request.Items = [.. request.Items, new() { RoomTypeId = otherRoom, Date = Arrival }];
            operation = (await PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request))[0].PricingOperationId!.Value;
        }
        var preview = await PricingPreview(seed, operation);
        Assert.Equal(3, preview.Cells.Count);
        var result = await PricingApply(seed, operation);
        await using var verify = Open();
        Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(100, row.BasePrice));
        Assert.Equal(80.25m, (await verify.RoomDailyPrices.SingleAsync(row => row.RoomTypeId == otherRoom)).BasePrice);
        var audits = await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("PricingUndo")).ToArrayAsync();
        Assert.Equal(2, audits.Length);
        foreach (var audit in audits)
        {
            var snapshot = JsonDocument.Parse(audit.NewValuesJson!).RootElement.GetProperty("PricingUndo");
            Assert.Equal(result.UndoOperationId.ToString(), snapshot.GetProperty("UndoOperationId").GetString());
            Assert.Equal(operation.ToString(), snapshot.GetProperty("OriginalOperationId").GetString());
            var histories = await verify.RoomDailyPriceHistory.Where(row => row.AuditLogId == audit.Id).ToArrayAsync();
            Assert.NotEmpty(histories); Assert.All(histories, row => Assert.Equal(150.75m, row.OldBasePrice));
            Assert.All(snapshot.GetProperty("Cells").EnumerateArray(), cell =>
            {
                Assert.Equal(150.75m, cell.GetProperty("SupersededRecord").GetProperty("BasePrice").GetDecimal());
                Assert.Equal(cell.GetProperty("SupersededRecord").GetProperty("Id").GetInt32(),
                    cell.GetProperty("RestoredRecord").GetProperty("Id").GetInt32());
            });
        }
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_CopyRestoresZeroVersusAbsentDestinationWithoutChangingSource()
    {
        var seed = await SeedAsync(); int zeroId;
        await using (var setup = Open())
        {
            var zero = new RoomDailyPrice { RoomTypeId = seed.RoomTypeId, Date = Arrival, GuestType = PricingGuestType.Foreign, BasePrice = 0 };
            setup.RoomDailyPrices.Add(zero); await setup.SaveChangesAsync(); zeroId = zero.Id;
        }
        Guid operation;
        await using (var write = Open()) operation = (await PriceWriter(write).CopyAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, PriceCopy(seed)))[0].PricingOperationId!.Value;
        var preview = await PricingPreview(seed, operation);
        Assert.Contains(preview.Cells, cell => cell.Date == Arrival && cell.RestoreRecordExists && cell.BasePrice == 0);
        Assert.Contains(preview.Cells, cell => cell.Date == Arrival.AddDays(1) && !cell.RestoreRecordExists && cell.BasePrice is null);
        await PricingApply(seed, operation);
        await using var verify = Open();
        var foreign = Assert.Single(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId && row.GuestType == PricingGuestType.Foreign).ToArrayAsync());
        Assert.Equal(zeroId, foreign.Id); Assert.Equal(0, foreign.BasePrice);
        Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId && row.GuestType == PricingGuestType.Iranian).ToArrayAsync(), row => Assert.Equal(100, row.BasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_ZeroRecordCreationRestoresAbsenceWithoutFictitiousHistory()
    {
        var seed = await SeedAsync(); Guid operation;
        await using (var write = Open())
            operation = (await PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
                new() { BasePrice = 0, GuestType = PricingGuestType.Foreign, Items = PriceUpdate(seed, 0).Items }))[0].PricingOperationId!.Value;
        await PricingApply(seed, operation);
        await using var verify = Open();
        Assert.False(await verify.RoomDailyPrices.AnyAsync(row => row.RoomTypeId == seed.RoomTypeId && row.GuestType == PricingGuestType.Foreign));
        Assert.False(await verify.RoomDailyPriceHistory.AnyAsync(row => row.PropertyId == seed.PropertyId));
        Assert.Equal(2, await verify.AuditLogs.CountAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_SequentialCompensatingChainRestoresEachPriorRevisionAndRejectsDuplicate()
    {
        var seed = await SeedAsync(); var a = await PricingUndoWrite(seed, 150);
        var b = await PricingUndoWrite(seed, 200); var c = await PricingUndoWrite(seed, 250);
        await PricingUndoRejected(seed, a, "PricingChanged");
        foreach (var (operation, expected) in new[] { (c, 200), (b, 150), (a, 100) })
        {
            await PricingApply(seed, operation);
            await using var verify = Open();
            Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(expected, row.BasePrice));
            await PricingUndoRejected(seed, operation, "AlreadyUndone");
        }
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_ChangeAndRevertCannotBeLaunderedThroughLaterLegitimateUndo()
    {
        var seed = await SeedAsync(); var a = await PricingUndoWrite(seed, 150);
        await PricingUndoWrite(seed, 200); await PricingUndoWrite(seed, 150);
        await PricingUndoRejected(seed, a, "PricingChanged");
        var later = await PricingUndoWrite(seed, 250); await PricingApply(seed, later);
        await PricingUndoRejected(seed, a, "PricingChanged");
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_OneCellConflictRejectsWholeOperationWithoutAnyHistoryOrPriceWrites()
    {
        var seed = await SeedAsync(); var a = await PricingUndoWrite(seed, 150);
        await using (var edit = Open()) await PriceWriter(edit).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            new() { BasePrice = 200, Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival }] });
        await PricingUndoRejected(seed, a, "PricingChanged");
        await using var verify = Open();
        Assert.Equal(200, (await verify.RoomDailyPrices.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).BasePrice);
        Assert.Equal(150, (await verify.RoomDailyPrices.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival.AddDays(1))).BasePrice);
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("PricingUndo")));
        Assert.Equal(2, await verify.RoomDailyPriceHistory.CountAsync(row => row.PropertyId == seed.PropertyId));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_StaleReviewAfterValidCompensationRequiresRenewedReview()
    {
        var seed = await SeedAsync(); var a = await PricingUndoWrite(seed, 150); var old = await PricingPreview(seed, a);
        var b = await PricingUndoWrite(seed, 200); await PricingApply(seed, b);
        var current = await PricingPreview(seed, a); Assert.True(current.CanUndo); Assert.NotEqual(old.ReviewHash, current.ReviewHash);
        await using var db = Open();
        var error = await Assert.ThrowsAsync<PricingUndoConflictException>(() => PriceWriter(db).ApplyPricingUndoAsync(seed.AdminId,
            UserRole.SuperAdmin, seed.PropertyId, a, new() { ReviewHash = old.ReviewHash! }));
        Assert.Equal("PricingUndoReviewChanged", error.Code);
        await PricingApply(seed, a);
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_OwnershipCurrentPermissionAndPropertyScopeAreRequiredForBothEndpoints()
    {
        var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150); var other = await SeedAsync();
        await using var db = Open();
        var admin = new User { FirstName = "Other", LastName = "Admin", Role = UserRole.SuperAdmin };
        var denied = new User { FirstName = "Denied", LastName = "User", Role = UserRole.Client };
        db.Users.AddRange(admin, denied); await db.SaveChangesAsync();
        foreach (var apply in new[] { false, true })
        {
            Task Call(int user, UserRole role, int property) => apply
                ? PriceWriter(db).ApplyPricingUndoAsync(user, role, property, operation, new() { ReviewHash = new string('A', 64) })
                : PriceWriter(db).PreviewPricingUndoAsync(user, role, property, operation);
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Call(admin.Id, UserRole.SuperAdmin, seed.PropertyId));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Call(denied.Id, UserRole.Client, seed.PropertyId));
            await Assert.ThrowsAsync<KeyNotFoundException>(() => Call(seed.AdminId, UserRole.SuperAdmin, other.PropertyId));
        }
        // Even the original actor loses access when current authorization is revoked.
        var original = await db.Users.SingleAsync(user => user.Id == seed.AdminId); original.IsActive = false; await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => PriceWriter(db).PreviewPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_NewReservationDoesNotInvalidateReviewOrAlterSavedAmountsOrInventory()
    {
        var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150);
        var preview = await PricingPreview(seed, operation); int reservationId;
        await using (var create = Open()) reservationId = (await Reservations(create).CreateAsync(Request(seed, 1),
            (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
        byte[] reservationVersion; string inventoryBefore;
        await using (var read = Open())
        {
            var reservation = await read.Reservations.SingleAsync(row => row.Id == reservationId);
            Assert.Equal(300, reservation.FinalAmount); reservationVersion = reservation.RowVersion;
            inventoryBefore = JsonSerializer.Serialize(await read.Availabilities.AsNoTracking().Where(row => row.RoomTypeId == seed.RoomTypeId)
                .OrderBy(row => row.Date).Select(row => new { row.Id, row.AvailableCount, row.Status, row.IsClosed, row.RowVersion }).ToArrayAsync());
        }
        Assert.Equal(preview.ReviewHash, (await PricingPreview(seed, operation)).ReviewHash);
        await using (var apply = Open()) await PriceWriter(apply).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! });
        await using var verify = Open();
        var saved = await verify.Reservations.SingleAsync(row => row.Id == reservationId);
        Assert.Equal(300, saved.TotalPrice); Assert.Equal(300, saved.FinalAmount); Assert.Equal(reservationVersion, saved.RowVersion);
        Assert.Equal(inventoryBefore, JsonSerializer.Serialize(await verify.Availabilities.AsNoTracking().Where(row => row.RoomTypeId == seed.RoomTypeId)
            .OrderBy(row => row.Date).Select(row => new { row.Id, row.AvailableCount, row.Status, row.IsClosed, row.RowVersion }).ToArrayAsync()));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_UnrelatedGuestCategoryEditsDoNotBlockRestoration()
    {
        var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150);
        await using (var write = Open()) await PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            new() { BasePrice = 250, GuestType = PricingGuestType.Foreign, Items = PriceUpdate(seed, 0).Items });
        await PricingApply(seed, operation);
        await using var verify = Open();
        Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(),
            row => Assert.Equal(row.GuestType == PricingGuestType.Iranian ? 100 : 250, row.BasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_PersistenceFailureRollsBackPricesHistoryAndCompensatingAudit()
    {
        foreach (var failCommit in new[] { false, true })
        {
            var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150); var preview = await PricingPreview(seed, operation);
            if (failCommit)
            {
                var gate = new CommitGate(fail: true); await using var db = Open(gate);
                var pending = PriceWriter(db).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
                    operation, new() { ReviewHash = preview.ReviewHash! });
                try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(pending.IsCompleted); }
                finally { gate.Release.TrySetResult(); }
                await Assert.ThrowsAsync<IOException>(() => pending);
            }
            else
            {
                await using var db = Open(new FailPricingUndoInsert());
                await Assert.ThrowsAsync<IOException>(() => PriceWriter(db).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin,
                    seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! }));
                Assert.DoesNotContain(db.ChangeTracker.Entries<AuditLog>(), entry => entry.State == EntityState.Added);
                Assert.DoesNotContain(db.ChangeTracker.Entries<RoomDailyPriceHistory>(), entry => entry.State == EntityState.Added);
                await db.SaveChangesAsync(); // Catching an error must not allow an orphaned audit to escape later.
            }
            await using var verify = Open();
            Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(150, row.BasePrice));
            Assert.Single(await verify.RoomDailyPriceHistory.Where(row => row.PropertyId == seed.PropertyId).ToArrayAsync());
            Assert.Single(await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged).ToArrayAsync());
            Assert.True((await PricingPreview(seed, operation)).CanUndo);
        }
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_ConcurrentDuplicateRequestsSerializeAndCommitOnlyOneRestoration()
    {
        var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150); var preview = await PricingPreview(seed, operation);
        var gate = new CommitGate(); var signal = new CommandSignal(); await using var first = Open(gate); await using var second = Open(signal);
        var left = PriceWriter(first).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation,
            new() { ReviewHash = preview.ReviewHash! });
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var right = PriceWriter(second).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation,
            new() { ReviewHash = preview.ReviewHash! });
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        await left; var error = await Assert.ThrowsAsync<PricingUndoConflictException>(() => right);
        Assert.Contains(error.Preview.Conflicts, conflict => conflict.Code == "AlreadyUndone");
        await using var verify = Open();
        Assert.Single(await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("PricingUndo")).ToArrayAsync());
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_ConcurrentBulkAndUndoRespectBothLockOrders()
    {
        foreach (var undoFirst in new[] { false, true })
        {
            var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150); var preview = await PricingPreview(seed, operation);
            var gate = new CommitGate(); var signal = new CommandSignal(); await using var first = Open(gate); await using var second = Open(signal);
            Task left = undoFirst
                ? PriceWriter(first).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! })
                : PriceWriter(first).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 200));
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            Task right = undoFirst
                ? PriceWriter(second).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 200))
                : PriceWriter(second).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! });
            try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
            finally { gate.Release.TrySetResult(); }
            await left;
            if (undoFirst) await right;
            else await Assert.ThrowsAsync<PricingUndoConflictException>(() => right);
            await using var verify = Open();
            Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(200, row.BasePrice));
        }
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_OwnerCanRestoreOwnOperationWithExistingPropertyPermission()
    {
        var seed = await SeedAsync(); await using var db = Open();
        var owner = (await db.Properties.AsNoTracking().SingleAsync(property => property.Id == seed.PropertyId)).OwnerId;
        var operation = (await PriceWriter(db).BulkUpdateAsync(owner, UserRole.Owner, seed.PropertyId, PriceUpdate(seed, 150)))[0].PricingOperationId!.Value;
        var preview = await PriceWriter(db).PreviewPricingUndoAsync(owner, UserRole.Owner, seed.PropertyId, operation);
        Assert.True(preview.CanUndo);
        await PriceWriter(db).ApplyPricingUndoAsync(owner, UserRole.Owner, seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! });
        await using var verify = Open();
        Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(100, row.BasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_IncompleteOperationScopeCannotAuthorizePartialRestoration()
    {
        var seed = await SeedAsync(); var operation = Guid.NewGuid(); await using var db = Open();
        var row = await db.RoomDailyPrices.AsNoTracking().SingleAsync(price => price.RoomTypeId == seed.RoomTypeId && price.Date == Arrival);
        db.AuditLogs.Add(new() { UserId = seed.AdminId, PropertyId = seed.PropertyId,
            Action = AuditAction.PriceChanged, EntityType = "RoomDailyPrice", EntityId = seed.RoomTypeId,
            NewValuesJson = JsonSerializer.Serialize(new { PricingOperation = new
            {
                Version = 1, OperationId = operation, ActorUserId = seed.AdminId, PropertyId = seed.PropertyId,
                Kind = "BulkUpdate", OperationCellCount = 2, OperationRoomTypeCount = 2, RevisionKind = "AppendOnlyAudit",
                Cells = new[] { new { RoomTypeId = seed.RoomTypeId, Date = Arrival, GuestType = PricingGuestType.Iranian,
                    PreviousRecordExists = true, Before = new { row.Id, BasePrice = 80m }, After = new { row.Id, row.BasePrice },
                    PreviousRoomAuditId = (int?)null, RevisionOperationId = operation } }
            } }) });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => PriceWriter(db).PreviewPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, operation));
        await Assert.ThrowsAsync<InvalidOperationException>(() => PriceWriter(db).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, operation, new() { ReviewHash = new string('A', 64) }));
        Assert.All(await db.RoomDailyPrices.AsNoTracking().Where(price => price.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), price => Assert.Equal(100, price.BasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_UnknownLaterPricingRevisionFailsClosed()
    {
        var seed = await SeedAsync(); var operation = await PricingUndoWrite(seed, 150);
        await using (var setup = Open())
        {
            setup.AuditLogs.Add(new() { UserId = seed.AdminId, PropertyId = seed.PropertyId,
                Action = AuditAction.PriceChanged, EntityType = "RoomDailyPrice", EntityId = seed.RoomTypeId,
                NewValuesJson = "{\"ChangedCellCount\":1}" });
            await setup.SaveChangesAsync();
        }
        await PricingUndoRejected(seed, operation, "PricingChanged");
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_CopyThenBulkCanBeUnwoundSequentiallyToAbsentRecords()
    {
        var seed = await SeedAsync(); Guid copy;
        await using (var write = Open()) copy = (await PriceWriter(write).CopyAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceCopy(seed)))[0].PricingOperationId!.Value;
        Guid bulk;
        await using (var write = Open()) bulk = (await PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            new() { BasePrice = 250, GuestType = PricingGuestType.Foreign, Items = PriceUpdate(seed, 0).Items }))[0].PricingOperationId!.Value;
        await PricingApply(seed, bulk); await PricingApply(seed, copy);
        await using var verify = Open();
        Assert.False(await verify.RoomDailyPrices.AnyAsync(row => row.RoomTypeId == seed.RoomTypeId && row.GuestType == PricingGuestType.Foreign));
        Assert.All(await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(100, row.BasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingUndo_FailedDeletionRestoresNewRecordIdentityAndRemainsEligible()
    {
        var seed = await SeedAsync(); Guid operation;
        await using (var write = Open()) operation = (await PriceWriter(write).CopyAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, PriceCopy(seed)))[0].PricingOperationId!.Value;
        int[] identities;
        await using (var read = Open()) identities = await read.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId &&
            row.GuestType == PricingGuestType.Foreign).OrderBy(row => row.Date).Select(row => row.Id).ToArrayAsync();
        var preview = await PricingPreview(seed, operation);
        await using (var failing = Open(new FailPricingUndoInsert()))
        {
            await Assert.ThrowsAsync<IOException>(() => PriceWriter(failing).ApplyPricingUndoAsync(seed.AdminId, UserRole.SuperAdmin,
                seed.PropertyId, operation, new() { ReviewHash = preview.ReviewHash! }));
            await failing.SaveChangesAsync();
        }
        await using var verify = Open();
        Assert.Equal(identities, await verify.RoomDailyPrices.Where(row => row.RoomTypeId == seed.RoomTypeId &&
            row.GuestType == PricingGuestType.Foreign).OrderBy(row => row.Date).Select(row => row.Id).ToArrayAsync());
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.NewValuesJson!.Contains("PricingUndo")));
        Assert.Equal(preview.ReviewHash, (await PricingPreview(seed, operation)).ReviewHash);
        await PricingApply(seed, operation);
    }

    private sealed class FailPricingUndoInsert : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.Context!.ChangeTracker.Entries<AuditLog>().Any(entry => entry.State == EntityState.Added &&
                    entry.Entity.NewValuesJson?.Contains("PricingUndo") == true))
                throw new IOException("Injected pricing Undo audit persistence failure.");
            return ValueTask.FromResult(result);
        }
    }
}
