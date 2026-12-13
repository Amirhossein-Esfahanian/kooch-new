using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class AvailabilityService
{
    public async Task<InventoryAdjustmentPreview> PreviewInventoryRangeAsync(int userId, UserRole role,
        int propertyId, BulkInventoryRequest request, CancellationToken cancellationToken = default)
    {
        var targets = await ResolveInventoryRangeAsync(userId, role, propertyId, request, cancellationToken);
        return await PreviewInventoryAsync(userId, propertyId, targets, request, cancellationToken);
    }

    public async Task<InventoryAdjustmentPreview> PreviewInventoryCellsAsync(int userId, UserRole role,
        int propertyId, BulkInventoryCellsRequest request, CancellationToken cancellationToken = default)
    {
        var targets = await ResolveInventoryCellsAsync(userId, role, propertyId, request, cancellationToken);
        return await PreviewInventoryAsync(userId, propertyId, targets, request, cancellationToken);
    }

    private async Task<(int RoomTypeId, DateOnly Date)[]> ResolveInventoryRangeAsync(int userId, UserRole role,
        int propertyId, BulkInventoryRequest request, CancellationToken ct)
    {
        ValidateDateRange(request.StartDate, request.EndDate);
        await EnsureCanManagePropertyAsync(userId, role, propertyId, ct);
        var ids = await dbContext.RoomTypes.AsNoTracking().Where(room => room.PropertyId == propertyId && room.IsActive &&
            (!request.RoomTypeId.HasValue || room.Id == request.RoomTypeId.Value)).OrderBy(room => room.Id)
            .Select(room => room.Id).ToArrayAsync(ct);
        if (request.RoomTypeId.HasValue && ids.Length == 0) throw new KeyNotFoundException("Room type not found.");
        return ids.SelectMany(id => InventoryDates(request.StartDate, request.EndDate).Select(date => (id, date))).ToArray();
    }

    private async Task<(int RoomTypeId, DateOnly Date)[]> ResolveInventoryCellsAsync(int userId, UserRole role,
        int propertyId, BulkInventoryCellsRequest request, CancellationToken ct)
    {
        await EnsureCanManagePropertyAsync(userId, role, propertyId, ct);
        if (request.Items.Count == 0) throw new ArgumentException("At least one inventory cell is required.");
        var ids = request.Items.Select(item => item.RoomTypeId).Distinct().ToArray();
        var count = await dbContext.RoomTypes.AsNoTracking().CountAsync(room => room.PropertyId == propertyId &&
            room.IsActive && ids.Contains(room.Id), ct);
        if (count != ids.Length) throw new KeyNotFoundException("One or more room types were not found.");
        return request.Items.Select(item => (item.RoomTypeId, item.Date)).Distinct().ToArray();
    }

    private async Task<InventoryAdjustmentPreview> PreviewInventoryAsync(int userId, int propertyId,
        IReadOnlyList<(int RoomTypeId, DateOnly Date)> targets, BulkInventoryCapacityUpdate request, CancellationToken ct)
    {
        if (!request.RemainingCapacity.HasValue || request.AvailableCount.HasValue ||
            request.ConfirmAdjustedCapacity || request.AdjustmentReviewHash is not null)
            throw new ArgumentException("پیش‌نمایش به مقدار صریح موجودی قابل فروش و بدون تأیید قبلی نیاز دارد.");
        await using var transaction = await BeginInventoryTransactionAsync(ct);
        var plans = await PlanInventoryUpdatesAsync(propertyId, targets, request, AvailabilityStatus.Available, ct, proposeAdjustments: true);
        var preview = BuildAdjustmentPreview(userId, propertyId, request, plans);
        if (transaction is not null) await transaction.CommitAsync(ct);
        return preview;
    }

    private static InventoryAdjustmentPreview BuildAdjustmentPreview(int userId, int propertyId,
        BulkInventoryCapacityUpdate request, IReadOnlyList<InventoryPlan> plans)
    {
        var preview = new InventoryAdjustmentPreview
        {
            PropertyId = propertyId, RequestedRemainingCapacity = request.RemainingCapacity!.Value,
            Items = plans.Select(plan => new InventoryAdjustmentCell(plan.RoomType.Id, plan.Date, plan.RoomType.TotalInventory,
                plan.Night.ConfiguredCapacity, plan.Night.ClaimedCapacity, plan.Night.RemainingCapacity,
                request.RemainingCapacity.Value, plan.MaximumRemainingCapacity,
                plan.ConfiguredCapacity - plan.Night.ClaimedCapacity, plan.ConfiguredCapacity,
                plan.Existing is not null, plan.Night.ConfiguredStatus, plan.Night.IsClosed, plan.Status, plan.IsClosed)).ToArray()
        };
        // Same server-recomputed review-fingerprint convention as manual booking review.
        // This is not authorization: every preview and submission rechecks property access.
        preview.ReviewHash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Purpose = "InventoryAdjustedBulkV1", ActorUserId = userId, PropertyId = propertyId,
            request.RemainingCapacity, request.IsClosed, request.Status, preview.Items
        })));
        return preview;
    }

    private static void ValidateBulkAdjustment(int userId, int propertyId, BulkInventoryCapacityUpdate request,
        IReadOnlyList<InventoryPlan> plans)
    {
        if (request.ConfirmAdjustedCapacity != (request.AdjustmentReviewHash is not null) ||
            request.AdjustmentReviewHash is { Length: not 64 })
            throw new ArgumentException("تأیید صریح و شناسهٔ بررسی موجودی باید با هم ارسال شوند.");
        if (!request.RemainingCapacity.HasValue)
        {
            if (request.ConfirmAdjustedCapacity) throw new ArgumentException("تأیید تعدیل فقط برای موجودی قابل فروش است.");
            return;
        }
        var preview = BuildAdjustmentPreview(userId, propertyId, request, plans);
        if (request.ConfirmAdjustedCapacity)
        {
            if (!string.Equals(request.AdjustmentReviewHash, preview.ReviewHash, StringComparison.Ordinal))
                throw new InventoryAdjustmentConflictException(preview, stale: true);
        }
        else if (preview.HasConflicts) throw new InventoryAdjustmentConflictException(preview);
    }
}
