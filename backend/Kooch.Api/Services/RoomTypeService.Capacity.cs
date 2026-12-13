using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Dtos.Properties;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class RoomTypeService
{
    private async Task<List<Availability>> ValidatePhysicalCapacityAsync(int actor, UserRole role, RoomType room,
        UpdateRoomTypeRequest request, CancellationToken ct)
    {
        if (request.TotalInventory < 0) throw new ArgumentException("تعداد واحد فیزیکی نمی‌تواند منفی باشد.");
        if (request.ConfirmAdjustedCapacity != (request.AdjustmentReviewHash is not null) ||
            request.AdjustmentReviewHash is { Length: not 64 })
            throw new ArgumentException("تأیید تعدیل موجودی و شناسهٔ بررسی باید با هم ارسال شوند.");
        if (request.TotalInventory >= room.TotalInventory && !request.ConfirmAdjustedCapacity) return [];

        var namedCount = room.InventoryMode == InventoryMode.NamedRooms
            ? await dbContext.Rooms.CountAsync(item => item.RoomTypeId == room.Id && item.IsActive, ct) : 0;
        if (request.TotalInventory < namedCount)
            throw new ArgumentException("تعداد واحد فیزیکی نمی‌تواند کمتر از تعداد اتاق‌های نام‌دار فعال باشد؛ ابتدا وضعیت اتاق‌ها را بررسی کنید.");

        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, IranSiteTime.BusinessTimeZone));
        var rows = await dbContext.Availabilities.Where(item => item.RoomTypeId == room.Id && item.Date >= today)
            .OrderBy(item => item.Date).ToListAsync(ct);
        var configuredDates = rows.Select(item => item.Date).ToHashSet();
        var rowsByDate = rows.ToDictionary(item => item.Date);
        var lastCheckout = await dbContext.Reservations.Where(item => item.RoomTypeId == room.Id && item.CheckOutDate > today)
            .Select(item => (DateOnly?)item.CheckOutDate).MaxAsync(ct) ?? today;
        if (rows.LastOrDefault()?.Date == DateOnly.MaxValue)
            throw new ArgumentException("تاریخ موجودی خارج از محدودهٔ قابل بررسی است؛ بررسی دستی لازم است.");
        var end = rows.Count == 0 ? lastCheckout : rows[^1].Date.AddDays(1);
        if (lastCheckout > end) end = lastCheckout;
        var effective = effectiveAvailabilityService ?? new EffectiveAvailabilityService(dbContext);
        var conflicts = new List<PhysicalCapacityDate>();
        var minimum = 0;
        // Bounded batches reuse the existing claim projection, including protected pending review holds.
        for (var start = today; start < end;)
        {
            var until = DateOnly.FromDayNumber(Math.Min(end.DayNumber, start.DayNumber + 366));
            var range = (await effective.GetRangeAsync([room.Id], start, until, cancellationToken: ct))[room.Id];
            foreach (var night in range.Nights.Values.OrderBy(item => item.Date))
            {
                // A caller may already track an older row; never resurrect a lower allocation from that cache.
                if (rowsByDate.TryGetValue(night.Date, out var tracked) &&
                    (tracked.AvailableCount != night.ConfiguredCapacity || tracked.Status != night.ConfiguredStatus || tracked.IsClosed != night.IsClosed))
                    await dbContext.Entry(tracked).ReloadAsync(ct);
                minimum = Math.Max(minimum, night.ClaimedCapacity);
                if (night.ConfiguredCapacity <= request.TotalInventory && night.ClaimedCapacity <= request.TotalInventory) continue;
                conflicts.Add(new(night.Date, night.ConfiguredCapacity, night.ClaimedCapacity,
                    night.ClaimedCapacity > request.TotalInventory ? null : Math.Min(night.ConfiguredCapacity, request.TotalInventory),
                    night.ConfiguredStatus, night.IsClosed, configuredDates.Contains(night.Date)));
            }
            start = until;
        }
        var preview = new RoomPhysicalCapacityPreview
        {
            PropertyId = room.PropertyId, RoomTypeId = room.Id, CurrentPhysicalCapacity = room.TotalInventory,
            RequestedPhysicalCapacity = request.TotalInventory, MinimumRequiredPhysicalCapacity = minimum,
            CanApply = minimum <= request.TotalInventory, Items = conflicts
        };
        var intent = JsonSerializer.SerializeToNode(request)!.AsObject();
        intent.Remove(nameof(request.ConfirmAdjustedCapacity));
        intent.Remove(nameof(request.AdjustmentReviewHash));
        preview.ReviewHash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Purpose = "PhysicalCapacityReviewV1", Actor = actor, room.PropertyId, room.Id, room.TotalInventory,
            room.InventoryMode, NamedCount = namedCount, Today = today, Intent = intent, preview.Items
        })));
        if (!preview.CanApply) throw new RoomPhysicalCapacityConflictException(preview);
        if (conflicts.Count > 0 && !await propertyAccessService.CanManageAvailabilityAsync(actor, role, room.PropertyId, ct))
            throw new UnauthorizedAccessException("تعدیل موجودی روزانه به مجوز ویرایش موجودی همین اقامتگاه نیاز دارد.");
        if (request.ConfirmAdjustedCapacity)
        {
            if (!string.Equals(request.AdjustmentReviewHash, preview.ReviewHash, StringComparison.Ordinal))
                throw new RoomPhysicalCapacityConflictException(preview, stale: true);
        }
        else if (conflicts.Count > 0) throw new RoomPhysicalCapacityConflictException(preview);
        return rows.Where(item => item.AvailableCount > request.TotalInventory).ToList();
    }
}
