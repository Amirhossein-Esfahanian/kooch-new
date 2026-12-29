using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Kooch.Api.Authentication;
using Kooch.Api.Controllers;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Filters;
using Kooch.Api.Services;
using Kooch.Api.Services.Wallet;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class WalletReconciliationTests
{
    private const string ApiRoute = "/api/admin/wallet/reconciliation";

    [Fact]
    public void ApiRequiresBothCanonicalAdminAndPaymentsPoliciesAndDisablesCaching()
    {
        var type = typeof(AdminWalletReconciliationController);
        Assert.NotNull(type.GetCustomAttribute<AdminAuthorizeAttribute>());
        Assert.Equal(new PermissionAuthorizeAttribute(PermissionKey.ManagePayments).Policy,
            type.GetCustomAttribute<PermissionAuthorizeAttribute>()!.Policy);
        Assert.Equal(ApiRoute.TrimStart('/'), type.GetCustomAttribute<RouteAttribute>()!.Template);
        var method = type.GetMethod(nameof(AdminWalletReconciliationController.Get))!;
        Assert.NotNull(method.GetCustomAttribute<HttpGetAttribute>());
        Assert.True(method.GetCustomAttribute<ResponseCacheAttribute>()!.NoStore);
        Assert.Equal(typeof(CancellationToken), method.GetParameters().Last().ParameterType);
    }

    [Fact]
    public async Task ApiEnforcesAdminRoleAndCurrentManagePaymentsPermissionBeforeReconciliation()
    {
        using var db = new Database();
        var actors = await ReconciliationApiHost.SeedActorsAsync(db.Context);
        await db.Credit(100);
        await using var host = await StartApi(db);
        foreach (var actor in new ReconciliationApiActor?[] { null, actors.Admin, actors.AllowedAssistant,
                     actors.DeniedAssistant, actors.Owner, actors.Guest, actors.InactiveAssistant })
        {
            db.Guard.Reset();
            host.Authenticate(actor);
            using var response = await host.Client.GetAsync($"{ApiRoute}?userId=1&currency=IRR");
            var allowed = actor == actors.Admin || actor == actors.AllowedAssistant;
            Assert.Equal(actor is null ? HttpStatusCode.Unauthorized : allowed ? HttpStatusCode.OK : HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal(allowed ? 28 : 0, db.Guard.Transactions.Count(t => t is not null));
        }
        host.Client.DefaultRequestHeaders.Authorization = new("Bearer", "invalid-fixture-token");
        using var invalid = await host.Client.GetAsync($"{ApiRoute}?userId=1&currency=IRR");
        Assert.Equal(HttpStatusCode.Unauthorized, invalid.StatusCode);
    }

    [Fact]
    public async Task ApiRejectsMissingInvalidRepeatedAndPrefixedScopesWithoutRunningReconciliation()
    {
        using var db = new Database();
        var actors = await ReconciliationApiHost.SeedActorsAsync(db.Context);
        await using var host = await StartApi(db);
        host.Authenticate(actors.Admin);
        foreach (var query in new[] { "", "?userId=1", "?currency=IRR", "?userId=0&currency=IRR", "?userId=-1&currency=IRR",
                     "?userId=abc&currency=IRR", "?userId=2147483648&currency=IRR", "?userId=1&currency=", "?userId=1&currency=12A",
                     "?userId=1&currency=IRRR", "?userId=1&currency=IRR&currency=USD", "?userId=1&userId=2&currency=IRR",
                     "?userId=1&UserId=2&currency=IRR", "?query.userId=1&query.currency=IRR",
                     "?userId=1&currency=IRR&query.userId=2&query.currency=USD", "?userId=1&currency=IRR&maxRowsPerSet=5000" })
        {
            db.Guard.Reset();
            using var response = await host.Client.GetAsync(ApiRoute + query);
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"{query}: {response.StatusCode}; {await response.Content.ReadAsStringAsync()}");
            Assert.DoesNotContain(db.Guard.Transactions, t => t is not null);
        }
        using var post = await host.Client.PostAsync($"{ApiRoute}?userId=1&currency=IRR", null);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, post.StatusCode);
        using var absent = await host.Client.GetAsync($"{ApiRoute}?userId=99999&currency=IRR");
        Assert.Equal(HttpStatusCode.NotFound, absent.StatusCode);
        var error = await absent.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(error.TryGetProperty("message", out _)); // Existing ApiExceptionFilter contract.
    }

    [Fact]
    public async Task ApiReturnsUnmodifiedSeverityCertaintyCoverageAndExplicitScopeWithoutWrites()
    {
        using var db = new Database();
        var actors = await ReconciliationApiHost.SeedActorsAsync(db.Context);
        await db.Credit(100);
        await db.Service.CreateCreditAsync(new(2, "IRR", 200, WalletSourceType.CashReceived));
        await db.Service.CreateCreditAsync(new(1, "USD", 300, WalletSourceType.CashReceived));
        await db.Corrupt("UPDATE WalletEntries SET Direction = 99 WHERE WalletAccountId = 1");
        var expected = await db.Read();
        await using var host = await StartApi(db);
        host.Authenticate(actors.AllowedAssistant);
        db.Guard.Reset();
        using var response = await host.Client.GetAsync($"{ApiRoute}?userId=1&currency=%20irr%20");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var result = await response.Content.ReadFromJsonAsync<WalletReconciliationResponse>(ReconciliationApiHost.Json);
        Assert.NotNull(result);
        Assert.Equal(JsonSerializer.Serialize(expected, ReconciliationApiHost.Json), JsonSerializer.Serialize(result, ReconciliationApiHost.Json));
        Assert.Equal(1, result.UserId);
        Assert.Equal("IRR", result.Currency);
        var finding = Assert.Single(result.Findings, f => f.Code == "InvalidLedgerDirection");
        Assert.Equal(WalletFindingSeverity.Error, finding.Severity);
        Assert.Equal(WalletFindingCertainty.Confirmed, finding.Certainty);
        Assert.Equal(WalletReconciliationOutcome.Incomplete, result.Outcome);
        Assert.False(result.Coverage.FoundationComplete);
        Assert.Equal(2000, result.Coverage.MaxRowsPerSet);
        Assert.Equal(28, db.Guard.Transactions.Count(t => t is not null));
    }

    [Fact]
    public async Task ApiRejectsAmbiguousAccountsWithTheOriginalIncompleteReport()
    {
        using var db = new Database();
        var actors = await ReconciliationApiHost.SeedActorsAsync(db.Context);
        await db.Credit(10);
        await db.Service.CreateCreditAsync(new(1, "USD", 20, WalletSourceType.CashReceived));
        await db.Corrupt("UPDATE WalletAccounts SET Currency = ' irr ' WHERE Currency = 'USD'");
        await using var host = await StartApi(db);
        host.Authenticate(actors.Admin);
        db.Guard.Reset();
        using var response = await host.Client.GetAsync($"{ApiRoute}?userId=1&currency=IRR");
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("AmbiguousWalletAccount", json.GetProperty("code").GetString());
        var report = json.GetProperty("reconciliation").Deserialize<WalletReconciliationResponse>(ReconciliationApiHost.Json)!;
        Assert.Null(report.WalletAccountId);
        Assert.False(report.Coverage.FoundationComplete);
        Assert.Contains("AmbiguousAccountScope", report.Coverage.TruncatedSets);
        Assert.Contains(report.Findings, f => f.Code == "AmbiguousWalletAccount" && f.Certainty == WalletFindingCertainty.Confirmed);
        Assert.Equal(2, db.Guard.Transactions.Count(t => t is not null));
    }

    [Fact]
    public async Task ApiDoesNotRunReconciliationDuringOrdinaryWalletReads()
    {
        using var db = new Database();
        await db.Credit(100);
        await using var host = await StartApi(db);
        host.Authenticate(new(1, UserRole.Client));
        db.Guard.Reset();
        using var response = await host.Client.GetAsync("/api/account/wallet?currency=IRR");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(json.TryGetProperty("coverage", out _));
        Assert.DoesNotContain(db.Guard.Transactions, t => t is not null);
    }

    [Fact]
    public async Task ApiForwardsCancellationWithoutSavingOrReturningAHealthyReport()
    {
        using var db = new Database();
        await db.Credit(100);
        db.Guard.Reset();
        var controller = new AdminWalletReconciliationController(db.Service)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
        controller.Request.QueryString = new("?userId=1&currency=IRR");
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => controller.Get(new() { UserId = 1, Currency = "IRR" }, cancelled.Token));
    }

    private static Task<ReconciliationApiHost> StartApi(Database db) => ReconciliationApiHost.StartAsync(_ =>
        new TestContext(new DbContextOptionsBuilder<KoochDbContext>().UseSqlite(db.Context.Database.GetDbConnection())
            .AddInterceptors(db.Guard, new NoSave(db.Guard)).Options), db.Clock);
}

