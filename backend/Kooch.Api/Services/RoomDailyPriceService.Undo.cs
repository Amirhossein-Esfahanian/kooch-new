using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Kooch.Api.Services;

public partial class RoomDailyPriceService
{
    private sealed record StoredPricingOperation(int Version, Guid OperationId, int ActorUserId, int PropertyId,
        string Kind, int OperationCellCount, int OperationRoomTypeCount, string RevisionKind, IReadOnlyList<StoredPricingCell> Cells);
    private sealed record StoredPricingCell(int RoomTypeId, DateOnly Date, PricingGuestType GuestType,
        bool PreviousRecordExists, PricingRecordSnapshot? Before, PricingRecordSnapshot After,
        int? PreviousRoomAuditId, Guid RevisionOperationId);
    private sealed record PricingSourcePart(AuditLog Audit, StoredPricingOperation Operation);
    private sealed record PricingUndoRevision(int RoomTypeId, DateOnly Date, PricingGuestType GuestType,
        PricingRecordSnapshot SupersededRecord, PricingRecordSnapshot? RestoredRecord);
    private sealed record PricingUndoSnapshot(int Version, Guid UndoOperationId, Guid OriginalOperationId,
        int OriginalAuditId, IReadOnlyList<PricingUndoRevision> Cells);
    private sealed record PricingRevision(int AuditId, Guid OperationId, PricingRecordSnapshot? Before, PricingRecordSnapshot? After);
    private sealed record PricingUndoState(PricingUndoPreview Preview,
        IReadOnlyDictionary<(int, DateOnly, PricingGuestType), RoomDailyPrice> Rows,
        IReadOnlyDictionary<int, string> RoomNames);

