using System.Data;
using Kooch.Api.Data;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Kooch.Api.Services;

internal static class InventoryWriteScope
{
    internal static async Task<IDbContextTransaction?> BeginAsync(KoochDbContext db, CancellationToken ct)
    {
        if (!db.Database.IsRelational()) return null;
        if (db.Database.CurrentTransaction is { } current)
        {
            if (current.GetDbTransaction().IsolationLevel != IsolationLevel.Serializable)
                throw new InvalidOperationException("ویرایش موجودی به تراکنش ایمن نیاز دارد.");
            return null; // Existing Serializable caller owns commit/rollback.
        }
        return await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    }

    internal static async Task<Dictionary<int, RoomType>> LockAsync(KoochDbContext db,
        IEnumerable<int> ids, int propertyId, CancellationToken ct)
    {
        var result = new Dictionary<int, RoomType>();
        foreach (var id in ids.Distinct().Order())
        {
            var query = db.Database.IsSqlServer()
                ? db.RoomTypes.FromSqlInterpolated($"SELECT * FROM RoomTypes WITH (UPDLOCK, HOLDLOCK) WHERE Id = {id}")
                : db.RoomTypes.Where(room => room.Id == id);
            var type = await query.AsNoTracking().SingleOrDefaultAsync(ct);
            if (type is null || type.PropertyId != propertyId)
                throw new KeyNotFoundException("اتاق در این اقامتگاه در دسترس نیست.");
            result.Add(id, type);
        }
        return result;
    }
}