public sealed partial class ReservationWalletFundingTests
{
    [Fact]
    public async Task ApiPreservesWalletOnlyFundingCoverageLimitationsAndDoesNotSave()
    {
        using var db = new Database();
        var actors = await ReconciliationApiHost.SeedActorsAsync(db.Context);
        await db.Credit(300);
        await db.Checkout(300);
        Assert.False(await db.Context.Payments.AnyAsync());
        var guard = new WalletReconciliationTests.ReadGuard();
        await using var host = await ReconciliationApiHost.StartAsync(_ =>
            new TestContext(new DbContextOptionsBuilder<KoochDbContext>().UseSqlite(db.Context.Database.GetDbConnection())
                .AddInterceptors(guard, new WalletReconciliationTests.NoSave(guard)).Options), TimeProvider.System);
        host.Authenticate(actors.Admin);
        guard.Reset();
        using var response = await host.Client.GetAsync("/api/admin/wallet/reconciliation?userId=1&currency=IRR");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var report = (await response.Content.ReadFromJsonAsync<WalletReconciliationResponse>(ReconciliationApiHost.Json))!;
        Assert.Empty(report.Findings);
        Assert.Equal(0, report.RawAccountBalance);
        Assert.Equal(WalletReconciliationOutcome.Incomplete, report.Outcome);
        Assert.False(report.Coverage.FoundationComplete);
        Assert.Contains("ConsumedHoldLedgerEntriesHaveNoOperationLink", report.Coverage.Limitations);
        Assert.Equal(28, guard.Isolations.Count(i => i == System.Data.IsolationLevel.Serializable));
    }
}

