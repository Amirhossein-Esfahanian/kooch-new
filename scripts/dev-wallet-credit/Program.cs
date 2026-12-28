using System.Data;
using System.Globalization;
using Kooch.Api.Data;
using Kooch.Api.Entities;
using Kooch.Api.Services.Wallet;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

#if !DEBUG
#error This manual Development tool must not be built for Release.
#endif

if (args.Length == 0 || args.SequenceEqual(new[] { "--help" }))
{
    Console.WriteLine("Development only; preview by default. Run from E:\\React\\kooch.");
    Console.WriteLine("--user-id N --cash AMOUNT --promo AMOUNT --currency IRR --unit-label LABEL --server SERVER --database DATABASE");
    Console.WriteLine("To write, also supply: --apply --confirm-user-id N --confirm-units raw-session-amounts");
    return 0;
}

try
{
    var values = new Dictionary<string, string>(StringComparer.Ordinal);
    var apply = false;
    var allowed = new HashSet<string> { "--user-id", "--cash", "--promo", "--currency", "--unit-label", "--server", "--database", "--confirm-user-id", "--confirm-units" };
    for (var index = 0; index < args.Length; index++)
    {
        var key = args[index];
        if (key == "--apply")
        {
            if (apply) throw new ArgumentException("Duplicate --apply.");
            apply = true;
        }
        else if (!allowed.Contains(key) || ++index >= args.Length || !values.TryAdd(key, args[index]))
            throw new ArgumentException("Unknown, missing or duplicate argument. Use --help.");
    }
    string Required(string key) => values.TryGetValue(key, out var value) && !string.IsNullOrWhiteSpace(value)
        ? value : throw new ArgumentException($"Required argument: {key}");
    decimal Amount(string key)
    {
        if (!decimal.TryParse(Required(key), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount) ||
            amount <= 0 || amount > 9999999999999999.99m || decimal.Round(amount, 2) != amount)
            throw new ArgumentException($"{key}: use positive raw decimal(18,2) units, English digits, no grouping separators.");
        return amount;
    }

    if (!OperatingSystem.IsWindows() ||
        Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT") != "Development" ||
        Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") != "Development")
        throw new InvalidOperationException("Both environment variables must be Development on this Windows workstation.");
    if (!string.Equals(Path.GetFullPath(Environment.CurrentDirectory).TrimEnd('\\'), @"E:\React\kooch", StringComparison.OrdinalIgnoreCase))
        throw new InvalidOperationException("Run only from the canonical E:\\React\\kooch repository.");
    if (!int.TryParse(Required("--user-id"), out var userId) || userId <= 0)
        throw new ArgumentException("Explicit positive test user ID required; there is no default user.");
    if (Required("--currency") != "IRR")
        throw new ArgumentException("This one-time procedure is restricted to the verified IRR test scenario.");
    var cash = Amount("--cash");
    var promo = Amount("--promo");
    var unitLabel = Required("--unit-label");
    var expectedServer = Required("--server");
    var expectedDatabase = Required("--database");
    if (apply && (Required("--confirm-user-id") != userId.ToString(CultureInfo.InvariantCulture) ||
        Required("--confirm-units") != "raw-session-amounts"))
        throw new InvalidOperationException("Explicit user and raw-unit confirmation required.");

    // Reuse design-time configuration, without running Program, migrations, SeedData,
    // hosted services, automatic initialization or an HTTP server.
    Directory.SetCurrentDirectory(Path.Combine(Environment.CurrentDirectory, "backend", "Kooch.Api"));
    await using var context = new KoochDbContextFactory().CreateDbContext([]);
    var connection = (SqlConnection)context.Database.GetDbConnection();
    if (!string.Equals(connection.DataSource, expectedServer, StringComparison.OrdinalIgnoreCase) ||
        !string.Equals(connection.Database, expectedDatabase, StringComparison.OrdinalIgnoreCase))
        throw new InvalidOperationException("Configured database differs from the explicitly approved target.");
    var localServers = new[] { ".", "(local)", "localhost", Environment.MachineName };
    if (!localServers.Contains(connection.DataSource, StringComparer.OrdinalIgnoreCase))
        throw new InvalidOperationException("Only the local default SQL Server instance is permitted.");
    await context.Database.OpenConnectionAsync();
    await using (var identity = connection.CreateCommand())
    {
        identity.CommandText = "SELECT CONVERT(nvarchar(128), SERVERPROPERTY('MachineName'))";
        if (!string.Equals((string?)await identity.ExecuteScalarAsync(), Environment.MachineName, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Connected SQL Server is not on this workstation.");
    }
    var label = await context.SiteSettings.AsNoTracking().Where(setting => setting.Key == "pricing.currencyLabel")
        .Select(setting => setting.Value).SingleAsync();
    if (!string.Equals(label, unitLabel, StringComparison.Ordinal))
        throw new InvalidOperationException("Pricing display label changed; review units before continuing.");
    if (!await context.Users.AsNoTracking().AnyAsync(user => user.Id == userId && user.IsActive))
        throw new InvalidOperationException("Selected active test user was not found. No user is created or substituted.");
    Console.WriteLine($"Target: {connection.DataSource} / {connection.Database}; user ID: {userId}; currency: IRR; display label: {label}");
    Console.WriteLine("Amounts are raw booking/session units. NO rial/toman multiplication or division. Both lots have no expiry.");

    const string reason = "Development-only manual wallet test seed v1; simulated funding, not a real deposit; raw booking/session units.";
    var commands = new[]
    {
        new WalletCreditCommand(userId, "IRR", cash, WalletSourceType.CashReceived,
            SourceReference: $"dev-wallet-credit:v1:{userId}:IRR:cash", Reason: reason),
        new WalletCreditCommand(userId, "IRR", promo, WalletSourceType.PromotionalCredit,
            SourceReference: $"dev-wallet-credit:v1:{userId}:IRR:promo", Reason: reason)
    };

    // SourceReference has no unique constraint. A session-owned application lock
    // coordinates this tool across processes while CreateCreditAsync retains ownership
    // of each Serializable wallet transaction. Never wrap that service in another transaction.
    var locked = false;
    var resource = $"Kooch:DevWalletCredit:v1:{userId}:IRR";
    try
    {
        if (apply)
        {
            await using var acquire = connection.CreateCommand();
            acquire.CommandText = "DECLARE @result int; EXEC @result = sys.sp_getapplock @Resource=@resource, @LockMode='Exclusive', @LockOwner='Session', @LockTimeout=10000; SELECT @result;";
            acquire.Parameters.Add(new SqlParameter("@resource", SqlDbType.NVarChar, 255) { Value = resource });
            if (Convert.ToInt32(await acquire.ExecuteScalarAsync(), CultureInfo.InvariantCulture) < 0)
                throw new InvalidOperationException("Another seed execution holds the lock. No automatic retry.");
            locked = true;
        }

        // Check BOTH intents before the first write, including original credit amounts
        // rather than current spendable balances. Spent/restored funds must never be reseeded.
        var existing = new Dictionary<string, int?>();
        foreach (var command in commands)
            existing[command.SourceReference!] = await VerifyExistingAsync(context, command);
        var wallet = new WalletService(context, TimeProvider.System);
        PrintBalance("Available before", await wallet.GetBalanceAsync(userId, "IRR"));
        foreach (var command in commands)
        {
            var lotId = existing[command.SourceReference!];
            if (!apply || lotId.HasValue)
            {
                Console.WriteLine($"{command.SourceType}: {command.Amount.ToString(CultureInfo.InvariantCulture)}; {(lotId.HasValue ? $"already present, lot {lotId}; skip" : "would create")}");
                continue;
            }
            lotId = await wallet.CreateCreditAsync(command);
            context.ChangeTracker.Clear();
            if (await VerifyExistingAsync(context, command) != lotId)
                throw new InvalidOperationException("Post-credit ledger verification failed. Stop and inspect; do not change seed identifiers.");
            Console.WriteLine($"{command.SourceType}: committed lot {lotId}; ledger verified.");
        }
        PrintBalance("Available after", await wallet.GetBalanceAsync(userId, "IRR"));
        Console.WriteLine(apply ? "Finished. Repeating these same arguments skips existing credits." : "PREVIEW ONLY: no credits or other data were written. Recheck this preview before --apply.");
    }
    finally
    {
        if (locked && connection.State == ConnectionState.Open)
        {
            await using var release = connection.CreateCommand();
            release.CommandText = "EXEC sys.sp_releaseapplock @Resource=@resource, @LockOwner='Session';";
            release.Parameters.Add(new SqlParameter("@resource", SqlDbType.NVarChar, 255) { Value = resource });
            await release.ExecuteNonQueryAsync();
        }
    }
    return 0;
}
catch (Exception error)
{
    // Never print a connection string or a database exception's raw statement.
    Console.Error.WriteLine(error is SqlException sql
        ? $"Database operation failed (SQL error {sql.Number})." : error.Message);
    Console.Error.WriteLine("Stop on conflicts. If a credit committed before interruption, rerun only with the SAME user/amounts; never remove lots or change seed references.");
    return 1;
}

static async Task<int?> VerifyExistingAsync(KoochDbContext context, WalletCreditCommand command)
{
    var lots = await context.WalletLots.IgnoreQueryFilters().AsNoTracking()
        .Include(lot => lot.WalletAccount).Where(lot => lot.SourceReference == command.SourceReference).ToArrayAsync();
    if (lots.Length == 0) return null;
    if (lots.Length != 1) throw new InvalidOperationException("Duplicate seed references detected. Manual inspection required.");
    var lot = lots[0];
    var entries = await context.WalletEntries.IgnoreQueryFilters().AsNoTracking()
        .Where(entry => entry.WalletLotId == lot.Id).OrderBy(entry => entry.Id).ToArrayAsync();
    if (lot.IsDeleted || lot.WalletAccount.IsDeleted || lot.WalletAccount.UserId != command.UserId ||
        lot.WalletAccount.Currency != command.Currency || lot.SourceType != command.SourceType ||
        lot.IsWithdrawable != (command.SourceType == WalletSourceType.CashReceived) ||
        lot.ExpiresAtUtc != command.ExpiresAtUtc || lot.Reason != command.Reason || entries.Length == 0 ||
        entries[0].Direction != WalletEntryDirection.Credit || entries[0].Amount != command.Amount ||
        entries.Any(entry => entry.IsDeleted || entry.WalletAccountId != lot.WalletAccountId || entry.Amount <= 0) ||
        entries.Sum(entry => entry.Direction == WalletEntryDirection.Credit ? entry.Amount : -entry.Amount) < 0)
        throw new InvalidOperationException($"Seed intent/ledger conflict for {command.SourceType}; no further credits will be made.");
    return lot.Id;
}

static void PrintBalance(string title, Kooch.Api.Dtos.Wallet.WalletBalanceResponse balance) =>
    Console.WriteLine($"{title}: {balance.Balance}; withdrawable: {balance.WithdrawableBalance}; promotional: {balance.NonWithdrawableBalance}; {balance.Currency}");
