using System.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Kooch.Api.Services;

public partial class AvailabilityService
{
    private async Task<IDbContextTransaction?> BeginInventoryTransactionAsync(CancellationToken ct)
    {
        // InMemory is used only by unit fixtures; it cannot prove database lock guarantees.
        if (!dbContext.Database.IsRelational()) return null;
        if (dbContext.Database.CurrentTransaction is { } current)
        {
            if (current.GetDbTransaction().IsolationLevel != IsolationLevel.Serializable)
                throw new InvalidOperationException("ویرایش موجودی به تراکنش ایمن نیاز دارد.");
            return null; // The existing caller owns completion/rollback.
        }
        return await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    }

    private sealed record InventoryPlan(RoomType RoomType, DateOnly Date, Availability? Existing,
        int ConfiguredCapacity, AvailabilityStatus Status, bool IsClosed,
        EffectiveAvailabilityNight Night, int MaximumRemainingCapacity);

    private static IEnumerable<DateOnly> InventoryDates(DateOnly start, DateOnly end)
    {
        for (var day = start.DayNumber; day <= end.DayNumber; day++) yield return DateOnly.FromDayNumber(day);
    }

    private async Task<List<InventoryPlan>> PlanInventoryUpdatesAsync(int propertyId,
        IEnumerable<(int RoomTypeId, DateOnly Date)> targets, InventoryCapacityUpdate request,
        AvailabilityStatus legacyDefaultStatus, CancellationToken ct, bool proposeAdjustments = false)
    {
        var legacy = request.AvailableCount.HasValue;
        if (legacy && (request.RemainingCapacity.HasValue || request.IsClosed.HasValue) ||
            !legacy && !request.RemainingCapacity.HasValue && !request.IsClosed.HasValue)
            throw new ArgumentException("نوع تغییر موجودی مشخص نیست یا مقادیر متناقض ارسال شده‌اند.");
        if (request.AvailableCount < 0 || request.RemainingCapacity < 0)
            throw new ArgumentException("موجودی قابل فروش نمی‌تواند منفی باشد.");
        if (request.Status.HasValue && !Enum.IsDefined(request.Status.Value))
            throw new ArgumentException("وضعیت موجودی معتبر نیست.");
        if (!legacy && (request.Status == AvailabilityStatus.Unavailable ||
            request.IsClosed == true && request.Status.HasValue ||
            request.Status.HasValue && request.IsClosed != false))
            throw new ArgumentException("برای بستن یا بازکردن فروش از گزینهٔ صریح بستن فروش استفاده کنید.");

        var cells = targets.Distinct().OrderBy(item => item.RoomTypeId).ThenBy(item => item.Date).ToArray();
        if (cells.Length == 0) throw new ArgumentException("حداقل یک خانهٔ موجودی را انتخاب کنید.");
        var types = new Dictionary<int, RoomType>();
        foreach (var id in cells.Select(item => item.RoomTypeId).Distinct().Order())
        {
            // Same transaction-owned room-type row locks as booking creation/preparation.
            // Acquire all room types in ascending order before reading reservation claims.
            var query = dbContext.Database.IsSqlServer()
                ? dbContext.RoomTypes.FromSqlInterpolated($"SELECT * FROM RoomTypes WITH (UPDLOCK, HOLDLOCK) WHERE Id = {id}")
                : dbContext.RoomTypes.Where(room => room.Id == id);
            var type = await query.AsNoTracking().SingleOrDefaultAsync(ct);
            if (type is null || type.PropertyId != propertyId)
                throw new KeyNotFoundException("اتاق در این اقامتگاه در دسترس نیست.");
            types.Add(id, type);
        }
        var ids = types.Keys.ToArray();
        var firstDate = cells.Min(item => item.Date);
        var lastDate = cells.Max(item => item.Date);
        var nights = await GetEffectiveNightsAsync(ids, firstDate, lastDate, ct);
        var existing = await dbContext.Availabilities.Where(row => ids.Contains(row.RoomTypeId) &&
            row.Date >= firstDate && row.Date <= lastDate).ToDictionaryAsync(row => (row.RoomTypeId, row.Date), ct);
        var plans = new List<InventoryPlan>();
        foreach (var cell in cells)
        {
            var night = nights[cell];
            var type = types[cell.RoomTypeId];
            var row = existing.GetValueOrDefault(cell);
            if (night.ConfiguredCapacity < night.ClaimedCapacity || night.ConfiguredCapacity > type.TotalInventory ||
                night.ClaimedCapacity > type.TotalInventory)
                throw new ArgumentException($"موجودی فعلی اتاق {type.Name} در تاریخ {cell.Date:yyyy-MM-dd} با ظرفیت یا رزروهای فعال سازگار نیست؛ بررسی دستی لازم است.");
            if (row is not null && (row.AvailableCount != night.ConfiguredCapacity || row.Status != night.ConfiguredStatus || row.IsClosed != night.IsClosed))
                throw new InvalidOperationException("اطلاعات موجودی تغییر کرده است؛ اطلاعات را دوباره دریافت کنید.");
            if (proposeAdjustments && request.RemainingCapacity > type.TotalInventory)
                throw new ArgumentException($"موجودی درخواستی نمی‌تواند بیشتر از ظرفیت فیزیکی {type.TotalInventory} باشد. ({type.Name}، {cell.Date:yyyy-MM-dd})");
            var maximumRemaining = type.TotalInventory - night.ClaimedCapacity;
            var remaining = proposeAdjustments && request.RemainingCapacity.HasValue
                ? Math.Min(request.RemainingCapacity.Value, maximumRemaining) : request.RemainingCapacity;

            var status = legacy ? request.Status ?? legacyDefaultStatus :
                request.IsClosed == false ? request.Status ??
                    (night.ConfiguredStatus == AvailabilityStatus.OnRequest ? AvailabilityStatus.OnRequest : AvailabilityStatus.Available) :
                    night.ConfiguredStatus;
            var closed = legacy ? status == AvailabilityStatus.Unavailable : request.IsClosed ?? (row is null || night.IsClosed);
            if (!legacy && row is null) status = request.Status ?? AvailabilityStatus.Available;
            var configured = legacy ? (status == AvailabilityStatus.Unavailable ? 0L : request.AvailableCount!.Value) :
                remaining.HasValue ? (long)night.ClaimedCapacity + remaining.Value : night.ConfiguredCapacity;
            if (configured > type.TotalInventory)
                throw new ArgumentException($"ظرفیت انتخاب‌شده نمی‌تواند بیشتر از {type.TotalInventory} باشد. ({type.Name}، {cell.Date:yyyy-MM-dd})");
            if (configured < night.ClaimedCapacity)
                throw new ArgumentException("ظرفیت تنظیم‌شده نمی‌تواند کمتر از ظرفیت رزروهای فعال یا محافظت‌شده باشد.");
            // A closure-only request must never create or activate an unconfigured date.
            if (!legacy && row is null && !request.RemainingCapacity.HasValue)
                throw new ArgumentException("برای این تاریخ هنوز موجودی تنظیم نشده است.");
            plans.Add(new(type, cell.Date, row, (int)configured, status, closed, night, maximumRemaining));
        }
        return plans;
    }

    private List<Availability> ApplyInventoryPlans(IReadOnlyList<InventoryPlan> plans)
    {
        // Every target is validated before any tracked entity is changed or an audit is recorded.
        return plans.Select(plan =>
        {
            var row = UpsertInventoryEntity(plan.RoomType, plan.Date, plan.ConfiguredCapacity, plan.Existing, plan.Status);
            row.IsClosed = plan.IsClosed;
            return row;
        }).ToList();
    }
}
