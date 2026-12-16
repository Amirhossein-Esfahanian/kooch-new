using Kooch.Api.Dtos.Availability;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

public interface IAvailabilityService
{
    Task<CalendarOperationDetails<InventoryOperationCellDetails>> GetInventoryOperationDetailsAsync(
        int userId, UserRole role, int propertyId, Guid operationId, CalendarOperationDetailsQuery query,
        CancellationToken cancellationToken = default) => throw new NotSupportedException();
    Task<InventoryUndoPreview> PreviewInventoryUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    Task<InventoryUndoResult> ApplyInventoryUndoAsync(int userId, UserRole role, int propertyId,
        Guid operationId, InventoryUndoRequest request, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    Task<InventoryAdjustmentPreview> PreviewInventoryRangeAsync(int userId, UserRole role, int propertyId,
        BulkInventoryRequest request, CancellationToken cancellationToken = default);

    Task<InventoryAdjustmentPreview> PreviewInventoryCellsAsync(int userId, UserRole role, int propertyId,
        BulkInventoryCellsRequest request, CancellationToken cancellationToken = default);

    Task<PropertyInventoryResponse> GetPropertyInventoryAsync(
        int userId,
        UserRole role,
        int propertyId,
        DateOnly from,
        DateOnly to,
        CancellationToken cancellationToken = default);

    Task<PropertyInventoryResponse> BulkUpdateInventoryAsync(
        int userId,
        UserRole role,
        int propertyId,
        BulkInventoryRequest request,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<InventoryDayResponse>> BulkUpdateInventoryCellsAsync(
        int userId,
        UserRole role,
        int propertyId,
        BulkInventoryCellsRequest request,
        CancellationToken cancellationToken = default);

    Task<InventoryDayResponse> UpsertInventoryDayAsync(
        int userId,
        UserRole role,
        int propertyId,
        UpsertInventoryRequest request,
        CancellationToken cancellationToken = default);

    Task<InventoryDayResponse> UpdateInventoryDayAsync(
        int userId, UserRole role, int availabilityId, UpsertInventoryRequest request,
        CancellationToken cancellationToken = default);

    Task<InventoryDayResponse> UpdateInventoryDayAsync(
        int userId,
        UserRole role,
        int availabilityId,
        int availableCount,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<AvailabilityResponse>> GetAsync(
        int userId,
        UserRole role,
        int roomTypeId,
        DateOnly from,
        DateOnly to,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<AvailabilityResponse>> SetAsync(
        int userId,
        UserRole role,
        int roomTypeId,
        SetAvailabilityRequest request,
        CancellationToken cancellationToken = default);
}
