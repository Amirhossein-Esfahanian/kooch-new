using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationCancellationPolicyTests
{
    [Fact]
    public void Migration_OnlyAddsFiveNullableColumns_WithoutBackfillOrDefaults()
    {
        var migration = new Kooch.Api.Migrations.AddReservationCancellationPolicySnapshot();
        Assert.Equal(5, migration.UpOperations.Count);
        Assert.All(migration.UpOperations, operation => {
            var column = Assert.IsType<AddColumnOperation>(operation);
            Assert.Equal("Reservations", column.Table);
            Assert.True(column.IsNullable);
            Assert.Null(column.DefaultValue);
            Assert.Null(column.DefaultValueSql);
        });
    }
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ManualCreation_CapturesSelectedPolicy_AndGuestAdminReadSameImmutableTerms(bool selected)
    {
        await using var harness = await ReservationTestHarness.CreateAsync(useAuthoritativePricing: true);
        var db = harness.DbContext;
        (await db.RoomTypes.SingleAsync(room => room.Id == 20)).BasePrice = 100;
        var policy = new CancellationPolicy { PropertyId = 10, Name = "Saved terms", Description = "Original", FreeCancellationDays = null, PenaltyPercentage = 0 };
        db.CancellationPolicies.Add(policy);
        await db.SaveChangesAsync();
        var created = await harness.Service.CreateAsync(Request(harness, selected ? policy.Id : null,
            selected ? ReservationCancellationPolicy.Hash(policy) : null), harness.SuperAdmin);
        var reservation = Assert.Single(created.Reservations);
        policy.Name = "Changed";
        policy.PenaltyPercentage = 90;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var admin = await harness.Service.GetByIdAsync(reservation.ReservationId);
        var guest = await harness.Service.GetByNumberForGuestUserAsync(3, reservation.ReservationNumber);
        Assert.Equal(admin.CancellationPolicySnapshot, guest.CancellationPolicySnapshot);
        Assert.NotNull(admin.CancellationPolicySnapshot!.CapturedAtUtc);
        if (selected)
        {
            Assert.Equal("Saved terms", admin.CancellationPolicySnapshot.Policy!.Name);
            Assert.Null(admin.CancellationPolicySnapshot.Policy.FreeCancellationDays);
            Assert.Equal(0, admin.CancellationPolicySnapshot.Policy.PenaltyPercentage);
        }
        else Assert.Null(admin.CancellationPolicySnapshot.Policy);
    }

    [Fact]
    public async Task ManualPolicyListAndCreate_ArePropertyScoped()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var own = new CancellationPolicy { PropertyId = 10, Name = "Own", Description = "Terms" };
        var other = new CancellationPolicy { PropertyId = 999, Name = "Other", Description = "Not allowed" };
        harness.DbContext.CancellationPolicies.AddRange(own, other);
        await harness.DbContext.SaveChangesAsync();
        Assert.Equal(own.Id, Assert.Single(await harness.Service.GetManualCancellationPoliciesAsync(10, harness.SuperAdmin)).Id);
        await Assert.ThrowsAsync<ArgumentException>(() => harness.Service.CreateAsync(Request(harness, other.Id,
            ReservationCancellationPolicy.Hash(other)), harness.SuperAdmin));
        Assert.Empty(await harness.DbContext.BookingSessions.ToArrayAsync());
    }

    [Fact]
    public async Task ManualPolicyList_RequiresExistingPermission()
    {
        await using var harness = await ReservationTestHarness.CreateAsync(permissionGranted: false);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => harness.Service.GetManualCancellationPoliciesAsync(10, (2, UserRole.AdminAssistant)));
    }

    [Fact]
    public void HistoricalUnknown_IsDistinctFromCapturedNoPolicy()
    {
        var old = new Reservation();
        Assert.Null(ReservationCancellationPolicy.Read(old).CapturedAtUtc);
        ReservationCancellationPolicy.Capture(old, null, DateTime.UtcNow);
        Assert.NotNull(ReservationCancellationPolicy.Read(old).CapturedAtUtc);
        Assert.Null(ReservationCancellationPolicy.Read(old).Policy);
        Assert.Throws<InvalidOperationException>(() => ReservationCancellationPolicy.Capture(old, null, DateTime.UtcNow));
    }

    [Theory]
    [InlineData("CancellationPolicyNameSnapshot")]
    [InlineData("CancellationPolicyDescriptionSnapshot")]
    [InlineData("CancellationFreeDaysSnapshot")]
    [InlineData("CancellationPenaltyPercentageSnapshot")]
    [InlineData("CancellationPolicyCapturedAtUtc")]
    public async Task PersistedSnapshot_CannotBeChanged(string field)
    {
        await using var db = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase($"cancellation-snapshot-{Guid.NewGuid():N}").Options);
        db.Reservations.Add(new Reservation { ClientId = 1, PropertyId = 1, RoomTypeId = 1, Currency = "IRR" });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var saved = await db.Reservations.SingleAsync();
        object value = field == "CancellationPolicyCapturedAtUtc" ? DateTime.UtcNow
            : field == "CancellationFreeDaysSnapshot" ? 0
            : field == "CancellationPenaltyPercentageSnapshot" ? 0m : "Changed";
        db.Entry(saved).Property(field).CurrentValue = value;
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }

    private static ReservationCreateRequest Request(ReservationTestHarness harness, int? id, string? hash) => new()
    {
        PropertyId = 10, RoomTypeId = 20, RoomId = 30, GuestId = 40, Adults = 1,
        CheckInDate = harness.CheckIn, CheckOutDate = harness.CheckOut,
        CancellationPolicyId = id, CancellationPolicyReviewHash = hash
    };
}