    public async Task<PricingUndoPreview> PreviewPricingUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, CancellationToken cancellationToken = default)
    {
        var source = await LoadPricingUndoSourceAsync(userId, role, propertyId, operationId, cancellationToken);
        await using var transaction = await InventoryWriteScope.BeginAsync(dbContext, cancellationToken);
        var state = await ReadPricingUndoStateAsync(userId, propertyId, source, cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return state.Preview;
    }

    public async Task<PricingUndoResult> ApplyPricingUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, PricingUndoRequest request, CancellationToken cancellationToken = default)
    {
        if (request.ReviewHash is not { Length: 64 } || !request.ReviewHash.All(Uri.IsHexDigit))
            throw new ArgumentException("شناسهٔ بررسی بازگردانی معتبر نیست.");
        var source = await LoadPricingUndoSourceAsync(userId, role, propertyId, operationId, cancellationToken);
        if (dbContext.Database.CurrentTransaction is not null)
            throw new InvalidOperationException("بازگردانی باید در تراکنش مستقل اجرا شود.");
        await using var transaction = await InventoryWriteScope.BeginAsync(dbContext, cancellationToken);
        var state = await ReadPricingUndoStateAsync(userId, propertyId, source, cancellationToken);
        if (!state.Preview.CanUndo) throw new PricingUndoConflictException(state.Preview);
        if (!string.Equals(request.ReviewHash, state.Preview.ReviewHash, StringComparison.Ordinal))
            throw new PricingUndoConflictException(state.Preview, stale: true);

        var oldAudits = dbContext.ChangeTracker.Entries<AuditLog>().Select(entry => entry.Entity).ToHashSet();
        var oldHistory = dbContext.ChangeTracker.Entries<RoomDailyPriceHistory>().Select(entry => entry.Entity).ToHashSet();
        try
        {
            return await PersistPricingUndoAsync(userId, propertyId, operationId, source, state, transaction!, cancellationToken);
        }
        catch
        {
            // A caller catching persistence failure must not later save an orphaned compensation.
            foreach (var entry in dbContext.ChangeTracker.Entries<AuditLog>().Where(entry => !oldAudits.Contains(entry.Entity)).ToArray())
                entry.State = EntityState.Detached;
            foreach (var entry in dbContext.ChangeTracker.Entries<RoomDailyPriceHistory>().Where(entry => !oldHistory.Contains(entry.Entity)).ToArray())
                entry.State = EntityState.Detached;
            foreach (var cell in source.SelectMany(part => part.Operation.Cells))
                dbContext.Entry(state.Rows[(cell.RoomTypeId, cell.Date, cell.GuestType)]).State = EntityState.Detached;
            throw;
        }
    }

    private async Task<PricingUndoResult> PersistPricingUndoAsync(int userId, int propertyId, Guid operationId,
        PricingSourcePart[] source, PricingUndoState state, IDbContextTransaction transaction, CancellationToken cancellationToken)
    {
        var cells = source.SelectMany(part => part.Operation.Cells).ToArray();
        foreach (var cell in cells)
        {
            var row = state.Rows[(cell.RoomTypeId, cell.Date, cell.GuestType)];
            TrackPricingRecord(row);
            if (cell.Before is null) dbContext.RoomDailyPrices.Remove(row);
            else row.BasePrice = cell.Before.BasePrice;
        }
        await dbContext.SaveChangesAsync(cancellationToken);
        var history = BuildHistory(propertyId, userId, cells.Select(cell => new PriceHistoryChange(cell.RoomTypeId,
            cell.Date, cell.GuestType, cell.After.BasePrice, cell.Before?.BasePrice ?? 0))
            .Where(change => change.OldBasePrice != change.NewBasePrice).ToArray()).ToList();
        dbContext.RoomDailyPriceHistory.AddRange(history);
        var existingLogs = dbContext.ChangeTracker.Entries<AuditLog>().Select(entry => entry.Entity).ToHashSet();
        auditLogService.RecordPriceChanges(userId, propertyId, history, state.RoomNames);
        var logs = dbContext.ChangeTracker.Entries<AuditLog>().Where(entry => entry.State == EntityState.Added &&
            !existingLogs.Contains(entry.Entity)).Select(entry => entry.Entity).ToArray();
        var undoId = Guid.NewGuid();
        foreach (var part in source)
        {
            var roomId = part.Audit.EntityId!.Value;
            var log = logs.SingleOrDefault(log => log.EntityId == roomId);
            if (log is null)
            {
                log = new AuditLog { UserId = userId, PropertyId = propertyId, Action = AuditAction.PriceChanged,
                    EntityType = "RoomDailyPrice", EntityId = roomId, EntityName = state.RoomNames[roomId],
                    Description = "Room daily prices changed.", NewValuesJson = JsonSerializer.Serialize(new
                    {
                        ChangedCellCount = 0, RoomTypeCount = 1, GuestType = part.Operation.Cells[0].GuestType.ToString(),
                        From = part.Operation.Cells.Min(cell => cell.Date), To = part.Operation.Cells.Max(cell => cell.Date)
                    }) };
                dbContext.AuditLogs.Add(log);
            }
            var snapshot = new PricingUndoSnapshot(1, undoId, operationId, part.Audit.Id,
                part.Operation.Cells.Select(cell => new PricingUndoRevision(cell.RoomTypeId, cell.Date, cell.GuestType,
                    cell.After, cell.Before)).ToArray());
            var json = JsonNode.Parse(log.NewValuesJson!)!.AsObject();
            json["PricingUndo"] = JsonSerializer.SerializeToNode(snapshot);
            log.NewValuesJson = json.ToJsonString();
        }
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new(operationId, undoId);
    }

    private async Task<PricingSourcePart[]> LoadPricingUndoSourceAsync(int userId, UserRole role, int propertyId,
        Guid operationId, CancellationToken ct)
    {
        await EnsureCanManageAsync(userId, role, propertyId, ct);
        if (!dbContext.Database.IsSqlServer())
            throw new InvalidOperationException("بازگردانی ایمن قیمت به تراکنش و سابقهٔ نسخه‌های SQL Server نیاز دارد.");
        // Resolve immutable source before acquiring RoomTypes locks; skip concurrent uncommitted audit inserts.
        var text = operationId.ToString();
        var logs = await dbContext.AuditLogs.FromSqlRaw("SELECT * FROM AuditLogs WITH (READPAST, READCOMMITTEDLOCK)")
            .AsNoTracking().Where(log => log.PropertyId == propertyId && log.Action == AuditAction.PriceChanged &&
                log.EntityType == "RoomDailyPrice" && log.NewValuesJson != null && log.NewValuesJson.Contains(text)).ToArrayAsync(ct);
        var source = logs.Select(log => new { Log = log, Operation = ReadPricingMetadata<StoredPricingOperation>(log, "PricingOperation") })
            .Where(item => item.Operation?.OperationId == operationId)
            .Select(item => new PricingSourcePart(item.Log, item.Operation!)).OrderBy(part => part.Audit.EntityId).ToArray();
        if (source.Length == 0) throw new KeyNotFoundException("عملیات قیمت در این اقامتگاه یافت نشد.");
        if (source.Any(part => part.Audit.UserId != userId || part.Operation.ActorUserId != userId))
            throw new UnauthorizedAccessException("فقط ثبت‌کنندهٔ عملیات می‌تواند آن را بازگرداند.");
        var cells = source.SelectMany(part => part.Operation.Cells ?? []).ToArray();
        if (source.Any(part => !ValidPricingPart(part) || part.Operation.PropertyId != propertyId ||
                part.Operation.OperationCellCount != cells.Length || part.Operation.OperationRoomTypeCount != source.Length) ||
            source.DistinctBy(part => part.Audit.EntityId).Count() != source.Length ||
            cells.DistinctBy(cell => (cell.RoomTypeId, cell.Date, cell.GuestType)).Count() != cells.Length)
            throw new InvalidOperationException("سابقهٔ کامل و معتبر عملیات قیمت برای بازگردانی موجود نیست.");
        return source;
    }

    private static bool ValidPricingPart(PricingSourcePart part) => part.Operation.Version == 1 &&
        part.Operation.Kind is "BulkUpdate" or "Copy" && part.Operation.RevisionKind == "AppendOnlyAudit" &&
        part.Operation.Cells is { Count: > 0 } && part.Operation.Cells.All(cell =>
            cell.RoomTypeId == part.Audit.EntityId && cell.RevisionOperationId == part.Operation.OperationId &&
            cell.PreviousRecordExists == (cell.Before is not null) && Enum.IsDefined(cell.GuestType) &&
            cell.After is { Id: > 0, BasePrice: >= 0 } &&
            (cell.Before is null || cell.Before.Id == cell.After.Id && cell.Before.BasePrice >= 0) &&
            cell.PreviousRoomAuditId.GetValueOrDefault() < part.Audit.Id);

    private static T? ReadPricingMetadata<T>(AuditLog log, string name)
    {
        if (log.NewValuesJson is null) return default;
        try
        {
            using var json = JsonDocument.Parse(log.NewValuesJson);
            return json.RootElement.TryGetProperty(name, out var value) ? value.Deserialize<T>() : default;
        }
        catch (JsonException) { return default; } // Unknown historical metadata cannot authorize restoration.
    }

    private async Task<PricingUndoState> ReadPricingUndoStateAsync(int userId, int propertyId,
        PricingSourcePart[] source, CancellationToken ct)
    {
        var cells = source.SelectMany(part => part.Operation.Cells).ToArray();
        var ids = cells.Select(cell => cell.RoomTypeId).Distinct().Order().ToArray();
        var roomNames = await LockPricingRoomsAsync(ids, propertyId, ct);
        var dates = cells.Select(cell => cell.Date).Distinct().ToArray();
        var rows = await dbContext.RoomDailyPrices.AsNoTracking().Where(row => ids.Contains(row.RoomTypeId) && dates.Contains(row.Date))
            .ToDictionaryAsync(row => (row.RoomTypeId, row.Date, row.GuestType), ct);
        var firstAudit = source.Min(part => part.Audit.Id);
        // Ordered room locks serialize every supported pricing writer; avoid Serializable audit-range lock inversion.
        var laterLogs = await dbContext.AuditLogs.FromSqlRaw("SELECT * FROM AuditLogs WITH (READCOMMITTEDLOCK)")
            .AsNoTracking().Where(log => log.PropertyId == propertyId && log.Id > firstAudit &&
                log.Action == AuditAction.PriceChanged && log.EntityType == "RoomDailyPrice" &&
                log.EntityId.HasValue && ids.Contains(log.EntityId.Value)).OrderBy(log => log.Id).ToArrayAsync(ct);
        var evidence = laterLogs.Select(log => new { Log = log,
            Operation = ReadPricingMetadata<StoredPricingOperation>(log, "PricingOperation"),
            Undo = ReadPricingMetadata<PricingUndoSnapshot>(log, "PricingUndo") }).ToArray();
        var conflicts = new List<PricingUndoConflict>();
        var (minimum, maximum) = await GetPriceBoundsAsync(ct);
        foreach (var part in source)
        foreach (var cell in part.Operation.Cells)
        {
            void Conflict(string code, string message) => conflicts.Add(new(code, message, cell.RoomTypeId, cell.Date, cell.GuestType));
            if (cell.Date < DateOnly.FromDateTime(DateTime.UtcNow)) Conflict("PastDate", PastPriceDateMessage);
            if (cell.Before is not null && (cell.Before.BasePrice < minimum || cell.Before.BasePrice > maximum))
                Conflict("PriceBoundsChanged", "قیمت قبلی با حدود مجاز فعلی قیمت سازگار نیست.");
            var revisions = new List<PricingRevision> { new(part.Audit.Id, part.Operation.OperationId, cell.Before, cell.After) };
            var valid = true;
            foreach (var item in evidence.Where(item => item.Log.EntityId == cell.RoomTypeId && item.Log.Id > part.Audit.Id))
            {
                var log = item.Log;
                var undo = item.Undo;
                if (undo is not null)
                {
                    if (undo.OriginalOperationId == part.Operation.OperationId)
                        Conflict("AlreadyUndone", "این عملیات قبلاً بازگردانی شده است.");
                    if (undo.Version != 1 || undo.Cells is not { Count: > 0 }) { valid = false; break; }
                    var matches = undo.Cells.Where(item => item.RoomTypeId == cell.RoomTypeId && item.Date == cell.Date && item.GuestType == cell.GuestType).ToArray();
                    if (matches.Length == 0) continue;
                    var top = revisions.LastOrDefault();
                    if (matches.Length != 1 || top is null || undo.OriginalAuditId != top.AuditId ||
                        undo.OriginalOperationId != top.OperationId || matches[0].SupersededRecord != top.After || matches[0].RestoredRecord != top.Before)
                    { valid = false; break; }
                    revisions.RemoveAt(revisions.Count - 1);
                }
                else
                {
                    var operation = item.Operation;
                    if (operation is null || !ValidPricingPart(new(log, operation))) { valid = false; break; }
                    var matches = operation.Cells.Where(item => item.Date == cell.Date && item.GuestType == cell.GuestType).ToArray();
                    if (matches.Length == 0) continue;
                    if (matches.Length != 1 || revisions.LastOrDefault()?.After != matches[0].Before)
                    { valid = false; break; }
                    revisions.Add(new(log.Id, operation.OperationId, matches[0].Before, matches[0].After));
                }
            }
            rows.TryGetValue((cell.RoomTypeId, cell.Date, cell.GuestType), out var row);
            if (!valid || revisions.Count != 1 || revisions[0].AuditId != part.Audit.Id || row is null ||
                PricingRecordSnapshot.From(row) != cell.After)
                Conflict("PricingChanged", "قیمت یا سابقهٔ نسخه‌های این خانه پس از عملیات تغییر کرده است.");
        }
        var previewCells = cells.Select(cell => new PricingUndoCell(cell.RoomTypeId, cell.Date, cell.GuestType,
            cell.Before is not null, cell.Before?.BasePrice)).ToArray();
        var hash = conflicts.Count > 0 ? null : Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Purpose = "PricingUndoV1", Actor = userId, Property = propertyId,
            Sources = source.Select(part => new { part.Audit.Id, part.Operation }),
            Current = cells.Select(cell => PricingRecordSnapshot.From(rows[(cell.RoomTypeId, cell.Date, cell.GuestType)])),
            Revisions = laterLogs.Select(log => log.Id), Minimum = minimum, Maximum = maximum
        })));
        return new(new(source[0].Operation.OperationId, propertyId, conflicts.Count == 0, previewCells, conflicts, hash), rows, roomNames);
    }
}
