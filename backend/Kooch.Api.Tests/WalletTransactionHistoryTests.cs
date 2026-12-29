using System.Security.Claims;
using Kooch.Api.Controllers;
using Kooch.Api.Authentication;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Services.Wallet;
using Kooch.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class WalletTransactionHistoryTests
{
    private static readonly DateTime Now = new(2026, 10, 3, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task AdminRouteReusesUserScopedCurrencyHistoryWithoutExposingOtherUsers()
    {
        using var db = new Database();
        await db.Credit(12m, userId: 1);
        await db.Credit(34m, userId: 2);
        await db.Credit(56m, currency: "USD", userId: 1);
        var controller = new AdminWalletWithdrawalsController(db.Service);
        var result = Assert.IsType<OkObjectResult>((await controller.UserTransactions(1, "IRR")).Result);
        var page = Assert.IsType<PagedResult<WalletTransactionResponse>>(result.Value);
        Assert.Equal(12m, Assert.Single(page.Items).Amount);
        Assert.Equal("IRR", page.Items[0].Currency);
        Assert.Equal(1, page.TotalCount);
        var method = typeof(AdminWalletWithdrawalsController).GetMethod(nameof(AdminWalletWithdrawalsController.UserTransactions))!;
        Assert.Equal("users/{userId:int}/transactions", method.GetCustomAttributes(typeof(HttpGetAttribute), false)
            .Cast<HttpGetAttribute>().Single().Template);
        Assert.NotNull(Attribute.GetCustomAttribute(typeof(AdminWalletWithdrawalsController), typeof(AdminAuthorizeAttribute)));
        Assert.Equal(new PermissionAuthorizeAttribute(PermissionKey.ManagePayments).Policy,
            ((PermissionAuthorizeAttribute)Attribute.GetCustomAttribute(typeof(AdminWalletWithdrawalsController), typeof(PermissionAuthorizeAttribute))!).Policy);
    }

    [Fact]
    public async Task AuthenticatedRouteUsesClaimsAndExposesOnlySafeLedgerFields()
    {
        using var db = new Database();
        await db.Credit(12.34m);
        await db.Credit(99m, userId: 2);
        var http = new DefaultHttpContext();
        http.User = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Role, UserRole.Client.ToString())
        ], "test"));
        http.Request.QueryString = new QueryString("?userId=2&walletAccountId=2&walletLotId=2");
        var controller = new AccountWalletController(db.Service) { ControllerContext = new() { HttpContext = http } };
        var result = Assert.IsType<OkObjectResult>((await controller.ListTransactions()).Result);
        var page = Assert.IsType<PagedResult<WalletTransactionResponse>>(result.Value);
        var own = Assert.Single(page.Items);
        Assert.Equal(12.34m, own.Amount);
        Assert.Equal(WalletEntryDirection.Credit, own.Direction);
        Assert.Equal("IRR", own.Currency);
        Assert.True(own.Id > 0);
        Assert.True(own.CreatedAtUtc != default);
        Assert.NotNull(Attribute.GetCustomAttribute(typeof(AccountWalletController), typeof(AuthorizeAttribute)));
        Assert.Equal("transactions", typeof(AccountWalletController).GetMethod(nameof(AccountWalletController.ListTransactions))!
            .GetCustomAttributes(typeof(HttpGetAttribute), false).Cast<HttpGetAttribute>().Single().Template);
        Assert.DoesNotContain(typeof(AccountWalletController).GetMethod(nameof(AccountWalletController.ListTransactions))!
            .GetParameters(), parameter => parameter.Name is "userId" or "walletAccountId" or "walletLotId");
        Assert.Equal(new[] { "Amount", "Context", "CreatedAtUtc", "Credit", "Currency", "Direction", "Id" },
            typeof(WalletTransactionResponse).GetProperties().Select(property => property.Name).Order().ToArray());
        http.User = new ClaimsPrincipal(new ClaimsIdentity());
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => controller.ListTransactions());
    }

    [Fact]
    public async Task CurrencyScopeAndMissingAccountReturnOnlyMatchingRowsOrEmptyPage()
    {
        using var db = new Database();
        await db.Credit(10m);
        await db.Credit(20m, currency: "USD");
        await db.Credit(30m, userId: 2);
        Assert.Equal(10m, Assert.Single((await db.Service.ListTransactionsAsync(1, " irr ")).Items).Amount);
        Assert.Equal("USD", Assert.Single((await db.Service.ListTransactionsAsync(1, "USD")).Items).Currency);
        var missing = await db.Service.ListTransactionsAsync(1, "EUR");
        Assert.Empty(missing.Items);
        Assert.Equal(0, missing.TotalCount);
        Assert.Equal(0, missing.TotalPages);
        Assert.False(await db.Context.WalletAccounts.AnyAsync(account => account.UserId == 1 && account.Currency == "EUR"));
    }

    [Fact]
    public async Task OrdersByCreatedTimeThenIdAndPaginatesAfterCounting()
    {
        using var db = new Database();
        await db.Credit(1m);
        await db.Credit(2m);
        await db.Credit(3m);
        var ids = await db.Context.WalletEntries.OrderBy(entry => entry.Id).Select(entry => entry.Id).ToArrayAsync();
        // Equal timestamps exercise the stable tie-break without changing production ledger code.
        await db.Context.WalletEntries.Where(entry => ids.Contains(entry.Id)).ExecuteUpdateAsync(
            setters => setters.SetProperty(entry => entry.CreatedAtUtc, Now));
        await db.Context.WalletEntries.Where(entry => entry.Id == ids[0]).ExecuteUpdateAsync(
            setters => setters.SetProperty(entry => entry.CreatedAtUtc, Now.AddDays(-1)));
        var first = await db.Service.ListTransactionsAsync(1, page: 1, pageSize: 2);
        var second = await db.Service.ListTransactionsAsync(1, page: 2, pageSize: 2);
        Assert.Equal(new[] { ids[2], ids[1] }, first.Items.Select(item => item.Id));
        Assert.Equal(ids[0], Assert.Single(second.Items).Id);
        Assert.Equal(3, first.TotalCount);
        Assert.Equal(2, first.TotalPages);
        Assert.Equal(1, first.Page);
        Assert.Equal(2, first.PageSize);
        Assert.Empty((await db.Service.ListTransactionsAsync(1, page: 3, pageSize: 2)).Items);
    }

    [Theory]
    [InlineData(0, 20)]
    [InlineData(-1, 20)]
    [InlineData(1, 0)]
    [InlineData(1, 101)]
    public async Task RejectsInvalidPageAndPageSize(int page, int pageSize)
    {
        using var db = new Database();
        await Assert.ThrowsAsync<ArgumentException>(() =>
            db.Service.ListTransactionsAsync(1, page: page, pageSize: pageSize));
    }

    [Fact]
    public async Task HoldsOnlyAppearWhenConsumedIntoRealDebits()
    {
        using var db = new Database();
        await db.Credit(100m);
        var hold = await db.Service.CreateHoldAsync(1, "IRR", 20m, Now.AddHours(1));
        Assert.Single((await db.Service.ListTransactionsAsync(1)).Items);
        await db.Service.ConsumeHoldAsync(1, "IRR", hold);
        var movements = (await db.Service.ListTransactionsAsync(1)).Items;
        Assert.Equal(2, movements.Count);
        Assert.Contains(movements, item => item.Direction == WalletEntryDirection.Debit && item.Amount == 20m);
        var debit = Assert.Single(movements, item => item.Direction == WalletEntryDirection.Debit);
        Assert.Equal(WalletTransactionType.Debit, debit.Context!.Type);
        Assert.Equal(WalletTransactionContextStatus.Unavailable, debit.Context.Status);
        Assert.Null(debit.Context.ReservationNumber); // No per-entry hold/booking FK exists.

        var released = await db.Service.CreateHoldAsync(1, "IRR", 10m, Now.AddHours(1));
        await db.Service.ReleaseHoldAsync(1, "IRR", released);
        Assert.Equal(2, (await db.Service.ListTransactionsAsync(1)).TotalCount);
        await db.Service.CreateHoldAsync(1, "IRR", 5m, Now.AddMinutes(1));
        db.Clock.UtcNow = Now.AddMinutes(1);
        Assert.Equal(1, await db.Service.ExpireHoldsAsync(1, "IRR"));
        Assert.Equal(2, (await db.Service.ListTransactionsAsync(1)).TotalCount);
    }

    [Fact]
    public async Task PendingAndApprovedWithdrawalsDoNotAppearButPaidAllocationDebitsDo()
    {
        using var db = new Database();
        await db.Credit(30m);
        await db.Credit(70m);
        var request = await db.Service.CreateWithdrawalAsync(1, "IRR", 80m, Guid.NewGuid().ToString());
        Assert.Equal(2, (await db.Service.ListTransactionsAsync(1)).TotalCount);
        await db.Service.ApproveWithdrawalAsync(request.Id, 3);
        Assert.Equal(2, (await db.Service.ListTransactionsAsync(1)).TotalCount);
        await db.Service.PayWithdrawalAsync(request.Id, 3, new MarkWalletWithdrawalPaidRequest
        {
            PayoutMethod = SettlementPaymentMethod.BankTransfer,
            ReferenceNumber = "PAY-123", PaidAtUtc = new DateTimeOffset(Now), Note = "PRIVATE PAYOUT NOTE"
        });
        var page = await db.Service.ListTransactionsAsync(1);
        var debits = page.Items.Where(item => item.Direction == WalletEntryDirection.Debit).ToArray();
        Assert.Equal(2, debits.Length);
        Assert.Equal(80m, debits.Sum(item => item.Amount));
        Assert.Equal(await db.Context.WalletEntries.CountAsync(), page.TotalCount);
        Assert.All(debits, item => Assert.True(item.Amount > 0));
        Assert.All(debits, item =>
        {
            Assert.Equal(WalletTransactionType.Withdrawal, item.Context!.Type);
            Assert.Equal(WalletTransactionContextStatus.Linked, item.Context.Status);
            Assert.Equal(request.Id, item.Context.WithdrawalRequestId);
            Assert.Equal("PAY-123", item.Context.WithdrawalReference);
            Assert.Equal(WalletCreditClassification.Cash, item.Credit!.Classification);
            Assert.Null(item.Context.ReservationNumber);
        });
        Assert.DoesNotContain("PRIVATE PAYOUT NOTE", System.Text.Json.JsonSerializer.Serialize(page));
    }

    [Fact]
    public async Task PersistedRestoreCreditAppearsWithoutSynthesizingExpiryOrRunningBalance()
    {
        using var db = new Database();
        var lotId = await db.Credit(100m);
        var accountId = await db.Context.WalletLots.Where(lot => lot.Id == lotId)
            .Select(lot => lot.WalletAccountId).SingleAsync();
        db.Context.WalletEntries.Add(new WalletEntry
        {
            WalletAccountId = accountId, WalletLotId = lotId,
            Direction = WalletEntryDirection.Debit, Amount = 40m
        });
        await db.Context.SaveChangesAsync();
        // CancellationFunding writes this same existing-lot Credit shape for Wallet restore.
        db.Context.WalletEntries.Add(new WalletEntry
        {
            WalletAccountId = accountId, WalletLotId = lotId,
            Direction = WalletEntryDirection.Credit, Amount = 15m, CreatedByUserId = 3
        });
        await db.Context.SaveChangesAsync();
        var result = await db.Service.ListTransactionsAsync(1);
        Assert.Equal(3, result.TotalCount);
        Assert.Contains(result.Items, item => item.Direction == WalletEntryDirection.Credit && item.Amount == 15m);
        var legacyRestore = Assert.Single(result.Items, item => item.Amount == 15m);
        Assert.Equal(WalletTransactionType.Credit, legacyRestore.Context!.Type);
        Assert.Equal(WalletTransactionContextStatus.Unavailable, legacyRestore.Context.Status);
        Assert.Null(legacyRestore.Context.ReservationNumber);
        Assert.DoesNotContain(typeof(WalletTransactionResponse).GetProperties(), property => property.Name.Contains("Balance"));
        Assert.Equal(75m, (await db.Service.GetBalanceAsync(1, "IRR")).Balance);
    }

    [Fact]
    public async Task CreditContextPreservesSourceClassificationExpiryAndExpiredLedgerHistory()
    {
        using var db = new Database();
        await db.Credit(10m);
        await db.Service.CreateCreditAsync(new(1, "IRR", 20m, WalletSourceType.PromotionalCredit, Now.AddMinutes(1)));
        db.Clock.UtcNow = Now.AddDays(1);
        var page = await db.Service.ListTransactionsAsync(1);
        Assert.Equal(2, page.TotalCount);
        var cash = Assert.Single(page.Items, item => item.Amount == 10m);
        Assert.Equal(new WalletTransactionCreditContext(WalletSourceType.CashReceived, WalletCreditClassification.Cash, null), cash.Credit);
        var promotion = Assert.Single(page.Items, item => item.Amount == 20m);
        Assert.Equal(new WalletTransactionCreditContext(WalletSourceType.PromotionalCredit, WalletCreditClassification.Promotional, Now.AddMinutes(1)), promotion.Credit);
        Assert.All(page.Items, item => Assert.Equal(WalletTransactionContextStatus.Unavailable, item.Context!.Status));
        Assert.Equal(2, await db.Context.WalletEntries.CountAsync());
    }

    [Fact]
    public async Task MatchingAmountsAndNonUniqueSourceTextDoNotCreateOperationContextOrLeakNotes()
    {
        using var db = new Database();
        var gift = await GrantGift(db);
        for (var i = 0; i < 2; i++)
            await db.Service.CreateCreditAsync(new(1, "IRR", 10m, WalletSourceType.PromotionalCredit,
                SourceReference: "welcome-gift:campaign:1", Reason: "PRIVATE ADMIN NOTE"));
        var page = await db.Service.ListTransactionsAsync(1);
        Assert.Equal(3, page.TotalCount);
        Assert.Equal(WalletTransactionType.WelcomeGift, Assert.Single(page.Items, item => item.Id == gift.WalletEntryId).Context!.Type);
        Assert.All(page.Items.Where(item => item.Id != gift.WalletEntryId), item =>
        {
            Assert.Equal(WalletTransactionType.Credit, item.Context!.Type);
            Assert.Equal(WalletTransactionContextStatus.Unavailable, item.Context.Status);
            Assert.Null(item.Context.ReservationNumber);
            Assert.Null(item.Context.RewardGrantedAtUtc);
        });
        var json = System.Text.Json.JsonSerializer.Serialize(page);
        Assert.DoesNotContain("PRIVATE ADMIN NOTE", json);
        Assert.DoesNotContain("welcome-gift:campaign:1", json);
        Assert.DoesNotContain("CreatedByUserId", json);
        Assert.DoesNotContain("WalletLotId", json);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task WelcomeGiftContextRequiresItsExactEntryAndOwner(bool conflictingOwner)
    {
        using var db = new Database();
        var gift = await GrantGift(db);
        if (conflictingOwner)
            await db.Context.WelcomeGiftGrants.Where(g => g.Id == gift.Id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(g => g.UserId, 2));
        var item = Assert.Single((await db.Service.ListTransactionsAsync(1)).Items);
        Assert.Equal(conflictingOwner ? WalletTransactionContextStatus.Inconsistent : WalletTransactionContextStatus.Linked, item.Context!.Status);
        Assert.Equal(conflictingOwner ? WalletTransactionType.Credit : WalletTransactionType.WelcomeGift, item.Context.Type);
        Assert.Equal(conflictingOwner ? null : (DateTime?)Now, item.Context.RewardGrantedAtUtc);
        Assert.Equal(Now.AddDays(30), item.Credit!.ExpiresAtUtc);
        Assert.Null(item.Context.ReservationNumber);
        Assert.DoesNotContain("1234567891", System.Text.Json.JsonSerializer.Serialize(item));
    }

    [Theory]
    [InlineData("valid")]
    [InlineData("owner")]
    [InlineData("currency")]
    [InlineData("reservationOwner")]
    public async Task CashbackContextRequiresExactGrantAndAuthorizedReservationScope(string scenario)
    {
        using var db = new Database();
        var grant = await GrantCashback(db);
        if (scenario == "owner")
            await db.Context.ReservationCashbackEntitlements.Where(g => g.Id == grant.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(g => g.UserId, 2));
        if (scenario == "currency")
            await db.Context.ReservationCashbackEntitlements.Where(g => g.Id == grant.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(g => g.Currency, "USD"));
        if (scenario == "reservationOwner")
            await db.Context.Reservations.Where(r => r.Id == grant.ReservationId)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.ClientId, 2));
        var item = Assert.Single((await db.Service.ListTransactionsAsync(1)).Items);
        var valid = scenario == "valid";
        Assert.Equal(valid ? WalletTransactionContextStatus.Linked : WalletTransactionContextStatus.Inconsistent, item.Context!.Status);
        Assert.Equal(valid ? WalletTransactionType.Cashback : WalletTransactionType.Credit, item.Context.Type);
        Assert.Equal(valid ? "R-CONTEXT" : null, item.Context.ReservationNumber);
        Assert.Equal(valid ? (DateTime?)Now : null, item.Context.RewardGrantedAtUtc);
        Assert.Equal(WalletCreditClassification.Promotional, item.Credit!.Classification);
    }

    [Fact]
    public async Task ConflictingDirectRewardLinksAreAmbiguousRatherThanArbitrarilySelected()
    {
        using var db = new Database();
        var gift = await GrantGift(db);
        var cashback = await GrantCashback(db);
        // Deliberately conflicting references in an isolated fixture, not a financial write path.
        await db.Context.ReservationCashbackEntitlements.Where(g => g.Id == cashback.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(g => g.GrantedWalletEntryId, gift.WalletEntryId)
                .SetProperty(g => g.GrantedWalletLotId, gift.WalletLotId));
        var item = Assert.Single((await db.Service.ListTransactionsAsync(1)).Items, item => item.Id == gift.WalletEntryId);
        Assert.Equal(WalletTransactionContextStatus.Ambiguous, item.Context!.Status);
        Assert.Equal(WalletTransactionType.Credit, item.Context.Type);
        Assert.Null(item.Context.ReservationNumber);
        Assert.Null(item.Context.RewardGrantedAtUtc);
    }

    [Fact]
    public async Task ContextReadsAreBoundedByPageNotPerEntryAndPerformNoWritesOrTracking()
    {
        using var db = new Database();
        for (var i = 0; i < 25; i++) await db.Credit(i + 1);
        db.Context.ChangeTracker.Clear();
        db.Guard.Reset();
        var single = await db.Service.ListTransactionsAsync(1, pageSize: 1);
        Assert.Single(single.Items);
        Assert.Equal(5, db.Guard.Reads);
        db.Guard.Reset();
        var page = await db.Service.ListTransactionsAsync(1, pageSize: 20);
        Assert.Equal(20, page.Items.Count);
        Assert.Equal(25, page.TotalCount);
        Assert.Equal(5, db.Guard.Reads);
        Assert.Empty(db.Context.ChangeTracker.Entries());
        db.Guard.Reset();
        Assert.Empty((await db.Service.ListTransactionsAsync(2)).Items);
        Assert.Equal(2, db.Guard.Reads);
    }

    [Fact]
    public async Task UnavailableLotMetadataDoesNotHideAnExistingLedgerEntry()
    {
        using var db = new Database();
        var lotId = await db.Credit(10m);
        await using (var tx = await db.Context.Database.BeginTransactionAsync())
        {
            // Deliberately inconsistent isolated historical fixture; no production schema change.
            await db.Context.Database.ExecuteSqlRawAsync("PRAGMA ignore_check_constraints=ON;");
            await db.Context.WalletLots.Where(lot => lot.Id == lotId)
                .ExecuteUpdateAsync(setters => setters.SetProperty(lot => lot.IsDeleted, true));
            await tx.CommitAsync();
        }
        var page = await db.Service.ListTransactionsAsync(1);
        Assert.Equal(1, page.TotalCount);
        var item = Assert.Single(page.Items);
        Assert.Equal(10m, item.Amount);
        Assert.Null(item.Credit); // Not a fabricated source or unlimited-expiry assumption.
        Assert.Equal(WalletTransactionContextStatus.Unavailable, item.Context!.Status);
    }

    private static async Task<WelcomeGiftGrant> GrantGift(Database db)
    {
        var user = await db.Context.Users.SingleAsync(u => u.Id == 1);
        user.PendingRegistrationNationalCode = "1234567891";
        db.Context.WelcomeGiftCampaigns.Add(new WelcomeGiftCampaign
        {
            Title = "Gift", Amount = 10m, MaxRecipients = 10, ValidityDays = 30, IsActive = true,
            StartDate = DateOnly.FromDateTime(Now.AddDays(-1)), EndDate = DateOnly.FromDateTime(Now.AddDays(1))
        });
        await db.Context.SaveChangesAsync();
        await using var tx = await db.Context.Database.BeginTransactionAsync();
        await new WelcomeGiftGrantService(db.Context, db.Clock).TryGrantForVerifiedRegistrationAsync(user);
        await tx.CommitAsync();
        return await db.Context.WelcomeGiftGrants.SingleAsync();
    }

    private static async Task<ReservationCashbackEntitlement> GrantCashback(Database db)
    {
        var destination = new Destination { Name = "City", Slug = "context-city" };
        var property = new Property { OwnerId = 1, Destination = destination, Name = "Property", Slug = "context-property" };
        var room = new RoomType { Property = property, Name = "Room", Slug = "context-room", TotalInventory = 1 };
        var reservation = new Reservation
        {
            ClientId = 1, Property = property, RoomType = room, Currency = "IRR", ReservationNumber = "R-CONTEXT",
            Status = ReservationStatus.Paid, FinalAmount = 100m, CheckInDate = new(2026, 10, 1), CheckOutDate = new(2026, 10, 2), AdultCount = 1
        };
        db.Context.Reservations.Add(reservation);
        await db.Context.SaveChangesAsync();
        var grant = new ReservationCashbackEntitlement
        {
            ReservationId = reservation.Id, UserId = 1, PropertyId = property.Id, Currency = "IRR",
            GuestPayableSnapshot = 100m, EligibleBaseSnapshot = 100m, CashbackAmount = 10m,
            PolicySource = CashbackPolicySource.Global, CalculationMode = CashbackCalculationMode.Percentage,
            PercentageRateSnapshot = 10m, MaxCashbackPerReservationSnapshot = 50m, ExpiryDaysSnapshot = 30, EligibleAtUtc = Now
        };
        db.Context.ReservationCashbackEntitlements.Add(grant);
        await db.Context.SaveChangesAsync();
        return await new ReservationCashbackEntitlementService(db.Context).GrantAsync(grant.Id, Now);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTime UtcNow { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => new(UtcNow);
    }

    private sealed class Database : IDisposable
    {
        private readonly string path = Path.GetTempFileName();
        public TestContext Context { get; }
        public Clock Clock { get; } = new();
        public WalletReconciliationTests.ReadGuard Guard { get; } = new();
        public WalletService Service => new(Context, Clock);
        public Database()
        {
            Context = new TestContext(new DbContextOptionsBuilder<KoochDbContext>()
                .UseSqlite($"Data Source={path};Pooling=False;Default Timeout=15")
                .AddInterceptors(SqliteTestFunctions.LenInterceptor, Guard, new WalletReconciliationTests.NoSave(Guard)).Options);
            Context.Database.EnsureCreated();
            Context.Users.AddRange(new User { Id = 1 }, new User { Id = 2 }, new User { Id = 3 });
            Context.SaveChanges();
        }
        public Task<int> Credit(decimal amount, string currency = "IRR", int userId = 1) =>
            Service.CreateCreditAsync(new(userId, currency, amount, WalletSourceType.CashReceived));
        public void Dispose() { Context.Dispose(); File.Delete(path); }
    }

    private sealed class TestContext(DbContextOptions<KoochDbContext> options) : KoochDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder builder)
        {
            base.OnModelCreating(builder);
            foreach (var property in builder.Model.GetEntityTypes().SelectMany(type => type.GetProperties())
                         .Where(property => property.GetColumnType() == "nvarchar(max)"))
                property.SetColumnType("TEXT");
            builder.Entity<WalletAccount>().Property(account => account.RowVersion).ValueGeneratedNever();
            builder.Entity<Reservation>().Property(reservation => reservation.RowVersion).ValueGeneratedNever();
        }
    }
}
