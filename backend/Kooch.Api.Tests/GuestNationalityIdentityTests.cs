using System.ComponentModel.DataAnnotations;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Guests;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Kooch.Api.Utilities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class GuestNationalityIdentityTests
{
    private const string ValidNationalCode = "1234567891";

    [Theory]
    [InlineData(-40000)]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(null)]
    public async Task AdminUpdate_BirthDateUsesCreationBoundaryAndPreservesOtherFields(int? dayOffset)
    {
        await using var db = CreateContext();
        var service = new GuestService(db);
        var original = CreateIranian();
        original.BirthDate = new DateOnly(1900, 1, 1);
        var created = await service.CreateAsync(original);
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, IranSiteTime.BusinessTimeZone));
        var request = new GuestUpdateRequest
        {
            FirstName = "Updated", LastName = original.LastName, Mobile = original.Mobile,
            Nationality = original.Nationality, NationalCode = original.NationalCode,
            BirthDate = dayOffset.HasValue ? today.AddDays(dayOffset.Value) : null,
            Email = "updated@example.test", Gender = "Female", Address = "Updated address", Notes = "Updated notes"
        };
        if (dayOffset > 0)
        {
            var error = await Assert.ThrowsAsync<ArgumentException>(() => service.UpdateAsync(created.Id, request));
            Assert.Equal("تاریخ تولد نمی‌تواند در آینده باشد.", error.Message);
            db.ChangeTracker.Clear();
            var unchanged = await service.GetAsync(created.Id);
            Assert.Equal(original.BirthDate, unchanged.BirthDate);
            Assert.Equal(original.FirstName, unchanged.FirstName);
            Assert.Null(unchanged.Notes);
            return;
        }

        await service.UpdateAsync(created.Id, request);
        db.ChangeTracker.Clear();
        var saved = await service.GetAsync(created.Id);
        Assert.Equal(request.BirthDate, saved.BirthDate);
        Assert.Equal(request.FirstName, saved.FirstName);
        Assert.Equal(request.LastName, saved.LastName);
        Assert.Equal(request.Mobile, saved.Mobile);
        Assert.Equal(request.NationalCode, saved.NationalCode);
        Assert.Equal(request.Email, saved.Email);
        Assert.Equal(request.Gender, saved.Gender);
        Assert.Equal(request.Address, saved.Address);
        Assert.Equal(request.Notes, saved.Notes);
        Assert.Equal(created.UserId, saved.UserId);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(1)]
    public async Task AdminCreation_BirthDateCannotBeInTheFuture(int dayOffset)
    {
        await using var db = CreateContext();
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, IranSiteTime.BusinessTimeZone));
        var request = CreateIranian();
        request.BirthDate = today.AddDays(dayOffset);
        var service = new GuestService(db);
        if (dayOffset > 0)
        {
            var error = await Assert.ThrowsAsync<ArgumentException>(() => service.CreateAsync(request));
            Assert.Equal("تاریخ تولد نمی‌تواند در آینده باشد.", error.Message);
            Assert.Empty(await db.Guests.ToListAsync());
        }
        else Assert.Equal(request.BirthDate, (await service.CreateAsync(request)).BirthDate);
    }

    [Theory]
    [InlineData("0012345679")]
    [InlineData("۰۰۱۲۳۴۵۶۷۹")]
    [InlineData("٠٠١٢٣٤٥٦٧٩")]
    [InlineData(" ۰۰۱-۲۳۴ ۵۶۷۹ ")]
    public void IranianNationalCode_PreservesLeadingZeroes(string value)
    {
        Assert.Equal("0012345679", GuestNormalization.NormalizeNationalCode(value));
        Assert.True(GuestNormalization.IsValidIranianNationalCode(value));
    }

    [Fact]
    public void IranianNationalCode_RejectsInvalidLengthsCharactersAndAllRepeatedDigits()
    {
        foreach (var value in new[] { "", "001234567", "00123456790", "0012345678", "A0012345679" }
                     .Concat(Enumerable.Range(0, 10).Select(digit => new string((char)('0' + digit), 10))))
            Assert.False(GuestNormalization.IsValidIranianNationalCode(value));
    }

    [Fact]
    public void IranianNationalCode_NormalizesDigitsAndChecksChecksum()
    {
        Assert.Equal(ValidNationalCode, GuestNormalization.NormalizeNationalCode("۱۲۳۴۵۶۷۸۹۱"));
        Assert.True(GuestNormalization.IsValidIranianNationalCode("۱۲۳۴۵۶۷۸۹۱"));
        Assert.False(GuestNormalization.IsValidIranianNationalCode("1234567890"));
        Assert.False(GuestNormalization.IsValidIranianNationalCode("1111111111"));
        Assert.False(GuestNormalization.IsValidIranianNationalCode("A1234567891"));
    }

    [Fact]
    public void CreateContract_RequiresExactlyTheSelectedIdentity()
    {
        Assert.Empty(Validate(CreateIranian()));
        Assert.Empty(Validate(CreateForeign("France")));
        var missingNationalCode = CreateIranian();
        missingNationalCode.NationalCode = null;
        Assert.NotEmpty(Validate(missingNationalCode));
        var missingPassport = CreateForeign("France");
        missingPassport.PassportNumber = null;
        Assert.NotEmpty(Validate(missingPassport));
        var mixedForeign = CreateForeign("France");
        mixedForeign.NationalCode = ValidNationalCode;
        Assert.NotEmpty(Validate(mixedForeign));
        var mixedIranian = CreateIranian();
        mixedIranian.PassportNumber = "A123";
        Assert.NotEmpty(Validate(mixedIranian));
    }

    [Fact]
    public async Task IranianIdentity_IsUniqueAcrossGuestRecordsWithoutClaimingUser()
    {
        await using var db = CreateContext();
        db.Users.AddRange(User(1, "09120000001"), User(2, "09120000002"));
        await db.SaveChangesAsync();
        var service = new GuestService(db);

        var first = await service.CreateAsync(CreateIranian());
        Assert.Null(first.UserId);
        Assert.Equal(ValidNationalCode, first.NationalCode);
        Assert.Equal("ایران", first.Nationality);
        Assert.Null(first.PassportNumber);

        var duplicate = CreateIranian();
        duplicate.Mobile = "09120000002";
        duplicate.NationalCode = "۱۲۳۴۵۶۷۸۹۱";
        await Assert.ThrowsAsync<ArgumentException>(() => service.CreateAsync(duplicate));
        Assert.Single(await db.Guests.ToListAsync());
    }

    [Theory]
    [InlineData("FirstName")]
    [InlineData("LastName")]
    [InlineData("Mobile")]
    public async Task AdminCreation_RejectsMissingRequiredFieldsBeforePersistence(string field)
    {
        await using var db = CreateContext();
        var request = CreateIranian();
        request.Email = "guest@example.test";
        typeof(GuestCreateRequest).GetProperty(field)!.SetValue(request, " ");
        Assert.Contains(Validate(request), result => result.MemberNames.Contains(field));
        await Assert.ThrowsAsync<ArgumentException>(() => new GuestService(db).CreateAsync(request));
        Assert.Empty(await db.Guests.ToListAsync());
    }

    [Fact]
    public async Task AdminCreation_ForeignEmailOnlyAndIranianNoEmailRemainValid()
    {
        await using var db = CreateContext();
        var foreign = CreateForeign("France");
        foreign.Mobile = null;
        foreign.Email = " TEST@EXAMPLE.TEST ";
        Assert.Empty(Validate(foreign));
        var saved = await new GuestService(db).CreateAsync(foreign);
        Assert.Equal("test@example.test", saved.Email);
        Assert.Null(saved.Mobile);
        Assert.Null(saved.UserId);
        var iranian = CreateIranian();
        iranian.NationalCode = "۰۰۱۲۳۴۵۶۷۹";
        iranian.Mobile = "۰۹۱۲۰۰۰۰۰۰۱";
        Assert.Empty(Validate(iranian));
        var second = await new GuestService(db).CreateAsync(iranian);
        Assert.Equal("0012345679", second.NationalCode);
        Assert.Equal("09120000001", second.Mobile);
        Assert.Null(second.Email);
    }

    [Fact]
    public void AdminCreation_PreservesContactValidationAndAuthorization()
    {
        var request = CreateForeign("France");
        request.Mobile = "12";
        request.Email = "invalid";
        Assert.Contains(Validate(request), result => result.MemberNames.Contains("Mobile"));
        Assert.Contains(Validate(request), result => result.MemberNames.Contains("Email"));
        var permission = Assert.Single(typeof(Kooch.Api.Controllers.AdminGuestsController)
            .GetCustomAttributes(typeof(Kooch.Api.Authentication.PermissionAuthorizeAttribute), true));
        Assert.Equal($"{Kooch.Api.Authentication.AuthorizationPolicies.PermissionPrefix}ManageGuests",
            Assert.IsType<Kooch.Api.Authentication.PermissionAuthorizeAttribute>(permission).Policy);
    }

    [Fact]
    public async Task ForeignIdentity_IsUniqueByCountryAndNormalizedPassport()
    {
        await using var db = CreateContext();
        var service = new GuestService(db);
        var first = await service.CreateAsync(CreateForeign("France"));
        Assert.Equal("AB123", first.PassportNumber);
        Assert.Null(first.NationalCode);

        var duplicate = CreateForeign("France");
        duplicate.Mobile = "09120000002";
        await Assert.ThrowsAsync<ArgumentException>(() => service.CreateAsync(duplicate));
        var otherCountryRequest = CreateForeign("Germany");
        otherCountryRequest.Mobile = "09120000003";
        otherCountryRequest.PassportNumber = "AB123";
        var otherCountry = await service.CreateAsync(otherCountryRequest);
        Assert.Equal("Germany", otherCountry.Nationality);
    }

    [Fact]
    public async Task Edit_SwitchesIdentityWithoutChangingExistingUserLink()
    {
        await using var db = CreateContext();
        db.Users.Add(User(1, "09120000001"));
        await db.SaveChangesAsync();
        var service = new GuestService(db);
        var created = await service.CreateAsync(CreateIranian());
        var existing = await db.Guests.SingleAsync();
        existing.UserId = 1;
        await db.SaveChangesAsync();
        var foreign = await service.UpdateAsync(created.Id, new GuestUpdateRequest
        {
            FirstName = "Test", Mobile = "09120000001", Nationality = "France", PassportNumber = " ab 123 "
        });

        Assert.Equal(1, foreign.UserId);
        Assert.Null(foreign.NationalCode);
        Assert.Equal("AB123", foreign.PassportNumber);
        Assert.Equal("France", foreign.Nationality);
    }

    [Fact]
    public async Task Edit_ContactChangeNeverTransfersExistingGuestToAnotherUser()
    {
        await using var db = CreateContext();
        db.Users.AddRange(User(1, "09120000001"), User(2, "09120000002"));
        await db.SaveChangesAsync();
        var service = new GuestService(db);
        var created = await service.CreateAsync(CreateIranian());
        Assert.Null(created.UserId);
        var existing = await db.Guests.SingleAsync();
        existing.UserId = 1;
        await db.SaveChangesAsync();

        var updated = await service.UpdateAsync(created.Id, new GuestUpdateRequest
        {
            FirstName = "Test", Mobile = "09120000002", Nationality = "ایران",
            NationalCode = ValidNationalCode
        });

        Assert.Equal(1, updated.UserId);
        Assert.Equal(1, (await db.Guests.SingleAsync()).UserId);
    }

    [Fact]
    public void Model_HasFilteredIdentityUniqueIndexes()
    {
        using var db = CreateContext();
        var indexes = db.Model.FindEntityType(typeof(Guest))!.GetIndexes();
        Assert.Contains(indexes, index => index.IsUnique && index.Properties.Select(property => property.Name).SequenceEqual([nameof(Guest.NationalCode)]));
        Assert.Contains(indexes, index => index.IsUnique && index.Properties.Select(property => property.Name).SequenceEqual([nameof(Guest.Nationality), nameof(Guest.PassportNumber)]));
    }

    private static GuestCreateRequest CreateIranian() => new()
    {
        FirstName = "Test", LastName = "Guest", Mobile = "09120000001", Nationality = "ایران", NationalCode = ValidNationalCode
    };

    private static GuestCreateRequest CreateForeign(string country) => new()
    {
        FirstName = "Test", LastName = "Guest", Mobile = "09120000001", Nationality = country, PassportNumber = " ab 123 "
    };

    private static User User(int id, string mobile) => new()
    {
        Id = id, FirstName = "Test", LastName = "User", PhoneNumber = mobile,
        PasswordHash = "hash", Role = UserRole.Client
    };

    private static IReadOnlyList<ValidationResult> Validate(GuestCreateRequest request)
    {
        var results = new List<ValidationResult>();
        Validator.TryValidateObject(request, new ValidationContext(request), results, true);
        return results;
    }

    private static KoochDbContext CreateContext() => new(
        new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N")).Options);
}
