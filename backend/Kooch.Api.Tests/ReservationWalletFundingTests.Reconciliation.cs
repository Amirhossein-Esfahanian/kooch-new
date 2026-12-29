using System.Data;
using System.Data.Common;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class ReservationWalletFundingTests
{
    [Theory]
    [InlineData(0)]
    [InlineData(150)]
    [InlineData(300)]
    public async Task ReconciliationAcceptsRealGatewayMixedAndWalletOnlyHistoryWithoutRepricing(decimal wallet)
    {
        using var db = new Database();
        if (wallet > 0) await db.Credit(300);
        await db.Checkout(wallet);
        if (wallet < 300) await db.Callback();
        // Historical recognition must not be re-priced from today's mutable reservation.
        await ReconciliationCorrupt(db, "UPDATE Reservations SET FinalAmount = 9999");
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.Equal(wallet == 0 ? 0 : 300 - wallet, result.RawAccountBalance);
        if (wallet == 0)
        {
            Assert.Null(result.WalletAccountId);
            Assert.Equal(0, result.RawAccountBalance);
            Assert.True(result.Coverage.FoundationComplete);
        }
        else
        {
            Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
            Assert.Contains("ConsumedHoldLedgerEntriesHaveNoOperationLink", result.Coverage.Limitations);
        }
    }

    [Fact]
    public async Task ReconciliationAggregatesSharedHoldSourcesAcrossReservationsAndExpiredLots()
    {
        using var db = new Database();
        await db.Credit(60, true, DateTime.UtcNow.AddHours(1));
        await db.Credit(240);
        await db.Checkout(150);
        await db.Callback();
        await ReconciliationCorrupt(db, "UPDATE WalletLots SET ExpiresAtUtc = '2000-01-01'");
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.Equal(150, result.RawAccountBalance);
        Assert.All(result.Lots, l => Assert.True(l.Expired));
    }

    [Theory]
    [InlineData("UPDATE PaymentItems SET AllocatedAmount = AllocatedAmount + 1", "ExternalFundingMismatch")]
    [InlineData("UPDATE ReservationWalletFundingAllocations SET Amount = Amount + 1", "ReservationWalletFundingMismatch")]
    [InlineData("UPDATE ReservationWalletFundingAllocations SET WalletLotId = 999", "WalletFundingProvenanceMismatch")]
    [InlineData("UPDATE ReservationWalletFundingAllocations SET WalletAccountId = 999", "WalletFundingProvenanceMismatch")]
    [InlineData("UPDATE WalletHoldAllocations SET Amount = Amount + 1", "ConsumedAllocationProvenanceMismatch")]
    [InlineData("UPDATE BookingFundingAttempts SET Currency = 'USD'", "BookingFundingOwnershipMismatch")]
    [InlineData("UPDATE BookingSessions SET ClientId = 2", "BookingFundingOwnershipMismatch")]
    [InlineData("UPDATE Reservations SET ClientId = 2", "FundingOwnershipMismatch")]
    [InlineData("UPDATE ReservationFinancialSnapshots SET BookingFundingAttemptId = NULL", "MissingWalletFundingPlan")]
    [InlineData("UPDATE ReservationFinancialSnapshots SET GrossAmount = GrossAmount + 1", "ExternalFundingMismatch")]
    public async Task ReconciliationDetectsExactFundingAndOwnershipConflicts(string sql, string code)
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(150);
        await db.Callback();
        await ReconciliationCorrupt(db, sql);
        var findings = (await ReconcileReadOnly(db)).Findings;
        Assert.Contains(findings, f => f.Code == code);
        var finding = findings.First(f => f.Code == code);
        Assert.Equal(WalletFindingCertainty.Confirmed, finding.Certainty);
        Assert.NotEmpty(finding.Records);
    }

    [Fact]
    public async Task ReconciliationDoesNotInventConsumedDebitOperationLinkage()
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(300);
        await ReconciliationCorrupt(db, "DELETE FROM WalletEntries WHERE Direction = 1");
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.False(result.Coverage.FoundationComplete);
        Assert.Contains("ConsumedHoldLedgerEntriesHaveNoOperationLink", result.Coverage.Limitations);
    }

    [Fact]
    public async Task ReconciliationPreservesFailedCheckoutHistoryAndSuccessfulWalletOnlyRetry()
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(100);
        await db.Callback(false);
        await db.Checkout(300, "wallet-only-retry");
        Assert.Empty((await ReconcileReadOnly(db)).Findings);
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(150, false)]
    [InlineData(300, true)]
    public async Task ReconciliationAcceptsV2RestorationAndPendingOrExecutedCashRefund(decimal wallet, bool promotional)
    {
        using var db = new Database();
        await db.Credit(300, promotional);
        await db.Checkout(wallet);
        if (wallet < 300) await db.Callback();
        var cancellation = CancellationService(db);
        await cancellation.CancelAsync(10, FundingRequest(await cancellation.GetCancellationFinancialStateAsync(10)), (1, UserRole.SuperAdmin));
        await ReconciliationCorrupt(db, "UPDATE WalletLots SET ExpiresAtUtc = '2000-01-01'");
        Assert.Empty((await ReconcileReadOnly(db)).Findings);
        db.ReconciliationCommands.Armed = false;
        if (wallet < 300)
        {
            await new ReservationRefundService(db.Context, new SettlementService(db.Context, TimeProvider.System), TimeProvider.System)
                .RecordAsync(10, new() { ReferenceNumber = "cash-return", Reason = "refund", IdempotencyKey = "refund",
                    RefundedAt = DateTimeOffset.UtcNow.AddSeconds(-1) }, 1);
            Assert.Empty((await ReconcileReadOnly(db)).Findings);
        }
    }

    [Theory]
    [InlineData("UPDATE CancellationSourceDispositions SET WalletRestoreAmount = WalletRestoreAmount + 100", "RefundExceedsOriginalFunding")]
    [InlineData("UPDATE WalletEntries SET WalletLotId = 999 WHERE Id IN (SELECT RestoreWalletEntryId FROM CancellationSourceDispositions)", "WalletRestorationMismatch")]
    [InlineData("UPDATE WalletEntries SET WalletAccountId = 999 WHERE Id IN (SELECT RestoreWalletEntryId FROM CancellationSourceDispositions)", "WalletRestorationMismatch")]
    [InlineData("UPDATE WalletEntries SET Amount = 1 WHERE Id IN (SELECT RestoreWalletEntryId FROM CancellationSourceDispositions)", "WalletRestorationMismatch")]
    [InlineData("UPDATE CancellationSourceDispositions SET ReservationWalletFundingAllocationId = 999 WHERE WalletRestoreAmount > 0", "RefundSourceMismatch")]
    [InlineData("UPDATE CancellationFinancialResolutions SET Currency = 'USD'", "V2ResolutionProvenanceMismatch")]
    public async Task ReconciliationDetectsV2RefundAndRestorationConflicts(string sql, string code)
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(150);
        await db.Callback();
        var cancellation = CancellationService(db);
        await cancellation.CancelAsync(10, FundingRequest(await cancellation.GetCancellationFinancialStateAsync(10)), (1, UserRole.SuperAdmin));
        await ReconciliationCorrupt(db, sql);
        Assert.Contains((await ReconcileReadOnly(db)).Findings, f => f.Code == code);
    }

    [Fact]
    public async Task ReconciliationRejectsCashExecutionInExcessOfTheV2Entitlement()
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(150);
        await db.Callback();
        var cancellation = CancellationService(db);
        await cancellation.CancelAsync(10, FundingRequest(await cancellation.GetCancellationFinancialStateAsync(10)), (1, UserRole.SuperAdmin));
        await new ReservationRefundService(db.Context, new SettlementService(db.Context, TimeProvider.System), TimeProvider.System)
            .RecordAsync(10, new() { ReferenceNumber = "cash-return", Reason = "refund", IdempotencyKey = "refund",
                RefundedAt = DateTimeOffset.UtcNow.AddSeconds(-1) }, 1);
        await ReconciliationCorrupt(db, "UPDATE CancellationCashRefundExecutions SET Amount = Amount + 1");
        Assert.Contains((await ReconcileReadOnly(db)).Findings, f => f.Code == "V2CashExecutionMismatch");
    }

    [Fact]
    public async Task ReconciliationRejectsReusingGrantCreditForRestoration()
    {
        using var db = new Database();
        await ReconciliationGrant(db, false, true);
        await db.Credit(280);
        await db.Checkout(300);
        var cancellation = CancellationService(db);
        await cancellation.CancelAsync(10, FundingRequest(await cancellation.GetCancellationFinancialStateAsync(10)), (1, UserRole.SuperAdmin));
        await ReconciliationCorrupt(db, "UPDATE CancellationSourceDispositions SET RestoreWalletEntryId = (SELECT WalletEntryId FROM WelcomeGiftGrants) WHERE ReservationWalletFundingAllocationId IN (SELECT Id FROM ReservationWalletFundingAllocations WHERE WalletLotId IN (SELECT WalletLotId FROM WelcomeGiftGrants))");
        Assert.Contains((await ReconcileReadOnly(db)).Findings, f => f.Code == "DuplicateLinkedWalletCredit");
    }

    [Fact]
    public async Task ReconciliationPreservesLegacyV1RefundsWithoutInventingV2Sources()
    {
        using var db = new Database();
        await db.Checkout(0);
        await db.Callback();
        await new ReservationRefundService(db.Context, new SettlementService(db.Context, TimeProvider.System), TimeProvider.System)
            .RecordAsync(10, new() { ReferenceNumber = "legacy", Reason = "refund", IdempotencyKey = "legacy",
                RefundedAt = DateTimeOffset.UtcNow.AddSeconds(-1) }, 1);
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.Contains("LegacyV1RefundsHaveNoV2SourceBreakdown", result.Coverage.Limitations);
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
    }

    [Theory]
    [InlineData(false, null)]
    [InlineData(true, null)]
    [InlineData(false, "UPDATE WalletEntries SET Amount = 1")]
    [InlineData(false, "UPDATE WalletLots SET SourceReference = 'other'")]
    [InlineData(false, "UPDATE WelcomeGiftGrants SET WalletEntryId = 999")]
    [InlineData(true, "UPDATE WalletEntries SET Direction = 1")]
    [InlineData(true, "UPDATE WalletLots SET ExpiresAtUtc = '2000-01-01'")]
    [InlineData(true, "UPDATE ReservationCashbackEntitlements SET Currency = 'USD'")]
    [InlineData(true, "UPDATE ReservationCashbackEntitlements SET UserId = 2")]
    public async Task ReconciliationChecksGrantedCreditsUsingHistoricalLinksNotCurrentPolicies(bool cashback, string? sql)
    {
        using var db = new Database();
        await ReconciliationGrant(db, cashback, true);
        if (sql is not null) await ReconciliationCorrupt(db, sql);
        var result = await ReconcileReadOnly(db);
        if (sql is null) Assert.Empty(result.Findings);
        else Assert.Contains(result.Findings, f => f.Code == (cashback && (sql.Contains("Currency") || sql.Contains("UserId"))
            ? "CashbackOwnershipMismatch" : cashback ? "CashbackCreditMismatch" : "WelcomeGiftCreditMismatch"));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReconciliationPreservesPendingAndVoidedCashbackWithoutIssuingCredits(bool voided)
    {
        using var db = new Database();
        await ReconciliationGrant(db, true, false);
        if (voided) await ReconciliationCorrupt(db, "UPDATE ReservationCashbackEntitlements SET Status = 2");
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.Null(result.WalletAccountId);
    }

    [Fact]
    public async Task ReconciliationIgnoresAnotherOwnersCurrencyAndDoesNotTreatExpiredGrantsAsAnomalies()
    {
        using var db = new Database();
        await ReconciliationCorrupt(db, "UPDATE Reservations SET ClientId = 2, Currency = 'USD' WHERE Id = 10");
        var now = DateTime.UtcNow;
        var service = new ReservationCashbackEntitlementService(db.Context);
        var entitlement = await service.CreatePendingAsync(new(10, 2, 1, "USD", 100, 0, 100, 10,
            CashbackPolicySource.Global, CashbackCalculationMode.Percentage, 10, null, null, 50, 30, now.AddMinutes(-1)));
        await service.GrantAsync(entitlement!.Id, now);
        await ReconciliationGrant(db, false, true);
        await ReconciliationCorrupt(db, "UPDATE WelcomeGiftGrants SET GrantedAtUtc = '2000-01-01', ExpiresAtUtc = '2000-01-31'; UPDATE WalletLots SET ExpiresAtUtc = '2000-01-31' WHERE SourceReference LIKE 'welcome-gift:%'");
        var result = await ReconcileReadOnly(db);
        Assert.Empty(result.Findings);
        Assert.Equal(20, result.RawAccountBalance);
        Assert.Single(result.Lots);
        Assert.True(result.Lots[0].Expired);
    }

    [Fact]
    public async Task ReconciliationDetectsGrantedCreditWhenTheExpectedAccountIsMissing()
    {
        using var db = new Database();
        await ReconciliationGrant(db, false, true);
        await ReconciliationCorrupt(db, "DELETE FROM WalletAccounts");
        var result = await ReconcileReadOnly(db);
        Assert.Null(result.WalletAccountId);
        Assert.Contains(result.Findings, f => f.Code == "WelcomeGiftCreditMismatch");
    }

    [Fact]
    public async Task ReconciliationDoesNotDiagnoseMissingFundingRelationshipsFromTruncatedReads()
    {
        using var db = new Database();
        await db.Credit(300);
        await db.Checkout(300);
        var result = await ReconcileReadOnly(db, new(MaxRowsPerSet: 1));
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
        Assert.Contains("Funding.Snapshots", result.Coverage.TruncatedSets);
        Assert.DoesNotContain(result.Findings, f => f.Code == "ConsumedAllocationProvenanceMismatch" || f.Code == "FundingPlanItemMismatch");
    }

    private static async Task ReconciliationGrant(Database db, bool cashback, bool grant)
    {
        if (cashback)
        {
            var service = new ReservationCashbackEntitlementService(db.Context);
            var now = DateTime.UtcNow;
            var entitlement = await service.CreatePendingAsync(new(10, 1, 1, "IRR", 100, 0, 100, 10,
                CashbackPolicySource.Global, CashbackCalculationMode.Percentage, 10, null, null, 50, 30, now.AddMinutes(-1)));
            if (grant) await service.GrantAsync(entitlement!.Id, now);
        }
        else
        {
            var user = await db.Context.Users.SingleAsync(u => u.Id == 1);
            user.PendingRegistrationNationalCode = "1234567891";
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            db.Context.WelcomeGiftCampaigns.Add(new WelcomeGiftCampaign { Title = "Gift", Amount = 20, ValidityDays = 30,
                StartDate = today.AddDays(-1), EndDate = today.AddDays(1), MaxRecipients = 10, IsActive = true });
            await db.Context.SaveChangesAsync();
            await using var tx = await db.Context.Database.BeginTransactionAsync();
            await new WelcomeGiftGrantService(db.Context, TimeProvider.System).TryGrantForVerifiedRegistrationAsync(user);
            await tx.CommitAsync();
            // Campaign changes do not rewrite the grant snapshot.
            await ReconciliationCorrupt(db, "UPDATE WelcomeGiftCampaigns SET Amount = 999, ValidityDays = 60");
        }
    }

    private static async Task ReconciliationCorrupt(Database db, string sql)
    {
        db.ReconciliationCommands.Armed = false;
        await db.Context.Database.ExecuteSqlRawAsync("PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON;");
        await db.Context.Database.ExecuteSqlRawAsync(sql);
        db.Context.ChangeTracker.Clear();
    }

    private static async Task<WalletReconciliationResponse> ReconcileReadOnly(Database db, WalletReconciliationOptions? options = null)
    {
        var tracked = db.Context.ChangeTracker.Entries().Select(e => (e.Entity, e.State)).ToArray();
        var guard = db.ReconciliationCommands;
        guard.Reads = 0;
        guard.Armed = true;
        void NoSave(object? sender, SavingChangesEventArgs e) => throw new InvalidOperationException("Reconciliation attempted SaveChanges");
        db.Context.SavingChanges += NoSave;
        try
        {
            var result = await db.Wallet.ReconcileAsync(1, "IRR", options);
            Assert.Equal(tracked, db.Context.ChangeTracker.Entries().Select(e => (e.Entity, e.State)).ToArray());
            Assert.Equal(result.WalletAccountId.HasValue ? 28 : 21, guard.Reads); // No per-reservation/credit queries.
            return result;
        }
        finally { db.Context.SavingChanges -= NoSave; }
    }

    private sealed class ReconciliationCommandGuard : DbCommandInterceptor
    {
        public bool Armed { get; set; }
        public int Reads { get; set; }
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (Armed)
            {
                Assert.StartsWith("SELECT", command.CommandText.TrimStart());
                Assert.NotNull(command.Transaction);
                Assert.Equal(IsolationLevel.Serializable, command.Transaction!.IsolationLevel);
                Reads++;
            }
            return ValueTask.FromResult(result);
        }
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default) =>
            Armed ? throw new InvalidOperationException("Reconciliation attempted SQL write") : ValueTask.FromResult(result);
    }
}
