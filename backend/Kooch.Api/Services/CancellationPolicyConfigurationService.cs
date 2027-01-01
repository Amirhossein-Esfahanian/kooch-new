using System.Globalization;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

// Configuration foundation only; no endpoints or automatic booking/cancellation integration.
public sealed class CancellationPolicyConfigurationService(KoochDbContext db,
    IPropertyAccessService propertyAccess, IPermissionService permissions)
{
    public async Task<CancellationPolicyOption> SavePolicyAsync((int UserId, UserRole Role) actor,
        int? propertyId, int? policyId, CancellationPolicyTerms terms, CancellationToken ct = default)
    {
        if (propertyId.HasValue) await EnsurePropertyAsync(actor, propertyId.Value, ct);
        else await EnsureGlobalAsync(actor, ct);
        ReservationCancellationPolicy.ValidateParameters(terms.FreeCancellationDays, terms.PenaltyPercentage);
        if (string.IsNullOrWhiteSpace(terms.Name) || terms.Name.Trim().Length > 150 || terms.Description is null || terms.Description.Length > 3000)
            throw new ArgumentException("نام و توضیحات سیاست لغو معتبر نیست.");
        var policy = policyId.HasValue
            ? await db.CancellationPolicies.SingleOrDefaultAsync(p => p.Id == policyId && p.PropertyId == propertyId, ct)
                ?? throw new KeyNotFoundException("سیاست لغو متعلق به این محدوده نیست.")
            : new CancellationPolicy { PropertyId = propertyId, CreatedByUserId = actor.UserId };
        policy.Name = terms.Name.Trim(); policy.Description = terms.Description;
        policy.FreeCancellationDays = terms.FreeCancellationDays; policy.PenaltyPercentage = terms.PenaltyPercentage;
        policy.UpdatedByUserId = actor.UserId;
        if (!policyId.HasValue) db.CancellationPolicies.Add(policy);
        await db.SaveChangesAsync(ct);
        return new(policy.Id, ReservationCancellationPolicy.Terms(policy)!, ReservationCancellationPolicy.Hash(policy));
    }

    public async Task SetPropertyDefaultAsync((int UserId, UserRole Role) actor, int propertyId,
        int? policyId, CancellationToken ct = default)
    {
        await EnsurePropertyAsync(actor, propertyId, ct);
        if (policyId.HasValue) await ValidatePolicyAsync(policyId.Value, propertyId, ct);
        var property = await db.Properties.SingleAsync(p => p.Id == propertyId, ct);
        property.DefaultCancellationPolicyId = policyId;
        property.UpdatedByUserId = actor.UserId;
        await db.SaveChangesAsync(ct);
    }

    public async Task SetRatePlanSelectionAsync((int UserId, UserRole Role) actor, int propertyId,
        int roomTypeId, int ratePlanId, CancellationPolicySelectionMode selection, int? policyId,
        CancellationToken ct = default)
    {
        if (!await propertyAccess.CanManageRoomsAsync(actor.UserId, actor.Role, propertyId, ct))
            throw new UnauthorizedAccessException("اجازهٔ مدیریت نرخ فروش این اقامتگاه را ندارید.");
        var plan = await db.RatePlans.SingleOrDefaultAsync(p => p.Id == ratePlanId && p.RoomTypeId == roomTypeId &&
            !p.RoomType.IsDeleted && p.RoomType.PropertyId == propertyId && !p.RoomType.Property.IsDeleted, ct)
            ?? throw new KeyNotFoundException("نرخ فروش متعلق به اتاق و اقامتگاه انتخاب‌شده نیست.");
        ReservationCancellationPolicy.ValidateSelection(selection, policyId);
        if (policyId.HasValue) await ValidatePolicyAsync(policyId.Value, propertyId, ct);
        plan.CancellationPolicySelection = selection; plan.CancellationPolicyId = policyId;
        plan.UpdatedByUserId = actor.UserId;
        await db.SaveChangesAsync(ct);
    }

    public async Task SetGlobalDefaultAsync((int UserId, UserRole Role) actor, int? policyId,
        CancellationToken ct = default)
    {
        await EnsureGlobalAsync(actor, ct);
        if (policyId.HasValue) await ValidatePolicyAsync(policyId.Value, null, ct);
        var setting = await db.SiteSettings.SingleOrDefaultAsync(s => s.Key == CancellationPolicyResolver.GlobalDefaultSettingKey, ct);
        if (setting is null)
        {
            setting = new SiteSetting { Key = CancellationPolicyResolver.GlobalDefaultSettingKey, Type = SiteSettingType.Number,
                Group = "Reservation", Label = "سیاست پیش‌فرض لغو", CreatedByUserId = actor.UserId };
            db.SiteSettings.Add(setting);
        }
        setting.Value = policyId?.ToString(CultureInfo.InvariantCulture) ?? string.Empty;
        setting.IsActive = true; setting.UpdatedByUserId = actor.UserId;
        await db.SaveChangesAsync(ct);
    }

    private async Task ValidatePolicyAsync(int id, int? propertyId, CancellationToken ct) =>
        _ = await new CancellationPolicyResolver(db).ReadPolicyAsync(id, propertyId,
            propertyId.HasValue ? CancellationPolicySource.Property : CancellationPolicySource.Global, ct);

    private async Task EnsurePropertyAsync((int UserId, UserRole Role) actor, int propertyId, CancellationToken ct)
    {
        if (!await propertyAccess.CanManagePropertyAsync(actor.UserId, actor.Role, propertyId, ct))
            throw new UnauthorizedAccessException("اجازهٔ مدیریت این اقامتگاه را ندارید.");
        if (!await db.Properties.AsNoTracking().AnyAsync(p => p.Id == propertyId, ct))
            throw new KeyNotFoundException("اقامتگاه در دسترس نیست.");
    }

    private async Task EnsureGlobalAsync((int UserId, UserRole Role) actor, CancellationToken ct)
    {
        if (actor.Role is not (UserRole.SuperAdmin or UserRole.AdminAssistant) ||
            !await permissions.HasPermissionAsync(actor.UserId, PermissionKey.ManageSettings, cancellationToken: ct))
            throw new UnauthorizedAccessException("اجازهٔ مدیریت تنظیمات سراسری را ندارید.");
    }
}
