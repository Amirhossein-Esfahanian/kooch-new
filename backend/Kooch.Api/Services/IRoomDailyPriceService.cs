using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

public interface IRoomDailyPriceService
{
    Task<CalendarOperationDetails<PricingOperationCellDetails>> GetPricingOperationDetailsAsync(
        int userId, UserRole role, int propertyId, Guid operationId, CalendarOperationDetailsQuery query,
        CancellationToken cancellationToken = default) => throw new NotSupportedException();
    Task<PricingUndoPreview> PreviewPricingUndoAsync(int userId, UserRole role, int propertyId, Guid operationId, CancellationToken cancellationToken = default);
    Task<PricingUndoResult> ApplyPricingUndoAsync(int userId, UserRole role, int propertyId, Guid operationId, PricingUndoRequest request, CancellationToken cancellationToken = default);
    Task<PropertyPricingResponse> GetAsync(int userId, UserRole role, int propertyId, DateOnly from, DateOnly to, PricingGuestType guestType, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<RoomDailyPriceResponse>> BulkUpdateAsync(int userId, UserRole role, int propertyId, BulkRoomDailyPriceRequest request, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<RoomDailyPriceResponse>> CopyAsync(int userId, UserRole role, int propertyId, CopyRoomDailyPriceRequest request, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<RoomDailyPriceHistoryResponse>> GetHistoryAsync(int userId, UserRole role, int propertyId, PricingGuestType? guestType = null, CancellationToken cancellationToken = default);
}