internal sealed record ReconciliationApiActor(int Id, UserRole Role);
internal sealed record ReconciliationApiActors(ReconciliationApiActor Admin, ReconciliationApiActor AllowedAssistant,
    ReconciliationApiActor DeniedAssistant, ReconciliationApiActor Owner, ReconciliationApiActor Guest, ReconciliationApiActor InactiveAssistant);

// Small, isolated HTTP host: no Program startup, hosted workers, seeding or live DB configuration.
internal sealed class ReconciliationApiHost(WebApplication app, HttpClient client, SecurityKey key) : IAsyncDisposable
{
    internal HttpClient Client => client;
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    internal static async Task<ReconciliationApiHost> StartAsync(Func<IServiceProvider, KoochDbContext> contextFactory, TimeProvider clock)
    {
        var key = new SymmetricSecurityKey(RandomNumberGenerator.GetBytes(64));
        var builder = WebApplication.CreateBuilder();
        builder.Configuration.Sources.Clear();
        builder.Configuration.AddInMemoryCollection();
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel().UseUrls("http://127.0.0.1:0");
        builder.Services.AddControllers(o => o.Filters.Add<ApiExceptionFilter>())
            .AddApplicationPart(typeof(AdminWalletReconciliationController).Assembly)
            .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        builder.Services.AddScoped(contextFactory);
        builder.Services.AddSingleton(clock);
        builder.Services.AddScoped<WalletService>();
        builder.Services.AddScoped<PropertyAccessService>();
        builder.Services.AddScoped<IPropertyAuthorizationService>(sp => sp.GetRequiredService<PropertyAccessService>());
        builder.Services.AddScoped<IPermissionService, PermissionService>();
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
            o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = "isolated-reconciliation", ValidAudience = "isolated-reconciliation",
                IssuerSigningKey = key, ValidateIssuerSigningKey = true, ClockSkew = TimeSpan.Zero
            });
        builder.Services.AddAuthorization(o => o.AddPolicy(AuthorizationPolicies.AdminUsers,
            p => p.RequireRole(nameof(UserRole.SuperAdmin), nameof(UserRole.AdminAssistant))));
        builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
        builder.Services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
        var app = builder.Build();
        try
        {
            app.UseAuthentication();
            app.UseAuthorization();
            app.MapControllers();
            await app.StartAsync();
            var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
            return new(app, new HttpClient { BaseAddress = new Uri(address) }, key);
        }
        catch { await app.DisposeAsync(); throw; }
    }

    internal void Authenticate(ReconciliationApiActor? actor)
    {
        if (actor is null) { client.DefaultRequestHeaders.Authorization = null; return; }
        var jwt = new JwtSecurityToken("isolated-reconciliation", "isolated-reconciliation",
            [new(ClaimTypes.NameIdentifier, actor.Id.ToString()), new(ClaimTypes.Role, actor.Role.ToString())],
            expires: DateTime.UtcNow.AddMinutes(10), signingCredentials: new(key, SecurityAlgorithms.HmacSha256));
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
    }

    internal static async Task<ReconciliationApiActors> SeedActorsAsync(KoochDbContext db)
    {
        var admin = new User { Role = UserRole.SuperAdmin };
        var allowed = new User { Role = UserRole.AdminAssistant };
        var denied = new User { Role = UserRole.AdminAssistant };
        var owner = new User { Role = UserRole.Owner };
        var guest = new User { Role = UserRole.Client };
        var inactive = new User { Role = UserRole.AdminAssistant, IsActive = false };
        db.Users.AddRange(admin, allowed, denied, owner, guest, inactive);
        db.Permissions.Add(new Permission { Key = PermissionKey.ManagePayments, Name = "Manage payments" });
        await db.SaveChangesAsync();
        foreach (var u in new[] { allowed, denied, owner, guest, inactive })
            db.UserPermissions.Add(new UserPermission { UserId = u.Id, PermissionKey = PermissionKey.ManagePayments, IsAllowed = u != denied });
        await db.SaveChangesAsync();
        return new(new(admin.Id, admin.Role), new(allowed.Id, allowed.Role), new(denied.Id, denied.Role),
            new(owner.Id, owner.Role), new(guest.Id, guest.Role), new(inactive.Id, inactive.Role));
    }

    public async ValueTask DisposeAsync() { client.Dispose(); await app.StopAsync(); await app.DisposeAsync(); }
}

