using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

internal static class CalendarOperationDetailsReader
{
    internal static void Validate(CalendarOperationDetailsQuery query) =>
        Validator.ValidateObject(query, new ValidationContext(query), validateAllProperties: true);

    // The string query is only a prefilter. Never authorize a substring match.
    internal static bool Matches(AuditLog log, string name, Guid id, out JsonElement root)
    {
        root = default;
        try
        {
            using var document = JsonDocument.Parse(log.NewValuesJson!);
            root = document.RootElement.Clone();
            return Has(root, name + "Id") && IsId(root.GetProperty(name + "Id"), id) ||
                Has(root, name) && Has(root.GetProperty(name), "OperationId") &&
                IsId(root.GetProperty(name).GetProperty("OperationId"), id);
        }
        catch (JsonException) { return false; }
    }

    internal static bool IsId(JsonElement value, Guid id) =>
        value.ValueKind == JsonValueKind.String && value.TryGetGuid(out var found) && found == id;

    internal static bool Has(JsonElement value, params string[] fields) =>
        value.ValueKind == JsonValueKind.Object && fields.All(field => value.TryGetProperty(field, out _));

    internal static bool HasRecord(JsonElement value, params string[] fields) =>
        value.ValueKind == JsonValueKind.Null || Has(value, fields);

    internal static bool ActorMismatch(JsonElement root, string name, int userId) =>
        Has(root, name) && Has(root.GetProperty(name), "ActorUserId") &&
        root.GetProperty(name).GetProperty("ActorUserId") is var actor &&
        actor.ValueKind == JsonValueKind.Number && actor.TryGetInt32(out var id) && id != userId;

    internal static CalendarOperationDetails<T> Page<T>(AuditLog log, Guid id, int propertyId,
        string? kind, CalendarOperationDetailsQuery query, IReadOnlyList<T>? cells) => new(id, propertyId,
        DateTime.SpecifyKind(log.OccurredAtUtc, DateTimeKind.Utc), kind, cells is not null,
        cells is null ? "جزئیات دقیق این عملیات ثبت نشده یا کامل و پشتیبانی‌شده نیست." : null,
        query.Page, query.PageSize, cells?.Count ?? 0,
        cells?.Skip((int)Math.Min(int.MaxValue, (long)(query.Page - 1) * query.PageSize)).Take(query.PageSize).ToArray() ?? []);
}
