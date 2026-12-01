using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    public async Task<IReadOnlyList<CancellationPolicyOption>> GetManualCancellationPoliciesAsync(int propertyId,
        (int UserId, UserRole Role) actor, CancellationToken ct = default)
    {
        await EnsureAdminReservationPermissionAsync(actor, propertyId, "bookings.edit", ct);
        var policies = await dbContext.CancellationPolicies.AsNoTracking().Where(p => p.PropertyId == propertyId)
            .OrderBy(p => p.Name).ThenBy(p => p.Id).ToListAsync(ct);
        return policies.Select(p => new CancellationPolicyOption(p.Id, ReservationCancellationPolicy.Terms(p)!,
            ReservationCancellationPolicy.Hash(p))).ToArray();
    }
}
