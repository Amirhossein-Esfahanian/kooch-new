using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationSafeEditingTests
{
    [Theory]
    [InlineData(ReservationStatus.Pending)]
    [InlineData(ReservationStatus.PendingApproval)]
    [InlineData(ReservationStatus.ApprovedAwaitingPayment)]
    [InlineData(ReservationStatus.Confirmed)]
    [InlineData(ReservationStatus.Paid)]
    public async Task NotesOnly_PreservesStayIdentityInventoryAndFinancialFields(ReservationStatus status)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var reservation = await harness.AddReservationAsync(status);
        reservation.TotalPrice = 200;
        reservation.ManualAdjustment = -50;
        reservation.FinalAmount = 150;
        await harness.DbContext.SaveChangesAsync();
        var before = Scalars(reservation);
        var inventories = await harness.GetRemainingCapacityAsync();

        await harness.Service.UpdateAsync(reservation.Id, new() { Notes = "Safe note" }, harness.SuperAdmin);
        harness.DbContext.ChangeTracker.Clear();
        var saved = await harness.DbContext.Reservations.SingleAsync();
        Assert.Equal("Safe note", saved.GuestNote);
        // Compare every scalar property except the three intentionally updated fields.
        var after = Scalars(saved);
        foreach (var key in before.Keys.Where(key => key is not ("GuestNote" or "UpdatedAtUtc" or "UpdatedByUserId")))
            Assert.Equal(before[key], after[key]);
        Assert.Equal(status, saved.Status);
        Assert.Equal(150, saved.FinalAmount);
        Assert.Equal(inventories, await harness.GetRemainingCapacityAsync());
        Assert.Empty(await harness.DbContext.Payments.ToListAsync());
    }

    [Theory]
    [InlineData("propertyId", "11")]
    [InlineData("roomTypeId", "21")]
    [InlineData("roomIds", "[31]")]
    [InlineData("roomId", "31")]
    [InlineData("guestId", "99")]
    [InlineData("checkInDate", "\"2030-01-01\"")]
    [InlineData("checkOutDate", "\"2030-01-03\"")]
    [InlineData("guestType", "\"Foreign\"")]
    [InlineData("adults", "2")]
    [InlineData("children", "1")]
    [InlineData("childAges", "[5]")]
    [InlineData("roomCount", "2")]
    [InlineData("finalAmount", "1")]
    [InlineData("manualAdjustment", "-99")]
    [InlineData("status", "\"Confirmed\"")]
    [InlineData("TravelerFirstNameSnapshot", "\"Changed\"")]
    [InlineData("cancellationPolicyId", "1")]
    public async Task DirectMutation_IsRejectedByDtoAndServiceWithoutWrites(string field, string value)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var reservation = await harness.AddReservationAsync(ReservationStatus.Pending);
        var request = JsonSerializer.Deserialize<ReservationUpdateRequest>($$"""{"Notes":"Must not save","{{field}}":{{value}}}""")!;
        Assert.False(Validator.TryValidateObject(request, new ValidationContext(request), [], true));
        await Assert.ThrowsAsync<ArgumentException>(() => harness.Service.UpdateAsync(reservation.Id, request, harness.SuperAdmin));
        Assert.Null(reservation.GuestNote);
        Assert.Equal(ReservationStatus.Pending, reservation.Status);
        Assert.Equal(100, reservation.FinalAmount);
        Assert.False(harness.DbContext.ChangeTracker.HasChanges());
    }

    [Fact]
    public async Task NotesAndPriceAdjustment_KeepPropertyPermissionChecks()
    {
        await using var harness = await ReservationTestHarness.CreateAsync(permissionGranted: false);
        var reservation = await harness.AddReservationAsync(ReservationStatus.Pending);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => harness.Service.UpdateAsync(reservation.Id, new() { Notes = "No" }, (2, UserRole.AdminAssistant)));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => harness.Service.AdjustPriceAsync(reservation.Id, new() { Amount = 10 }, (2, UserRole.AdminAssistant)));
    }

    [Fact]
    public async Task PostCreationPriceAdjustment_IsRejectedEvenForAuthorizedAdmin()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var reservation = await harness.AddReservationAsync(ReservationStatus.Pending);
        await Assert.ThrowsAsync<InvalidOperationException>(() => harness.Service.AdjustPriceAsync(reservation.Id, new() { Amount = 10 }, harness.SuperAdmin));
        harness.DbContext.ChangeTracker.Clear();
        var saved = await harness.DbContext.Reservations.SingleAsync();
        Assert.Equal(100, saved.FinalAmount);
        Assert.Equal(0, saved.ManualAdjustment);
        Assert.Empty(harness.AuditLogService.Entries);
    }

    private static Dictionary<string, object?> Scalars(Reservation reservation) => typeof(Reservation).GetProperties()
        .Where(property => property.PropertyType.IsValueType || property.PropertyType == typeof(string))
        .ToDictionary(property => property.Name, property => property.GetValue(reservation));
}
