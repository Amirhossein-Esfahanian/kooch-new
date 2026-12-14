using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class AvailabilityService
{
    private sealed record StoredInventoryOperation(int Version, Guid OperationId, int ActorUserId, int PropertyId,
        IReadOnlyList<StoredInventoryCell> Cells);
    private sealed record StoredInventoryCell(int RoomTypeId, DateOnly Date, bool PreviousRecordExists,
        InventoryRecordSnapshot? Before, InventoryRecordSnapshot After, int PhysicalCapacity, InventoryMode InventoryMode,
        int ClaimedCapacity, IReadOnlyList<InventoryClaimSnapshot> Claims, bool BeforeViolatesInventoryInvariants,
        byte[] PostWriteRowVersion, bool HasDatabaseRowVersion);
    private sealed record UndoCellRevision(int RoomTypeId, DateOnly Date, InventoryRecordSnapshot SupersededRecord,
        InventoryRecordSnapshot? RestoredRecord, byte[]? RestoredFromRowVersion);
    private sealed record InventoryUndoSnapshot(int Version, Guid UndoOperationId, Guid OriginalOperationId,
        int OriginalAuditId, IReadOnlyList<UndoCellRevision> Cells);
    private sealed record UndoSource(AuditLog Audit, StoredInventoryOperation Operation);
    private sealed record UndoState(InventoryUndoPreview Preview, IReadOnlyList<StoredInventoryCell> Cells,
        IReadOnlyDictionary<(int, DateOnly), Availability> Rows);

    public async Task<InventoryUndoPreview> PreviewInventoryUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, CancellationToken cancellationToken = default)
    {
        var source = await LoadUndoSourceAsync(userId, role, propertyId, operationId, cancellationToken);
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var state = await ReadUndoStateAsync(userId, propertyId, source, cancellationToken);
        if (transaction is not null) await transaction.CommitAsync(cancellationToken);
        return state.Preview;
    }

    public async Task<InventoryUndoResult> ApplyInventoryUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, InventoryUndoRequest request, CancellationToken cancellationToken = default)
    {
        if (request.ReviewHash is not { Length: 64 } || !request.ReviewHash.All(Uri.IsHexDigit))
            throw new ArgumentException("شناسهٔ بررسی بازگردانی معتبر نیست.");
        var source = await LoadUndoSourceAsync(userId, role, propertyId, operationId, cancellationToken);
        // The new endpoint publishes success only for its own committed transaction.
        if (dbContext.Database.CurrentTransaction is not null)
            throw new InvalidOperationException("بازگردانی باید در تراکنش مستقل اجرا شود.");
        await using var transaction = await BeginInventoryTransactionAsync(cancellationToken);
        var state = await ReadUndoStateAsync(userId, propertyId, source, cancellationToken);
        if (!state.Preview.CanUndo) throw new InventoryUndoConflictException(state.Preview);
        if (!string.Equals(request.ReviewHash, state.Preview.ReviewHash, StringComparison.Ordinal))
            throw new InventoryUndoConflictException(state.Preview, stale: true);

        var superseded = state.Rows.ToDictionary(item => item.Key, item => InventoryRecordSnapshot.From(item.Value));
        foreach (var cell in state.Cells)
        {
            var stored = state.Rows[(cell.RoomTypeId, cell.Date)];
            // Replace any earlier tracked copy only after all cells have passed validation.
            var tracked = dbContext.Availabilities.Local.SingleOrDefault(row => row.Id == stored.Id);
            if (tracked is not null) dbContext.Entry(tracked).State = EntityState.Detached;
            dbContext.Attach(stored);
            if (cell.Before is null) dbContext.Availabilities.Remove(stored);
            else
            {
                stored.AvailableCount = cell.Before.AvailableCount;
                stored.Status = cell.Before.Status;
                stored.IsClosed = cell.Before.IsClosed;
                stored.MinNightsOverride = cell.Before.MinNightsOverride;
            }
        }
        await dbContext.SaveChangesAsync(cancellationToken);
        var ids = state.Cells.Select(cell => cell.RoomTypeId).Distinct().ToArray();
        var firstDate = state.Cells.Min(cell => cell.Date);
        var lastDate = state.Cells.Max(cell => cell.Date);
        var restored = await dbContext.Availabilities.AsNoTracking().Where(row => ids.Contains(row.RoomTypeId) &&
            row.Date >= firstDate && row.Date <= lastDate).ToDictionaryAsync(row => (row.RoomTypeId, row.Date), cancellationToken);
        var undoId = Guid.NewGuid();
        var snapshot = new InventoryUndoSnapshot(1, undoId, operationId, source.Audit.Id,
            state.Cells.Select(cell => new UndoCellRevision(cell.RoomTypeId, cell.Date,
                superseded[(cell.RoomTypeId, cell.Date)],
                restored.TryGetValue((cell.RoomTypeId, cell.Date), out var row) ? InventoryRecordSnapshot.From(row) : null,
                cell.Before?.RowVersion)).ToArray());
        dbContext.AuditLogs.Add(new AuditLog { UserId = userId, PropertyId = propertyId,
            Action = AuditAction.InventoryChanged, EntityType = nameof(Availability),
            Description = "Room availability changed.",
            PreviousValuesJson = JsonSerializer.Serialize(new { InventoryUndoSource = operationId }),
            NewValuesJson = JsonSerializer.Serialize(new { InventoryUndo = snapshot }) });
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction!.CommitAsync(cancellationToken);
        return new(operationId, undoId);
    }

    private async Task<UndoSource> LoadUndoSourceAsync(int userId, UserRole role, int propertyId,
        Guid operationId, CancellationToken ct)
    {
        await EnsureCanManagePropertyAsync(userId, role, propertyId, ct);
        if (!dbContext.Database.IsSqlServer())
            throw new InvalidOperationException("بازگردانی ایمن به نسخه‌گذاری SQL Server نیاز دارد.");
        // Read immutable provenance BEFORE taking Serializable locks (avoid audit-range/RoomType lock inversion).
        var text = operationId.ToString();
        // Skip another operation's uncommitted audit inserts; the requested original is already committed.
        var candidates = await dbContext.AuditLogs.FromSqlRaw("SELECT * FROM AuditLogs WITH (READPAST, READCOMMITTEDLOCK)")
            .AsNoTracking().Where(log => log.PropertyId == propertyId &&
            log.Action == AuditAction.InventoryChanged && log.EntityType == nameof(Availability) &&
            log.NewValuesJson != null && log.NewValuesJson.Contains(text)).ToListAsync(ct);
        foreach (var log in candidates)
        {
            var operation = ReadAuditMetadata<StoredInventoryOperation>(log, "InventoryOperation");
            if (operation?.OperationId != operationId) continue;
            if (log.UserId != userId || operation.ActorUserId != userId)
                throw new UnauthorizedAccessException("فقط ثبت‌کنندهٔ عملیات می‌تواند آن را بازگرداند.");
            if (operation.Version != 1 || operation.PropertyId != propertyId || operation.Cells is not { Count: > 0 } ||
                operation.Cells.DistinctBy(cell => (cell.RoomTypeId, cell.Date)).Count() != operation.Cells.Count)
                throw new InvalidOperationException("اطلاعات ثبت‌شده برای بازگردانی معتبر نیست.");
            return new(log, operation);
        }
        throw new KeyNotFoundException("عملیات موجودی در این اقامتگاه یافت نشد.");
    }

    private static T? ReadAuditMetadata<T>(AuditLog log, string name)
    {
        if (log.NewValuesJson is null) return default;
        using var json = JsonDocument.Parse(log.NewValuesJson);
        return json.RootElement.TryGetProperty(name, out var value) ? value.Deserialize<T>() : default;
    }

    private async Task<UndoState> ReadUndoStateAsync(int userId, int propertyId, UndoSource source, CancellationToken ct)
    {
        var operation = source.Operation;
        var cells = operation.Cells.Where(cell => !SameInventoryValues(cell.Before, cell.After)).ToArray();
        var ids = operation.Cells.Select(cell => cell.RoomTypeId).Distinct().Order().ToArray();
        var types = await InventoryWriteScope.LockAsync(dbContext, ids, propertyId, ct);
        var from = operation.Cells.Min(cell => cell.Date);
        var to = operation.Cells.Max(cell => cell.Date);
        var rows = await dbContext.Availabilities.AsNoTracking().Where(row => ids.Contains(row.RoomTypeId) &&
            row.Date >= from && row.Date <= to).ToDictionaryAsync(row => (row.RoomTypeId, row.Date), ct);
        var nights = await GetEffectiveNightsAsync(ids, from, to, ct);
        var originalClaimIds = operation.Cells.SelectMany(cell => cell.Claims).Select(claim => claim.ReservationId).Distinct().ToArray();
        // Include ended/soft-deleted reservations: a transient claim must not disappear from concurrency checks.
        // Stay coordinates are immutable in the supported reservation editing contract.
        var reservations = await dbContext.Reservations.IgnoreQueryFilters().AsNoTracking()
            .Where(row => ids.Contains(row.RoomTypeId) && row.CheckInDate <= to && row.CheckOutDate > from || originalClaimIds.Contains(row.Id))
            .Select(row => new { row.Id, row.RoomTypeId, row.CheckInDate, row.CheckOutDate, row.RowVersion, row.IsDeleted })
            .OrderBy(row => row.Id).ToArrayAsync(ct);
        // The held RoomTypes locks serialize relevant capacity edits and other Undos. Read committed audit
        // provenance avoids taking property-wide Serializable range locks against unrelated calendar writes.
        var auditQuery = dbContext.AuditLogs.FromSqlRaw("SELECT * FROM AuditLogs WITH (READCOMMITTEDLOCK)").AsNoTracking();
        var physicalLogs = await auditQuery.Where(log => log.PropertyId == propertyId && log.Id > source.Audit.Id &&
            log.Action == AuditAction.RoomCapacityChanged && log.EntityType == nameof(RoomType) &&
            log.EntityId.HasValue && ids.Contains(log.EntityId.Value)).ToListAsync(ct);
        var undoLogs = await auditQuery.Where(log => log.PropertyId == propertyId && log.Id > source.Audit.Id &&
            log.Action == AuditAction.InventoryChanged && log.EntityType == nameof(Availability) &&
            log.NewValuesJson != null && log.NewValuesJson.Contains("InventoryUndo")).ToListAsync(ct);
        var undos = undoLogs.Select(log => new { log.Id, Snapshot = ReadAuditMetadata<InventoryUndoSnapshot>(log, "InventoryUndo") })
            .Where(item => item.Snapshot is { Version: 1 }).ToArray();
        var conflicts = new List<InventoryUndoConflict>();
        void Conflict(string code, string message, StoredInventoryCell? cell = null) =>
            conflicts.Add(new(code, message, cell?.RoomTypeId, cell?.Date));
        if (undos.Any(item => item.Snapshot!.OriginalOperationId == operation.OperationId))
            Conflict("AlreadyUndone", "این عملیات قبلاً بازگردانی شده است.");
        if (cells.Length == 0) Conflict("NoChanges", "این عملیات تغییر قابل بازگردانی ندارد.");
        foreach (var cell in cells)
        {
            var type = types[cell.RoomTypeId];
            var night = nights[(cell.RoomTypeId, cell.Date)];
            rows.TryGetValue((cell.RoomTypeId, cell.Date), out var row);
            if (!cell.HasDatabaseRowVersion || cell.PostWriteRowVersion is not { Length: 8 } ||
                cell.PreviousRecordExists != (cell.Before is not null))
                Conflict("UnverifiableSnapshot", "نسخهٔ معتبر موجودی برای بازگردانی ثبت نشده است.", cell);
            if (cell.BeforeViolatesInventoryInvariants || cell.Before is { AvailableCount: < 0 } ||
                cell.Before is not null && (cell.Before.AvailableCount < cell.ClaimedCapacity || cell.Before.AvailableCount > cell.PhysicalCapacity))
                Conflict("InconsistentHistoricalState", "وضعیت ناسازگار قبلی قابل بازگردانی نیست.", cell);
            if (!type.IsActive || type.TotalInventory != cell.PhysicalCapacity || type.InventoryMode != cell.InventoryMode ||
                physicalLogs.Any(log => log.EntityId == cell.RoomTypeId &&
                    ChangedPhysicalCapacity(log)))
                Conflict("PhysicalCapacityChanged", "ظرفیت فیزیکی اتاق پس از عملیات تغییر کرده است.", cell);
            if (row is null || row.Id != cell.After.Id || !SameInventoryValues(cell.After, InventoryRecordSnapshot.From(row)) ||
                !ProvenInventoryRevision(cell.PostWriteRowVersion, row.RowVersion, row.Id, cell, undos.Select(item => item.Snapshot!)))
                Conflict("InventoryChanged", "این خانه پس از عملیات ویرایش شده است.", cell);
            var relevant = reservations.Where(reservation => reservation.RoomTypeId == cell.RoomTypeId &&
                reservation.CheckInDate <= cell.Date && reservation.CheckOutDate > cell.Date).ToArray();
            if (cell.PostWriteRowVersion is not { Length: 8 } || relevant.Any(reservation => reservation.RowVersion.Length != 8 ||
                    reservation.RowVersion.AsSpan().SequenceCompareTo(cell.PostWriteRowVersion) > 0) ||
                cell.Claims.Any(claim => !reservations.Any(reservation => reservation.Id == claim.ReservationId &&
                    !reservation.IsDeleted && reservation.RowVersion.SequenceEqual(claim.RowVersion))))
                Conflict("ReservationClaimsChanged", "رزروهای مرتبط پس از عملیات تغییر کرده‌اند.", cell);
            if (cell.Before is null && relevant.Length > 0)
                Conflict("UnsafeRecordDeletion", "رکورد موجودی دارای رزرو مرتبط را نمی‌توان حذف کرد.", cell);
            if (night.ClaimedCapacity > type.TotalInventory || cell.Before is not null &&
                (cell.Before.AvailableCount < night.ClaimedCapacity || cell.Before.AvailableCount > type.TotalInventory))
                Conflict("InventoryInvariantViolation", "بازگردانی با تعهدات یا سقف موجودی فعلی سازگار نیست.", cell);
            if (cell.Before is not null && (cell.Before.Price != cell.After.Price || cell.Before.OriginalPrice != cell.After.OriginalPrice))
                Conflict("MixedPriceOperation", "عملیات شامل تغییر قیمت است و از بازگردانی موجودی پشتیبانی نمی‌شود.", cell);
        }
        var previewCells = cells.Select(cell => new InventoryUndoCell(cell.RoomTypeId, cell.Date,
            cell.Before is not null, cell.Before?.AvailableCount, cell.Before?.Status, cell.Before?.IsClosed)).ToArray();
        var hash = conflicts.Count > 0 ? null : Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Purpose = "InventoryUndoV1", Actor = userId, Property = propertyId, Source = source.Audit.Id,
            operation.OperationId, Cells = cells, Current = cells.Select(cell => InventoryRecordSnapshot.From(rows[(cell.RoomTypeId, cell.Date)])),
            Reservations = reservations, UndoAuditIds = undos.Select(item => item.Id).Order().ToArray()
        })));
        return new(new(operation.OperationId, propertyId, conflicts.Count == 0, previewCells, conflicts, hash), cells, rows);
    }

    private static bool SameInventoryValues(InventoryRecordSnapshot? left, InventoryRecordSnapshot right) => left is not null &&
        left.Id == right.Id && left.AvailableCount == right.AvailableCount && left.Status == right.Status &&
        left.IsClosed == right.IsClosed && left.MinNightsOverride == right.MinNightsOverride &&
        left.Price == right.Price && left.OriginalPrice == right.OriginalPrice;

    private static bool ChangedPhysicalCapacity(AuditLog log)
    {
        if (log.NewValuesJson is null) return true;
        using var json = JsonDocument.Parse(log.NewValuesJson);
        return json.RootElement.TryGetProperty("TotalInventory", out _);
    }

    private static bool ProvenInventoryRevision(byte[] expected, byte[] actual, int recordId, StoredInventoryCell cell,
        IEnumerable<InventoryUndoSnapshot> undos)
    {
        var current = actual;
        var seen = new HashSet<string>();
        var revisions = undos.SelectMany(undo => undo.Cells).Where(revision => revision.RoomTypeId == cell.RoomTypeId &&
            revision.Date == cell.Date && revision.RestoredRecord?.Id == recordId).ToArray();
        while (seen.Add(Convert.ToBase64String(current)))
        {
            if (current.SequenceEqual(expected)) return true;
            var proof = revisions.SingleOrDefault(revision => revision.RestoredRecord!.RowVersion is { Length: 8 } version && version.SequenceEqual(current));
            if (proof?.RestoredFromRowVersion is not { Length: 8 } previous || current.AsSpan().SequenceCompareTo(previous) <= 0) return false;
            current = previous;
        }
        return false;
    }
}
