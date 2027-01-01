using System.Globalization;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public interface ICancellationPolicyResolver
{
    Task<CancellationPolicyResolution> ResolveAsync(int propertyId, int? ratePlanId = null,
        CancellationToken cancellationToken = default);
}

// Internal application service. A future HTTP caller must authorize the property/reservation first.
// Deliberately not consumed by the existing booking, snapshot or cancellation paths yet.
public sealed class CancellationPolicyResolver(KoochDbContext db) : ICancellationPolicyResolver
{
    public const string GlobalDefaultSettingKey = "reservation.defaultCancellationPolicyId";

    public async Task<CancellationPolicyResolution> ResolveAsync(int propertyId, int? ratePlanId = null,
        CancellationToken cancellationToken = default)
    {
        var property = await db.Properties.AsNoTracking().Where(p => p.Id == propertyId)
            .Select(p => new { p.DefaultCancellationPolicyId }).SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("اقامتگاه در دسترس نیست.");
        if (ratePlanId.HasValue)
        {
            var plan = await db.RatePlans.AsNoTracking().Where(p => p.Id == ratePlanId &&
                !p.RoomType.IsDeleted && p.RoomType.PropertyId == propertyId)
                .Select(p => new { p.CancellationPolicySelection, p.CancellationPolicyId, p.IsActive })
                .SingleOrDefaultAsync(cancellationToken)
                ?? throw new KeyNotFoundException("نرخ فروش متعلق به این اقامتگاه نیست یا در دسترس نیست.");
            if (!plan.IsActive) throw new InvalidOperationException("نرخ فروش فعال نیست.");
            ReservationCancellationPolicy.ValidateSelection(plan.CancellationPolicySelection, plan.CancellationPolicyId);
            if (plan.CancellationPolicyId is { } selected)
                return await ReadPolicyAsync(selected, propertyId, CancellationPolicySource.RatePlan, cancellationToken);
            if (plan.CancellationPolicySelection is null)
                return new(CancellationPolicyResolutionStatus.LegacyNoPolicy, CancellationPolicySource.RatePlan, null, null);
        }
        if (property.DefaultCancellationPolicyId is { } propertyDefault)
            return await ReadPolicyAsync(propertyDefault, propertyId, CancellationPolicySource.Property, cancellationToken);

        var setting = await db.SiteSettings.AsNoTracking()
            .Where(s => s.Key == GlobalDefaultSettingKey && s.IsActive)
            .Select(s => s.Value).SingleOrDefaultAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(setting))
            return new(CancellationPolicyResolutionStatus.Unconfigured, null, null, null);
        if (!int.TryParse(setting, NumberStyles.None, CultureInfo.InvariantCulture, out var globalDefault) || globalDefault <= 0)
            throw new InvalidOperationException("پیش‌فرض سراسری سیاست لغو معتبر نیست.");
        return await ReadPolicyAsync(globalDefault, null, CancellationPolicySource.Global, cancellationToken);
    }

    internal async Task<CancellationPolicyResolution> ReadPolicyAsync(int id, int? propertyId,
        CancellationPolicySource source, CancellationToken ct)
    {
        var policy = await db.CancellationPolicies.AsNoTracking().SingleOrDefaultAsync(p => p.Id == id, ct)
            ?? throw new InvalidOperationException("سیاست لغو انتخاب‌شده در دسترس نیست؛ استفاده از پیش‌فرض دیگر مجاز نیست.");
        if (policy.PropertyId != propertyId)
            throw new InvalidOperationException("محدودهٔ سیاست لغو با اقامتگاه یا تنظیم سراسری سازگار نیست.");
        ReservationCancellationPolicy.ValidateParameters(policy.FreeCancellationDays, policy.PenaltyPercentage);
        return new(CancellationPolicyResolutionStatus.Resolved, source, policy.Id, ReservationCancellationPolicy.Terms(policy));
    }
}
