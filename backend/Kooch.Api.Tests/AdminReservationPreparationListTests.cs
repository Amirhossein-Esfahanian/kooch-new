using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class AdminReservationPreparationListTests
{
    [Fact]
    public async Task PreparationFilter_UsesTheDetailsCapabilityBeforeCountAndPaging()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var first = await h.AddReservationAsync(ReservationStatus.Pending);
        var second = await h.AddReservationAsync(ReservationStatus.Pending);
        var online = await h.AddReservationAsync(ReservationStatus.Pending);
        online.Source = ReservationSource.Website;
        var paid = await h.AddReservationAsync(ReservationStatus.Pending);
        paid.PaidAtUtc = DateTime.UtcNow;
        var outside = await h.AddReservationAsync(ReservationStatus.Pending);
        outside.PropertyId = 99;
        for (var date = h.CheckIn; date < h.CheckOut; date = date.AddDays(1))
            h.DbContext.Availabilities.Add(new Availability { RoomTypeId = 20, Date = date,
                AvailableCount = 1, Status = AvailabilityStatus.Available });
        await h.DbContext.SaveChangesAsync();

        var pageOne = await h.Service.SearchAsync(new() { RequiresPaymentPreparation = true, PageSize = 1 }, h.SuperAdmin);
        var pageTwo = await h.Service.SearchAsync(new() { RequiresPaymentPreparation = true, PageSize = 1, Page = 2 }, h.SuperAdmin);
        Assert.Equal(2, pageOne.TotalCount);
        Assert.Equal(2, pageOne.TotalPages);
        Assert.Equal(new[] { first.Id, second.Id }.Order(), pageOne.Items.Concat(pageTwo.Items).Select(row => row.Id).Order());
        foreach (var id in new[] { first.Id, second.Id, online.Id, paid.Id })
        {
            var details = await h.Service.GetByIdAsync(id);
            await h.Service.ApplyAdminManualPaymentActionsAsync(details, h.SuperAdmin);
            Assert.Equal(id == first.Id || id == second.Id, details.CanPrepareManualPayment);
        }
        Assert.All(new[] { first, second }, row => { Assert.Equal(ReservationStatus.Pending, row.Status); Assert.Null(row.PaymentExpiresAtUtc); });
    }

    [Theory]
    [InlineData(0, AvailabilityStatus.Unavailable, true)]
    [InlineData(1, AvailabilityStatus.OnRequest, true)]
    [InlineData(1, AvailabilityStatus.Available, false)]
    public async Task PreparationFilter_ExcludesUnavailableOnRequestAndUnauthorized(int count, AvailabilityStatus status, bool authorized)
    {
        await using var h = await ReservationTestHarness.CreateAsync(permissionGranted: authorized);
        await h.AddReservationAsync(ReservationStatus.Pending);
        for (var date = h.CheckIn; date < h.CheckOut; date = date.AddDays(1))
            h.DbContext.Availabilities.Add(new Availability { RoomTypeId = 20, Date = date, AvailableCount = count, Status = status });
        await h.DbContext.SaveChangesAsync();
        var result = await h.Service.SearchAsync(new() { RequiresPaymentPreparation = true }, h.SuperAdmin);
        Assert.Equal(0, result.TotalCount);
        Assert.Empty(result.Items);
    }
}
