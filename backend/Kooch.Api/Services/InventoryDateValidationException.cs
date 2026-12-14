namespace Kooch.Api.Services;

public sealed class InventoryDateValidationException(string code, string message,
    int propertyId, int roomTypeId, string roomTypeName, DateOnly date,
    int physicalCapacity, int configuredCapacity, int claimedCapacity) : ArgumentException(message)
{
    public string Code { get; } = code;
    public object Inventory { get; } = new { propertyId, roomTypeId, roomTypeName, date,
        physicalCapacity, configuredCapacity, claimedCapacity };
}
