using Kooch.Api.Data;
using Kooch.Api.Authentication;
using Kooch.Api.Controllers;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Migrations;
using Kooch.Api.Services.Wallet;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding.Validation;
using Microsoft.Extensions.DependencyInjection;
using System.Security.Claims;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class WalletWithdrawalTests
{
    private static readonly DateTime Now = new(2026, 10, 2, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void MvcValidatesIdempotencyKeyOnBothCreateContracts(bool admin)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddControllers();
        using var provider = services.BuildServiceProvider();
        var validator = provider.GetRequiredService<IObjectModelValidator>();
        foreach (var key in new[] { null, "", "   ", new string('x', 201) })
        {
            object request = admin ? new AdminCreateWalletWithdrawalRequest(1, "IRR", 10, key!)
                : new CreateWalletWithdrawalRequest("IRR", 10, key!);
            var action = new ActionContext { HttpContext = new DefaultHttpContext { RequestServices = provider } };
            validator.Validate(action, null, string.Empty, request);
            Assert.False(action.ModelState.IsValid);
            Assert.Contains(nameof(CreateWalletWithdrawalRequest.IdempotencyKey), action.ModelState.Keys);
        }
    }

    [Fact]
    public void IdempotencyMigrationPreservesLegacyRowsAndAddsOnlyNullableFactsAndGuards()
    {
        var operations = new AddWalletWithdrawalIdempotency().UpOperations;
        Assert.All(operations, operation => Assert.True(operation is AddColumnOperation or CreateIndexOperation or AddCheckConstraintOperation));
        var columns = operations.OfType<AddColumnOperation>().ToArray();
        Assert.Equal(2, columns.Length);
        Assert.All(columns, column => { Assert.True(column.IsNullable); Assert.Equal("WalletWithdrawalRequests", column.Table); });
        var index = Assert.Single(operations.OfType<CreateIndexOperation>());
        Assert.True(index.IsUnique);
        Assert.Equal(new[] { "WalletAccountId", "CreatedByUserId", "IdempotencyKey" }, index.Columns);
        Assert.Equal("[IdempotencyKey] IS NOT NULL AND [CreatedByUserId] IS NOT NULL", index.Filter);
    }

    [Fact]
    public async Task AccountCreateUsesClaimedUserAsActorAndReplaysSameKey()
    {
        using var db = new Database();
        await db.Credit(100);
        var controller = new AccountWalletController(db.Service)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([
                        new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Role, UserRole.Client.ToString())
                    ], "test"))
                }
            }
        };
        var payload = new CreateWalletWithdrawalRequest("IRR", 100, "claims-retry");
        var first = Assert.IsType<WalletWithdrawalResponse>(Assert.IsType<ObjectResult>((await controller.CreateWithdrawal(payload, default)).Result).Value);
        var replay = Assert.IsType<WalletWithdrawalResponse>(Assert.IsType<ObjectResult>((await controller.CreateWithdrawal(payload, default)).Result).Value);
        Assert.Equal(first.Id, replay.Id);
        Assert.Equal(1, (await db.Context.WalletWithdrawalRequests.SingleAsync()).CreatedByUserId);
        Assert.Single(await db.Context.WalletWithdrawalAllocations.ToListAsync());
    }

    [Theory]
    [InlineData(WalletWithdrawalStatus.Pending)]
    [InlineData(WalletWithdrawalStatus.Approved)]
    [InlineData(WalletWithdrawalStatus.Rejected)]
    [InlineData(WalletWithdrawalStatus.Paid)]
    public async Task IdempotentRetryReturnsPersistedRequestAndLatestStatusWithoutAllocatingAgain(WalletWithdrawalStatus status)
    {
        using var db = new Database();
        await db.Credit(100);
        var first = await db.Service.CreateWithdrawalAsync(1, " irr ", 100, "retry");
        if (status == WalletWithdrawalStatus.Rejected)
            await db.Service.RejectWithdrawalAsync(first.Id, 2);
        else if (status is WalletWithdrawalStatus.Approved or WalletWithdrawalStatus.Paid)
            await db.Service.ApproveWithdrawalAsync(first.Id, 2);
        if (status == WalletWithdrawalStatus.Paid)
            await db.Service.PayWithdrawalAsync(first.Id, 2, new()
            {
                PayoutMethod = SettlementPaymentMethod.BankTransfer, ReferenceNumber = "paid",
                PaidAtUtc = new DateTimeOffset(Now)
            });
        var entryCount = await db.Context.WalletEntries.CountAsync();
        // A fresh context demonstrates persisted replay, not an in-memory cache.
        await using var fresh = db.NewContext();
        var replay = await new WalletService(fresh, db.Clock).CreateWithdrawalAsync(1, "IRR", 100.00m, "retry");
        Assert.Equal(first.Id, replay.Id);
        Assert.Equal(first.RequestedAtUtc, replay.RequestedAtUtc);
        Assert.Equal(status, replay.Status);
        Assert.Single(await fresh.WalletWithdrawalRequests.ToListAsync());
        Assert.Single(await fresh.WalletWithdrawalAllocations.ToListAsync());
        Assert.Equal(entryCount, await fresh.WalletEntries.CountAsync());
        var stored = await fresh.WalletWithdrawalRequests.SingleAsync();
        Assert.Equal(1, stored.CreatedByUserId);
        Assert.Equal(64, stored.RequestHash!.Length);
    }

    [Fact]
    public async Task IdempotencyRejectsPayloadConflictButDistinctKeysAllowSeparateWithdrawals()
    {
        using var db = new Database();
        await db.Credit(100);
        var first = await db.Service.CreateWithdrawalAsync(1, "IRR", 20, "first");
        var conflict = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            db.Service.CreateWithdrawalAsync(1, "IRR", 21, "first"));
        Assert.Contains("کلید", conflict.Message);
        var second = await db.Service.CreateWithdrawalAsync(1, "IRR", 20, "second");
        Assert.NotEqual(first.Id, second.Id);
        Assert.Equal(60, (await db.Balance()).WithdrawableBalance);
        Assert.Equal(2, await db.Context.WalletWithdrawalAllocations.CountAsync());
    }

    [Fact]
    public async Task IdempotencyIsIsolatedByAuthenticatedActorAndWallet()
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Credit(100, userId: 2);
        await db.Service.CreateCreditAsync(new(1, "USD", 100, WalletSourceType.CashReceived));
        var self = await db.Service.CreateWithdrawalAsync(1, "IRR", 10, "shared");
        var admin = await db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 20, "shared");
        var otherUser = await db.Service.CreateWithdrawalAsync(2, "IRR", 30, "shared");
        var otherWallet = await db.Service.CreateWithdrawalAsync(1, "USD", 40, "shared");
        Assert.Equal(4, new[] { self.Id, admin.Id, otherUser.Id, otherWallet.Id }.Distinct().Count());
        Assert.Equal(admin.Id, (await db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 20, "shared")).Id);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 10, "shared"));
        Assert.Equal(70, (await db.Balance()).WithdrawableBalance);
    }

    [Fact]
    public async Task FailedCreationDoesNotConsumeKeyAndCallerRollbackAllowsRetry()
    {
        using var db = new Database();
        await db.Credit(100);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Service.CreateWithdrawalAsync(1, "IRR", 101, "failed"));
        await using (var transaction = await db.Context.Database.BeginTransactionAsync())
        {
            await db.Service.CreateWithdrawalAsync(1, "IRR", 50, "failed");
            await transaction.RollbackAsync();
        }
        await using var fresh = db.NewContext();
        Assert.Empty(await fresh.WalletWithdrawalRequests.ToListAsync());
        await new WalletService(fresh, db.Clock).CreateWithdrawalAsync(1, "IRR", 50, "failed");
        Assert.Single(await fresh.WalletWithdrawalRequests.ToListAsync());
        Assert.Single(await fresh.WalletWithdrawalAllocations.ToListAsync());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task MissingIdempotencyKeyCannotCreateWithdrawal(string key)
    {
        using var db = new Database();
        await db.Credit(100);
        await Assert.ThrowsAsync<ArgumentException>(() => db.Service.CreateWithdrawalAsync(1, "IRR", 10, key));
        Assert.Empty(await db.Context.WalletWithdrawalRequests.ToListAsync());
    }

    [Fact]
    public void AdminCreationAndLookupKeepManagePaymentsAuthorization()
    {
        var controller = typeof(AdminWalletWithdrawalsController);
        Assert.NotNull(Attribute.GetCustomAttribute(controller, typeof(AdminAuthorizeAttribute)));
        var permission = (PermissionAuthorizeAttribute)Attribute.GetCustomAttribute(
            controller, typeof(PermissionAuthorizeAttribute))!;
        Assert.Equal(new PermissionAuthorizeAttribute(PermissionKey.ManagePayments).Policy, permission.Policy);
        Assert.Contains(controller.GetMethods(), method => method.Name == "Create");
        Assert.Contains(controller.GetMethods(), method => method.Name == "SearchUsers");
        Assert.Contains(controller.GetMethods(), method => method.Name == "UserBalances");
        Assert.Contains(controller.GetMethods(), method => method.Name == "GetUser");
    }

    [Fact]
    public async Task AdminPreselectionReadsCanonicalUserWithoutRequiringWalletOrWriting()
    {
        using var db = new Database();
        var user = await db.Service.GetWithdrawalUserAsync(1);
        Assert.Equal(1, user.Id);
        Assert.Empty(await db.Service.GetAdminUserBalancesAsync(1));
        var controller = new AdminWalletWithdrawalsController(db.Service);
        var response = Assert.IsType<OkObjectResult>((await controller.GetUser(1, default)).Result);
        Assert.Equal(1, Assert.IsType<WalletWithdrawalUserOption>(response.Value).Id);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => db.Service.GetWithdrawalUserAsync(999));
        Assert.Empty(await db.Context.WalletWithdrawalRequests.ToListAsync());
    }

    [Fact]
    public async Task AdminCreationUsesGuestReservationRulesAndRecordsActorWithoutDebit()
    {
        using var db = new Database();
        await db.Credit(100, userId: 1);
        await db.Credit(40, promotional: true, userId: 1);
        var entriesBefore = await db.Context.WalletEntries.CountAsync();
        var created = await db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 70, Guid.NewGuid().ToString());
        var request = await db.Context.WalletWithdrawalRequests.SingleAsync();
        Assert.Equal(WalletWithdrawalStatus.Pending, created.Status);
        Assert.Equal(2, request.CreatedByUserId);
        Assert.Equal(70, request.Amount);
        Assert.Equal(entriesBefore, await db.Context.WalletEntries.CountAsync());
        Assert.Equal(30, (await db.Service.GetBalanceAsync(1, "IRR")).WithdrawableBalance);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 31, Guid.NewGuid().ToString()));
        await Assert.ThrowsAsync<ArgumentException>(() =>
            db.Service.CreateAdminWithdrawalAsync(1, 2, "IRR", 0, Guid.NewGuid().ToString()));
        Assert.Single(await db.Context.WalletWithdrawalRequests.ToListAsync());
    }

    [Fact]
    public async Task AdminCreateEndpointUsesAuthenticatedActorAndReturnsCreatedPendingRequest()
    {
        using var db = new Database();
        await db.Credit(100);
        var controller = new AdminWalletWithdrawalsController(db.Service)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([
                        new Claim(ClaimTypes.NameIdentifier, "2"),
                        new Claim(ClaimTypes.Role, UserRole.SuperAdmin.ToString())
                    ], "test"))
                }
            }
        };
        var response = await controller.Create(new AdminCreateWalletWithdrawalRequest(1, "IRR", 25, "admin-create"), default);
        var created = Assert.IsType<ObjectResult>(response.Result);
        Assert.Equal(StatusCodes.Status201Created, created.StatusCode);
        var withdrawal = Assert.IsType<AdminWalletWithdrawalResponse>(created.Value);
        Assert.Equal(WalletWithdrawalStatus.Pending, withdrawal.Status);
        Assert.Equal(2, (await db.Context.WalletWithdrawalRequests.SingleAsync()).CreatedByUserId);
    }

    [Fact]
    public async Task AdminUserLookupAndBalanceExposeOnlySelectedUsersAvailableFunds()
    {
        using var db = new Database();
        var owner = await db.Context.Users.SingleAsync(user => user.Id == 1);
        owner.FirstName = "Sample";
        owner.LastName = "Guest";
        await db.Context.SaveChangesAsync();
        await db.Credit(100, userId: 1);
        await db.Credit(40, promotional: true, userId: 1);
        var user = Assert.Single(await db.Service.SearchWithdrawalUsersAsync("Sample"));
        Assert.Equal(1, user.Id);
        var balance = Assert.Single(await db.Service.GetAdminUserBalancesAsync(user.Id));
        Assert.Equal("IRR", balance.Currency);
        Assert.Equal(100, balance.WithdrawableBalance);
        await db.Service.CreateAdminWithdrawalAsync(user.Id, 2, "IRR", 30, Guid.NewGuid().ToString());
        Assert.Equal(70, Assert.Single(await db.Service.GetAdminUserBalancesAsync(user.Id)).WithdrawableBalance);
        Assert.Empty(await db.Service.SearchWithdrawalUsersAsync("missing"));
    }

    [Fact]
    public async Task AdminWalletSummaryUsesAuthoritativeAvailableHeldAndWithdrawalReservationsPerCurrency()
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Credit(40, promotional: true);
        await db.Hold(25);
        await db.Withdraw(30);
        await db.Service.CreateCreditAsync(new(1, "USD", 50, WalletSourceType.CashReceived, null));

        var balances = await db.Service.GetAdminUserBalancesAsync(1);
        Assert.Equal(new[] { "IRR", "USD" }, balances.Select(balance => balance.Currency));
        var irr = balances[0];
        Assert.Equal(85, irr.Balance);
        Assert.Equal(70, irr.WithdrawableBalance);
        Assert.Equal(15, irr.NonWithdrawableBalance);
        Assert.Equal(25, irr.HeldBalance);
        Assert.Equal(30, irr.ReservedBalance);
        var usd = balances[1];
        Assert.Equal(50, usd.Balance);
        Assert.Equal(50, usd.WithdrawableBalance);
        Assert.Equal(0, usd.HeldBalance);
        Assert.Equal(0, usd.ReservedBalance);
        Assert.Empty(await db.Service.GetAdminUserBalancesAsync(2));
    }

    [Fact]
    public void MigrationIsAdditiveAndUsesNoActionOwnership()
    {
        var operations = new AddWalletWithdrawalRequests().UpOperations;
        var tables = operations.OfType<CreateTableOperation>().ToArray();
        Assert.Equal(new[] { "WalletWithdrawalAllocations", "WalletWithdrawalRequests" },
            tables.Select(table => table.Name).Order().ToArray());
        Assert.All(operations, operation => Assert.True(operation is CreateTableOperation or CreateIndexOperation));
        Assert.All(tables.SelectMany(table => table.ForeignKeys),
            foreignKey => Assert.Equal(ReferentialAction.NoAction, foreignKey.OnDelete));
        var allocations = Assert.Single(tables, table => table.Name == "WalletWithdrawalAllocations");
        Assert.Contains(allocations.ForeignKeys, foreignKey =>
            foreignKey.Columns.SequenceEqual(new[] { "WalletLotId", "WalletAccountId" }));
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("0.001")]
    public async Task InvalidAmountIsRejected(string value)
    {
        using var db = new Database();
        await db.Credit(100);
        await Assert.ThrowsAsync<ArgumentException>(() => db.Withdraw(decimal.Parse(value,
            System.Globalization.CultureInfo.InvariantCulture)));
        Assert.Empty(await db.Context.WalletWithdrawalRequests.ToListAsync());
    }

    [Fact]
    public async Task PendingRequestReservesWithdrawableOnlyWithoutLedgerDebit()
    {
        using var db = new Database();
        var cash = await db.Credit(100);
        await db.Credit(40, promotional: true);
        var entryCount = await db.Context.WalletEntries.CountAsync();
        var response = await db.Withdraw(70);
        Assert.Equal(WalletWithdrawalStatus.Pending, response.Status);
        Assert.Equal(70, response.Amount);
        Assert.Equal("IRR", response.Currency);
        Assert.Single(await db.Context.WalletWithdrawalAllocations.ToListAsync(),
            allocation => allocation.WalletLotId == cash && allocation.Amount == 70);
        Assert.Equal(entryCount, await db.Context.WalletEntries.CountAsync());
        var balance = await db.Balance();
        Assert.Equal(70, balance.Balance);
        Assert.Equal(30, balance.WithdrawableBalance);
        Assert.Equal(40, balance.NonWithdrawableBalance);
    }

    [Fact]
    public async Task InsufficientOrNonWithdrawableFundsCannotCreatePartialRequest()
    {
        using var db = new Database();
        await db.Credit(100, promotional: true);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Withdraw(1));
        await db.Credit(20);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Withdraw(21));
        Assert.Empty(await db.Context.WalletWithdrawalRequests.ToListAsync());
        Assert.Empty(await db.Context.WalletWithdrawalAllocations.ToListAsync());
    }

    [Fact]
    public async Task BookingHoldAndWithdrawalCannotReserveSameFundsInEitherOrder()
    {
        using var db = new Database();
        await db.Credit(100);
        await db.Hold(60);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Withdraw(41));
        await db.Withdraw(40);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Hold(1));
        Assert.Equal(0, (await db.Balance()).Balance);
    }

    [Fact]
    public async Task LotsAreAllocatedByExpiryThenCreatedDateThenIdAndExpiredLotsAreSkipped()
    {
        using var db = new Database();
        var noExpiry = await db.Credit(30);
        var later = await db.Credit(20, expiry: Now.AddDays(2));
        var earlier = await db.Credit(10, expiry: Now.AddDays(1));
        var response = await db.Withdraw(25);
        var allocations = await db.Context.WalletWithdrawalAllocations
            .Where(a => a.WalletWithdrawalRequestId == response.Id).ToDictionaryAsync(a => a.WalletLotId, a => a.Amount);
        Assert.Equal(10, allocations[earlier]);
        Assert.Equal(15, allocations[later]);
        Assert.False(allocations.ContainsKey(noExpiry));
    }

    [Fact]
    public async Task CurrentUserCannotWithdrawOrListAnotherUsersFunds()
    {
        using var db = new Database();
        await db.Credit(100, userId: 2);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Withdraw(1));
        var other = await db.Service.CreateWithdrawalAsync(2, "IRR", 30, Guid.NewGuid().ToString());
        Assert.Empty((await db.Service.ListWithdrawalsAsync(1)).Items);
        var listed = Assert.Single((await db.Service.ListWithdrawalsAsync(2)).Items);
        Assert.Equal(other.Id, listed.Id);
        Assert.DoesNotContain("WalletLotId", System.Text.Json.JsonSerializer.Serialize(listed));
        Assert.DoesNotContain("WalletAccountId", System.Text.Json.JsonSerializer.Serialize(listed));
    }

    [Fact]
    public async Task ListIsNewestFirstAndPaged()
    {
        using var db = new Database();
        await db.Credit(100);
        var first = await db.Withdraw(10);
        var second = await db.Withdraw(20);
        var page = await db.Service.ListWithdrawalsAsync(1, 1, 1);
        Assert.Equal(2, page.TotalCount);
        Assert.Equal(2, page.TotalPages);
        Assert.Equal(second.Id, Assert.Single(page.Items).Id);
        Assert.Equal(first.Id, Assert.Single((await db.Service.ListWithdrawalsAsync(1, 2, 1)).Items).Id);
    }

    [Fact]
    public async Task CrossAccountSourceLotIsRejectedByCompositeForeignKey()
    {
        using var db = new Database();
        await db.Credit(100);
        var otherLot = await db.Credit(100, userId: 2);
        var account = await db.Context.WalletAccounts.SingleAsync(a => a.UserId == 1);
        var forged = new WalletWithdrawalRequest
        {
            WalletAccountId = account.Id, Amount = 10,
            Status = WalletWithdrawalStatus.Pending, RequestedAtUtc = Now
        };
        forged.Allocations.Add(new WalletWithdrawalAllocation
        {
            WalletWithdrawalRequest = forged, WalletAccountId = account.Id,
            WalletLotId = otherLot, Amount = 10
        });
        db.Context.WalletWithdrawalRequests.Add(forged);
        await Assert.ThrowsAsync<DbUpdateException>(() => db.Context.SaveChangesAsync());
    }

    [Fact]
    public async Task WithdrawalAndHoldCompetingAtSameTimeCannotOverspend()
    {
        using var db = new Database();
        await db.Credit(100);
        using var gate = new ManualResetEventSlim();
        Task<bool> Attempt(bool withdrawal) => Task.Run(async () =>
        {
            await using var context = db.NewContext();
            var service = new WalletService(context, db.Clock);
            gate.Wait();
            try
            {
                if (withdrawal) await service.CreateWithdrawalAsync(1, "IRR", 70, Guid.NewGuid().ToString());
                else await service.CreateHoldAsync(1, "IRR", 70, Now.AddMinutes(10));
                return true;
            }
            catch (Exception error) when (error is InvalidOperationException or Microsoft.Data.Sqlite.SqliteException)
            {
                return false;
            }
        });
        var first = Attempt(true); var second = Attempt(false); gate.Set();
        Assert.Single(await Task.WhenAll(first, second), success => success);
        Assert.True((await db.Balance()).Balance is >= 0 and <= 30);
    }

    [Fact]
    public async Task TwoConcurrentWithdrawalsCannotOverspend()
    {
        using var db = new Database();
        await db.Credit(100);
        using var gate = new ManualResetEventSlim();
        Task<bool> Attempt() => Task.Run(async () =>
        {
            await using var context = db.NewContext();
            gate.Wait();
            try { await new WalletService(context, db.Clock).CreateWithdrawalAsync(1, "IRR", 70, Guid.NewGuid().ToString()); return true; }
            catch (Exception error) when (error is InvalidOperationException or Microsoft.Data.Sqlite.SqliteException) { return false; }
        });
        var first = Attempt(); var second = Attempt(); gate.Set();
        Assert.Single(await Task.WhenAll(first, second), success => success);
        Assert.Single(await db.Context.WalletWithdrawalRequests.ToListAsync());
    }

    [Fact]
    public async Task RequestAndAllocationCannotBeModifiedOrDeleted()
    {
        using var db = new Database();
        await db.Credit(100);
        var response = await db.Withdraw(20);
        var request = await db.Context.WalletWithdrawalRequests.SingleAsync(r => r.Id == response.Id);
        request.Amount = 21;
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Context.SaveChangesAsync());
        db.Context.Entry(request).State = EntityState.Unchanged;
        var allocation = await db.Context.WalletWithdrawalAllocations.SingleAsync();
        db.Context.WalletWithdrawalAllocations.Remove(allocation);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Context.SaveChangesAsync());
    }

    [Fact]
    public void ModelHasAccountSafeLotFkAndImmutableAmounts()
    {
        using var context = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseSqlServer("Server=unused;Database=metadata;Integrated Security=True;TrustServerCertificate=True").Options);
        var model = context.GetService<IDesignTimeModel>().Model;
        var request = model.FindEntityType(typeof(WalletWithdrawalRequest))!;
        var allocation = model.FindEntityType(typeof(WalletWithdrawalAllocation))!;
        Assert.Equal(18, request.FindProperty(nameof(WalletWithdrawalRequest.Amount))!.GetPrecision());
        Assert.Equal(2, request.FindProperty(nameof(WalletWithdrawalRequest.Amount))!.GetScale());
        Assert.All(request.GetForeignKeys(), fk => Assert.Equal(DeleteBehavior.NoAction, fk.DeleteBehavior));
        Assert.All(allocation.GetForeignKeys(), fk =>
        {
            Assert.Equal(2, fk.Properties.Count);
            Assert.Equal(DeleteBehavior.NoAction, fk.DeleteBehavior);
        });
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(Now);
    }

    private sealed class Database : IDisposable
    {
        private readonly string path = Path.GetTempFileName();
        public TestContext Context { get; }
        public Clock Clock { get; } = new();
        public WalletService Service => new(Context, Clock);
        public Database()
        {
            Context = NewContext();
            Context.Database.EnsureCreated();
            Context.Users.AddRange(new User { Id = 1 }, new User { Id = 2 });
            Context.SaveChanges();
        }
        public TestContext NewContext() => new(new DbContextOptionsBuilder<KoochDbContext>()
            .UseSqlite($"Data Source={path};Pooling=False;Default Timeout=15")
            .AddInterceptors(SqliteTestFunctions.LenInterceptor).Options);
        public Task<int> Credit(decimal amount, bool promotional = false, DateTime? expiry = null, int userId = 1) =>
            Service.CreateCreditAsync(new(userId, "IRR", amount,
                promotional ? WalletSourceType.PromotionalCredit : WalletSourceType.CashReceived, expiry));
        public Task<int> Hold(decimal amount) => Service.CreateHoldAsync(1, "IRR", amount, Now.AddMinutes(10));
        public Task<Kooch.Api.Dtos.Wallet.WalletWithdrawalResponse> Withdraw(decimal amount) =>
            Service.CreateWithdrawalAsync(1, "IRR", amount, Guid.NewGuid().ToString());
        public Task<Kooch.Api.Dtos.Wallet.WalletBalanceResponse> Balance() => Service.GetBalanceAsync(1, "IRR");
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
            builder.Entity<WalletAccount>().Property(a => a.RowVersion).ValueGeneratedNever();
        }
    }
}
