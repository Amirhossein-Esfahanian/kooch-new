using System.Data;
using System.Data.Common;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Services.Wallet;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class WalletReconciliationTests
{
    private static readonly DateTime Now = new(2036, 1, 1, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task ValidHistoryIncludesExpiredCreditsButReservesOnlyLiveHoldsAndPendingOrApprovedWithdrawals()
    {
        using var db = new Database();
        var lot = await db.Credit(100);
        await db.Credit(20, expiry: Now.AddDays(-1), historical: true);
        var released = await db.Service.CreateHoldAsync(1, "IRR", 10, Now.AddMinutes(5));
        await db.Service.ReleaseHoldAsync(1, "IRR", released);
        await db.Service.CreateHoldAsync(1, "IRR", 5, Now.AddMinutes(5));
        var elapsed = await db.Service.CreateHoldAsync(1, "IRR", 7, Now.AddMinutes(1));
        await db.Service.CreateWithdrawalAsync(1, "IRR", 20, "pending");
        var approved = await db.Service.CreateWithdrawalAsync(1, "IRR", 10, "approved");
        await db.Service.ApproveWithdrawalAsync(approved.Id, 2);
        var rejected = await db.Service.CreateWithdrawalAsync(1, "IRR", 5, "rejected");
        await db.Service.RejectWithdrawalAsync(rejected.Id, 2);
        // A historical restore is another legitimate Credit in the same original lot.
        await db.Corrupt($"INSERT INTO WalletEntries (WalletAccountId, WalletLotId, Direction, Amount, CreatedAtUtc, IsDeleted) VALUES (1, {lot}, 0, 8, '2035-01-01', 0)");
        db.Clock.UtcNow = Now.AddMinutes(2);
        var result = await db.Read();
        Assert.Equal(WalletReconciliationOutcome.NoFindingsInCoveredScope, result.Outcome);
        Assert.True(result.Coverage.FoundationComplete);
        Assert.Empty(result.Findings);
        Assert.Equal(128, result.RawAccountBalance);
        var active = Assert.Single(result.Lots, l => l.LotId == lot);
        Assert.Equal(108, active.RawBalance);
        Assert.Equal(5, active.ActiveHoldAmount);
        Assert.Equal(30, active.ReservedWithdrawalAmount);
        Assert.Single(result.Lots, l => l.Expired);
        Assert.Equal(WalletHoldStatus.Active, (await db.Context.WalletHolds.AsNoTracking().SingleAsync(h => h.Id == elapsed)).Status);
    }

    [Fact]
    public async Task ConsumedPromotionalHoldAndExpiredLotRemainLegitimateHistoricalFacts()
    {
        using var db = new Database();
        await db.Service.CreateCreditAsync(new(1, "IRR", 50, WalletSourceType.PromotionalCredit, Now.AddMinutes(1)));
        var hold = await db.Service.CreateHoldAsync(1, "IRR", 20, Now.AddMinutes(5));
        db.Clock.UtcNow = Now.AddMinutes(2);
        await db.Service.ConsumeHoldAsync(1, "IRR", hold);
        db.Clock.UtcNow = Now.AddMinutes(10);
        var result = await db.Read();
        Assert.Empty(result.Findings);
        Assert.True(result.Coverage.FoundationComplete);
        Assert.Equal(30, result.RawAccountBalance);
        var lot = Assert.Single(result.Lots);
        Assert.True(lot.Expired);
        Assert.Equal(0, lot.ActiveHoldAmount);
        Assert.Equal(0, lot.ReservedWithdrawalAmount);
    }

    [Theory]
    [InlineData(false, -5)]
    [InlineData(true, 5)]
    public async Task NegativeRawLotIsNotClampedOrHiddenByAnotherLot(bool secondLot, int expectedAccount)
    {
        using var db = new Database();
        var lot = await db.Credit(10);
        await db.Corrupt($"INSERT INTO WalletEntries (WalletAccountId, WalletLotId, Direction, Amount, CreatedAtUtc, IsDeleted) VALUES (1, {lot}, 1, 15, '2035-01-01', 0)");
        if (secondLot) await db.Credit(10);
        var result = await db.Read();
        Assert.Equal(expectedAccount, result.RawAccountBalance);
        Assert.Equal(-5, result.Lots.Single(l => l.LotId == lot).RawBalance);
        Assert.Contains(result.Findings, f => f.Code == "NegativeRawLotBalance" && f.Actual == "-5");
        Assert.Equal(!secondLot, result.Findings.Any(f => f.Code == "NegativeRawAccountBalance"));
        Assert.Equal(WalletReconciliationOutcome.Findings, result.Outcome);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("1.001")]
    public async Task InvalidLedgerAmountsHaveExactRecordReferences(string amount)
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Corrupt($"UPDATE WalletEntries SET Amount = {amount}");
        var result = await db.Read();
        var finding = Assert.Single(result.Findings, f => f.Code == "InvalidLedgerAmount");
        Assert.Equal(WalletFindingSeverity.Error, finding.Severity);
        Assert.Equal(WalletFindingCertainty.Confirmed, finding.Certainty);
        Assert.Equal(amount, finding.Actual);
        Assert.Contains(finding.Records, r => r.Type == "WalletEntry" && r.Id == 1);
    }

    [Fact]
    public async Task UnknownDirectionMakesRawTotalsAndCoverageUnknownRatherThanHealthy()
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Corrupt("UPDATE WalletEntries SET Direction = 99");
        var result = await db.Read();
        Assert.Contains(result.Findings, f => f.Code == "InvalidLedgerDirection");
        Assert.Null(result.RawAccountBalance);
        Assert.Null(Assert.Single(result.Lots).RawBalance);
        Assert.False(result.Coverage.FoundationComplete);
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
    }

    [Theory]
    [InlineData("UPDATE WalletEntries SET WalletAccountId = 2")]
    [InlineData("UPDATE WalletEntries SET WalletLotId = 2 WHERE WalletAccountId = 1")]
    [InlineData("UPDATE WalletEntries SET WalletLotId = 999 WHERE WalletAccountId = 1")]
    public async Task CrossOwnerCrossCurrencyAndOrphanEntriesAreNotFilteredAway(string corruption)
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Service.CreateCreditAsync(new(2, "USD", 20, WalletSourceType.CashReceived));
        await db.Corrupt(corruption);
        var result = await db.Read();
        Assert.Contains(result.Findings, f => f.Code == "LedgerOwnershipMismatch");
        Assert.NotEqual(WalletReconciliationOutcome.NoFindingsInCoveredScope, result.Outcome);
    }

    [Fact]
    public async Task OtherUsersAndCurrenciesAreExcludedUnlessTheyReferenceTheSelectedWallet()
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Service.CreateCreditAsync(new(2, "IRR", 20, WalletSourceType.CashReceived));
        await db.Service.CreateCreditAsync(new(1, "USD", 30, WalletSourceType.CashReceived));
        await db.Corrupt("UPDATE WalletEntries SET Direction = 99 WHERE WalletAccountId != 1");
        var result = await db.Read(" irr ");
        Assert.Equal("IRR", result.Currency);
        Assert.Equal(10, result.RawAccountBalance);
        Assert.Empty(result.Findings);
        Assert.Single(result.Lots);
    }

    [Fact]
    public async Task NonCanonicalStoredCurrencyAndDeletedFinancialRowsAreReported()
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Corrupt("UPDATE WalletAccounts SET Currency = ' irr '; UPDATE WalletEntries SET IsDeleted = 1");
        var result = await db.Read();
        Assert.Equal(10, result.RawAccountBalance);
        Assert.Contains(result.Findings, f => f.Code == "NonCanonicalCurrency");
        Assert.Contains(result.Findings, f => f.Code == "DeletedFinancialRecord");
    }

    [Theory]
    [InlineData("UPDATE WalletHoldAllocations SET Amount = 41", "HoldAllocationMismatch")]
    [InlineData("UPDATE WalletHoldAllocations SET WalletAccountId = 2", "AllocationOwnershipMismatch")]
    [InlineData("UPDATE WalletHoldAllocations SET WalletLotId = 999", "AllocationOwnershipMismatch")]
    [InlineData("UPDATE WalletHolds SET Amount = 200; UPDATE WalletHoldAllocations SET Amount = 200", "ReservedAmountExceedsRawBalance")]
    public async Task HoldCorruptionIsReportedWithoutConsumingOrExpiringIt(string corruption, string code)
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Service.CreateHoldAsync(1, "IRR", 40, Now.AddMinutes(5));
        await db.Corrupt(corruption);
        var result = await db.Read();
        Assert.Contains(result.Findings, f => f.Code == code);
    }

    [Theory]
    [InlineData("UPDATE WalletWithdrawalAllocations SET Amount = 41", "WithdrawalAllocationMismatch")]
    [InlineData("UPDATE WalletWithdrawalAllocations SET WalletAccountId = 2", "AllocationOwnershipMismatch")]
    [InlineData("UPDATE WalletLots SET SourceType = 1, IsWithdrawable = 0", "WithdrawalFromNonWithdrawableLot")]
    [InlineData("UPDATE WalletWithdrawalRequests SET Amount = 200; UPDATE WalletWithdrawalAllocations SET Amount = 200", "ReservedAmountExceedsRawBalance")]
    public async Task WithdrawalAllocationCorruptionIsReported(string corruption, string code)
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Service.CreateWithdrawalAsync(1, "IRR", 40, "request");
        await db.Corrupt(corruption);
        Assert.Contains((await db.Read()).Findings, f => f.Code == code);
    }

    [Fact]
    public async Task ActiveHoldAndWithdrawalReservationsAreCombinedForEachLot()
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Service.CreateHoldAsync(1, "IRR", 40, Now.AddMinutes(5));
        await db.Service.CreateWithdrawalAsync(1, "IRR", 40, "request");
        await db.Corrupt("UPDATE WalletHolds SET Amount = 70; UPDATE WalletHoldAllocations SET Amount = 70");
        var result = await db.Read();
        var finding = Assert.Single(result.Findings, f => f.Code == "ReservedAmountExceedsRawBalance");
        Assert.Equal("100", finding.Expected);
        Assert.Equal("110", finding.Actual);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("UPDATE WalletEntries SET Amount = 39 WHERE Direction = 1", "WithdrawalDebitMismatch")]
    [InlineData("DELETE FROM WalletEntries WHERE Direction = 1", "WithdrawalDebitCountMismatch")]
    [InlineData("UPDATE WalletEntries SET Direction = 0 WHERE WalletWithdrawalAllocationId IS NOT NULL", "WithdrawalDebitMismatch")]
    [InlineData("UPDATE WalletWithdrawalRequests SET Status = 1", "WithdrawalDebitCountMismatch")]
    public async Task PaidWithdrawalRequiresItsExactOriginalDebitEvenAfterLotExpiry(string? corruption, string? code)
    {
        using var db = new Database();
        await db.Credit(100, expiry: Now.AddDays(1));
        var request = await db.Service.CreateWithdrawalAsync(1, "IRR", 40, "paid");
        await db.Service.ApproveWithdrawalAsync(request.Id, 2);
        db.Clock.UtcNow = Now.AddDays(2);
        await db.Service.PayWithdrawalAsync(request.Id, 2, new()
        {
            PayoutMethod = SettlementPaymentMethod.BankTransfer, ReferenceNumber = "receipt", PaidAtUtc = new(db.Clock.UtcNow)
        });
        if (corruption is not null) await db.Corrupt(corruption);
        var result = await db.Read();
        if (code is null)
        {
            Assert.Empty(result.Findings);
            Assert.Equal(60, result.RawAccountBalance);
            Assert.Equal(0, Assert.Single(result.Lots).ReservedWithdrawalAmount);
        }
        else Assert.Contains(result.Findings, f => f.Code == code);
    }

    [Fact]
    public async Task LimitsAndUnknownCoverageNeverProduceAHealthyResult()
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Credit(20);
        var result = await db.Read(options: new(MaxRowsPerSet: 1));
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
        Assert.False(result.Coverage.FoundationComplete);
        Assert.Contains("Lots", result.Coverage.TruncatedSets);
        Assert.Contains("LedgerEntries", result.Coverage.TruncatedSets);
        await db.Corrupt("UPDATE WalletEntries SET Amount = -1, Direction = 99");
        result = await db.Read(options: new(MaxFindings: 1));
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
        Assert.Single(result.Findings);
        Assert.True(result.ObservedFindingCount > 1);
        Assert.True(result.Coverage.FindingsTruncated);
    }

    [Fact]
    public async Task MissingAccountIsAValidEmptyScopeButMissingUserAndInvalidArgumentsAreRejected()
    {
        using var db = new Database();
        var result = await db.Read();
        Assert.Null(result.WalletAccountId);
        Assert.Equal(0, result.RawAccountBalance);
        Assert.Empty(result.Findings);
        Assert.True(result.Coverage.FoundationComplete);
        db.Guard.Armed = false;
        await Assert.ThrowsAsync<KeyNotFoundException>(() => db.Service.ReconcileAsync(999, "IRR"));
        await Assert.ThrowsAsync<ArgumentException>(() => db.Service.ReconcileAsync(0, "IRR"));
        await Assert.ThrowsAsync<ArgumentException>(() => db.Service.ReconcileAsync(1, "IR"));
        await Assert.ThrowsAsync<ArgumentException>(() => db.Service.ReconcileAsync(1, "IRR", new(5001)));
        await using var transaction = await db.Context.Database.BeginTransactionAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Service.ReconcileAsync(1, "IRR"));
    }

    [Fact]
    public async Task AmbiguousCurrencyScopeIsIncompleteAndNeverSelectsAnArbitraryAccount()
    {
        using var db = new Database();
        await db.Credit(10);
        await db.Service.CreateCreditAsync(new(1, "USD", 20, WalletSourceType.CashReceived));
        await db.Corrupt("UPDATE WalletAccounts SET Currency = ' irr ' WHERE Currency = 'USD'");
        var result = await db.Read();
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
        Assert.Null(result.WalletAccountId);
        Assert.Null(result.RawAccountBalance);
        Assert.Contains(result.Findings, f => f.Code == "AmbiguousWalletAccount");
        Assert.Contains("AmbiguousAccountScope", result.Coverage.TruncatedSets);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    public async Task OneClockReadOneSerializableTransactionNoTrackingAndConstantQueryCountWithoutWrites(int size)
    {
        using var db = new Database();
        for (var i = 0; i < size; i++)
        {
            await db.Credit(100);
            await db.Service.CreateHoldAsync(1, "IRR", 10, Now.AddMinutes(5));
            await db.Service.CreateWithdrawalAsync(1, "IRR", 5, $"request-{i}");
        }
        var before = db.Context.ChangeTracker.Entries().Count();
        var user = await db.Context.Users.SingleAsync(u => u.Id == 1);
        user.FirstName = "Unsaved draft";
        var result = await db.Read();
        Assert.Equal(1, db.Clock.Reads);
        Assert.Equal(Now, result.ReferenceUtc);
        Assert.Equal(before, db.Context.ChangeTracker.Entries().Count());
        Assert.Equal("Unsaved draft", user.FirstName);
        Assert.Equal(EntityState.Modified, db.Context.Entry(user).State);
        Assert.Equal(28, db.Guard.Reads);
        Assert.Single(db.Guard.Transactions.Distinct());
        Assert.All(db.Guard.Isolations, isolation => Assert.Equal(IsolationLevel.Serializable, isolation));
        Assert.Contains("PerHoldDebitAttribution", result.Coverage.ExcludedAreas);
        Assert.Contains("LegacyV1RefundSemantics", result.Coverage.ExcludedAreas);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTime UtcNow { get; set; } = Now;
        public int Reads { get; set; }
        public override DateTimeOffset GetUtcNow() { Reads++; return new(UtcNow); }
    }

    internal sealed class ReadGuard : DbCommandInterceptor
    {
        public bool Armed { get; set; }
        public int Reads { get; private set; }
        public List<DbTransaction?> Transactions { get; } = [];
        public List<IsolationLevel?> Isolations { get; } = [];
        public void Reset() { Reads = 0; Transactions.Clear(); Isolations.Clear(); Armed = true; }
        private void Read(DbCommand command)
        {
            if (!Armed) return;
            Assert.StartsWith("SELECT", command.CommandText.TrimStart());
            Reads++; Transactions.Add(command.Transaction); Isolations.Add(command.Transaction?.IsolationLevel);
        }
        public override InterceptionResult<DbDataReader> ReaderExecuting(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result)
        {
            Read(command);
            return result;
        }
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            Read(command);
            return ValueTask.FromResult(result);
        }
        public override InterceptionResult<object> ScalarExecuting(DbCommand command,
            CommandEventData eventData, InterceptionResult<object> result)
        {
            Read(command);
            return result;
        }
        public override ValueTask<InterceptionResult<object>> ScalarExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<object> result, CancellationToken cancellationToken = default)
        {
            Read(command);
            return ValueTask.FromResult(result);
        }
        public override InterceptionResult<int> NonQueryExecuting(DbCommand command,
            CommandEventData eventData, InterceptionResult<int> result) =>
            Armed ? throw new InvalidOperationException("Reconciliation attempted a write.") : result;
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (Armed) throw new InvalidOperationException("Reconciliation attempted a write.");
            return ValueTask.FromResult(result);
        }
    }

    internal sealed class NoSave(ReadGuard guard) : SaveChangesInterceptor
    {
        public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result) =>
            guard.Armed ? throw new InvalidOperationException("Reconciliation attempted SaveChanges.") : result;
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default) =>
            guard.Armed ? throw new InvalidOperationException("Reconciliation attempted SaveChanges.") : ValueTask.FromResult(result);
    }

    private sealed class Database : IDisposable
    {
        private readonly SqliteConnection connection = new("Data Source=:memory:");
        public ReadGuard Guard { get; } = new();
        public Clock Clock { get; } = new();
        public TestContext Context { get; }
        public WalletService Service => new(Context, Clock);
        public Database()
        {
            connection.Open();
            SqliteTestFunctions.RegisterLen(connection);
            Context = new(new DbContextOptionsBuilder<KoochDbContext>().UseSqlite(connection)
                .AddInterceptors(Guard, new NoSave(Guard)).Options);
            Context.Database.EnsureCreated();
            Context.Users.AddRange(new User { Id = 1 }, new User { Id = 2 });
            Context.SaveChanges();
        }
        public async Task<int> Credit(decimal amount, DateTime? expiry = null, bool historical = false)
        {
            if (!historical) return await Service.CreateCreditAsync(new(1, "IRR", amount, WalletSourceType.CashReceived, expiry));
            var lot = await Service.CreateCreditAsync(new(1, "IRR", amount, WalletSourceType.CashReceived));
            await Corrupt($"UPDATE WalletLots SET ExpiresAtUtc = '{expiry:yyyy-MM-dd HH:mm:ss}' WHERE Id = {lot}");
            return lot;
        }
        public async Task Corrupt(string sql)
        {
            Guard.Armed = false;
            // Deliberately inconsistent isolated fixture, never an application database.
            await Context.Database.ExecuteSqlRawAsync("PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON;");
            await Context.Database.ExecuteSqlRawAsync(sql);
            Context.ChangeTracker.Clear();
        }
        public Task<WalletReconciliationResponse> Read(string currency = "IRR", WalletReconciliationOptions? options = null)
        {
            Clock.Reads = 0; Guard.Reset();
            return Service.ReconcileAsync(1, currency, options);
        }
        public void Dispose() { Context.Dispose(); connection.Dispose(); }
    }

    private sealed class TestContext(DbContextOptions<KoochDbContext> options) : KoochDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder builder)
        {
            base.OnModelCreating(builder);
            foreach (var property in builder.Model.GetEntityTypes().SelectMany(t => t.GetProperties())
                         .Where(p => p.GetColumnType() == "nvarchar(max)")) property.SetColumnType("TEXT");
            builder.Entity<WalletAccount>().Property(a => a.RowVersion).ValueGeneratedNever();
            builder.Entity<ReservationFinancialSnapshot>().Property(s => s.ExternalPaymentAmount)
                .HasComputedColumnSql("ROUND([GrossAmount] - [WalletFundingAmount], 2)", stored: true);
        }
    }
}