public sealed class WalletReconciliationApiSqlServerTests(SqlServerWalletDatabase database) : IClassFixture<SqlServerWalletDatabase>
{
    [SqlServerWalletFact]
    public async Task ApiReadsOneWalletUsingSerializableSqlServerQueriesWithoutWrites()
    {
        await using var seed = database.NewContext();
        Assert.StartsWith("KoochWalletConcurrency_", seed.Database.GetDbConnection().Database);
        var actors = await ReconciliationApiHost.SeedActorsAsync(seed);
        var userId = await database.CreateFundedUserAsync(100);
        await database.WithServiceAsync(s => s.CreateHoldAsync(userId, "IRR", 20, DateTime.UtcNow.AddMinutes(5)));
        await database.WithServiceAsync(s => s.CreateWithdrawalAsync(userId, "IRR", 10, "isolated-reconciliation"));
        var account = await seed.WalletAccounts.AsNoTracking().SingleAsync(a => a.UserId == userId);
        var before = (account.RowVersion.ToArray(), await seed.WalletEntries.CountAsync(), await seed.WalletHolds.CountAsync(),
            await seed.WalletWithdrawalRequests.CountAsync());
        var guard = new WalletReconciliationTests.ReadGuard();
        var connection = seed.Database.GetConnectionString();
        await using var host = await ReconciliationApiHost.StartAsync(_ => new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseSqlServer(connection, sql => sql.CommandTimeout(30)).AddInterceptors(guard, new WalletReconciliationTests.NoSave(guard)).Options), TimeProvider.System);
        host.Authenticate(actors.AllowedAssistant);
        for (var i = 0; i < 2; i++)
        {
            guard.Reset();
            using var response = await host.Client.GetAsync($"/api/admin/wallet/reconciliation?userId={userId}&currency=IRR");
            Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
            var report = (await response.Content.ReadFromJsonAsync<WalletReconciliationResponse>(ReconciliationApiHost.Json))!;
            Assert.Empty(report.Findings);
            Assert.True(report.Coverage.FoundationComplete);
            Assert.Equal(100, report.RawAccountBalance);
            var lot = Assert.Single(report.Lots);
            Assert.Equal(20, lot.ActiveHoldAmount);
            Assert.Equal(10, lot.ReservedWithdrawalAmount);
            Assert.Equal(28, guard.Isolations.Count(v => v == System.Data.IsolationLevel.Serializable));
            Assert.Single(guard.Transactions.Where(t => t is not null).Distinct());
        }
        var after = await seed.WalletAccounts.AsNoTracking().SingleAsync(a => a.Id == account.Id);
        Assert.Equal(before.Item1, after.RowVersion);
        Assert.Equal(before.Item2, await seed.WalletEntries.CountAsync());
        Assert.Equal(before.Item3, await seed.WalletHolds.CountAsync());
        Assert.Equal(before.Item4, await seed.WalletWithdrawalRequests.CountAsync());
    }
}
