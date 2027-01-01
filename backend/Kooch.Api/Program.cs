using System.Security.Claims;
using System.Text;
using System.Text.Json.Serialization;
using Kooch.Api.Authentication;
using Kooch.Api.Data;
using Kooch.Api.Entities;
using Kooch.Api.Filters;
using Kooch.Api.Endpoints;
using Kooch.Api.Integrations.PnlDev;
using Kooch.Api.Services;
using Kooch.Api.Services.Amenities;
using Kooch.Api.Services.Holidays;
using Kooch.Api.Services.Weather;
using Kooch.Api.Services.MediaStorage;
using Kooch.Api.Services.ProfileAvatar;
using Kooch.Api.Services.SiteSettings;
using Kooch.Api.Services.Svg;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);
var automaticDatabaseMutationsEnabled = AutomaticDatabaseMutationsStartup.IsEnabled(builder.Configuration);
var internalTestPaymentOptions = builder.Configuration
    .GetSection(InternalTestPaymentProviderOptions.SectionName)
    .Get<InternalTestPaymentProviderOptions>() ?? new InternalTestPaymentProviderOptions();
var internalTestPaymentsEnabled = InternalTestPaymentProviderOptions.IsEnabled(
    builder.Environment.EnvironmentName,
    internalTestPaymentOptions.Enabled);

builder.Services.AddDbContext<KoochDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

builder.Services.Configure<PnlDevOptions>(
    builder.Configuration.GetSection(PnlDevOptions.SectionName));
builder.Services.Configure<HolidayCalendarSynchronizationOptions>(
    builder.Configuration.GetSection(HolidayCalendarSynchronizationOptions.SectionName));
builder.Services.Configure<CashbackGrantProcessorOptions>(
    builder.Configuration.GetSection(CashbackGrantProcessorOptions.SectionName));
builder.Services.Configure<MediaStorageOptions>(
    builder.Configuration.GetSection(MediaStorageOptions.SectionName));
builder.Services.AddSingleton<IMediaStorage, FileSystemMediaStorage>();
builder.Services.AddSingleton<IProfileAvatarStorage, FileSystemProfileAvatarStorage>();
builder.Services.AddScoped<ProfileAvatarService>();
builder.Services.AddSingleton<ISvgSanitizer, SvgSanitizer>();
builder.Services.AddScoped<IAmenityCategoryIconMigration, AmenityCategoryIconMigration>();
builder.Services.AddScoped<IAmenityIconMigration, AmenityIconMigration>();
builder.Services.AddHttpClient<IHolidayProvider, PnlDevHolidayProvider>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSharedWeather(builder.Configuration);
builder.Services.AddPropertyDirectBookingContexts(builder.Configuration);
builder.Services.AddScoped<Kooch.Api.Services.Wallet.WalletService>();
builder.Services.AddScoped<IHolidayCalendarSynchronizationService, HolidayCalendarSynchronizationService>();
builder.Services.AddScoped<IHolidayCalendarQueryService, HolidayCalendarQueryService>();
builder.Services.AddSingleton<HolidayCalendarSolarYearResolver>();

var jwtSection = builder.Configuration.GetSection(JwtOptions.SectionName);
var jwtOptions = jwtSection.Get<JwtOptions>()
    ?? throw new InvalidOperationException("JWT configuration is missing.");

if (jwtOptions.Key.Length < 32 ||
    string.IsNullOrWhiteSpace(jwtOptions.Issuer) ||
    string.IsNullOrWhiteSpace(jwtOptions.Audience) ||
    jwtOptions.ExpiresMinutes <= 0)
{
    throw new InvalidOperationException("JWT configuration is invalid.");
}

builder.Services.Configure<JwtOptions>(jwtSection);
builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<PropertyAccessService>();
builder.Services.AddScoped<IPropertyAuthorizationService>(serviceProvider =>
    serviceProvider.GetRequiredService<PropertyAccessService>());
builder.Services.AddScoped<IPropertyAccessService>(serviceProvider =>
    serviceProvider.GetRequiredService<PropertyAccessService>());
builder.Services.AddScoped<IPermissionService, PermissionService>();
builder.Services.AddScoped<IPropertyService, PropertyService>();
builder.Services.AddScoped<IPropertySameNightBookingPolicyService, PropertySameNightBookingPolicyService>();
builder.Services.AddScoped<IAdminPropertyOwnerAccountService, AdminPropertyOwnerAccountService>();
builder.Services.AddScoped<IAdminUserService, AdminUserService>();
builder.Services.AddScoped<IAdminPropertyMemberDirectoryService, AdminPropertyMemberDirectoryService>();
builder.Services.AddScoped<IAdminReportService, AdminReportService>();
builder.Services.AddScoped<IPropertyCompletionService, PropertyCompletionService>();
builder.Services.AddScoped<IPropertyStandardStayReadinessService, PropertyStandardStayReadinessService>();
builder.Services.AddScoped<IPropertyOperationalHealthService, PropertyOperationalHealthService>();
builder.Services.AddScoped<IPropertyDescriptionService, PropertyDescriptionService>();
builder.Services.AddScoped<IPropertyImageService, PropertyImageService>();
builder.Services.AddScoped<ISiteSettingUploadService, SiteSettingUploadService>();
builder.Services.AddScoped<IPricingBoundsService, PricingBoundsService>();
builder.Services.AddScoped<ICashbackSettingsService, CashbackSettingsService>();
builder.Services.AddScoped<IWelcomeGiftCampaignService, WelcomeGiftCampaignService>();
builder.Services.AddScoped<IReservationCashbackEntitlementService, ReservationCashbackEntitlementService>();
builder.Services.AddSingleton<CashbackGrantProcessor>();
builder.Services.AddScoped<IPropertyAmenityService, PropertyAmenityService>();
builder.Services.AddScoped<IPropertyCommonAreaService, PropertyCommonAreaService>();
builder.Services.AddScoped<IPropertyViewService, PropertyViewService>();
builder.Services.AddScoped<PropertyVisitService>();
builder.Services.AddScoped<OwnerPropertyVisitAnalyticsService>();
builder.Services.AddScoped<OwnerPropertyDailyInventorySummaryService>();
builder.Services.AddScoped<IPropertySettingService, PropertySettingService>();
builder.Services.AddScoped<INearbyPlaceService, NearbyPlaceService>();
builder.Services.AddScoped<IRoomTypeService, RoomTypeService>();
builder.Services.AddScoped<IRatePlanService, RatePlanService>();
builder.Services.AddScoped<ICancellationPolicyResolver, CancellationPolicyResolver>();
builder.Services.AddScoped<CancellationPolicyConfigurationService>();
builder.Services.AddScoped<IRoomService, RoomService>();
builder.Services.AddScoped<IAvailabilityService, AvailabilityService>();
builder.Services.AddScoped<IRoomDailyPriceService, RoomDailyPriceService>();
builder.Services.AddScoped<IPropertyUserService, PropertyUserService>();
builder.Services.AddScoped<IAuditLogService, AuditLogService>();
builder.Services.AddScoped<IPromotionService, PromotionService>();
builder.Services.AddScoped<IGuestService, GuestService>();
builder.Services.AddScoped<IWelcomeGiftGrantService, WelcomeGiftGrantService>();
builder.Services.AddScoped<WelcomeGiftHistoryService>();
builder.Services.AddScoped<INotificationService, NotificationService>();
builder.Services.AddScoped<AccountNotificationInboxService>();
builder.Services.AddScoped<IReservationNotificationRecipientResolver, ReservationNotificationRecipientResolver>();
builder.Services.AddScoped<IReservationNotificationDispatcher, ReservationNotificationDispatcher>();
builder.Services.AddScoped<IReservationFollowUpRecipientService, ReservationFollowUpRecipientService>();
builder.Services.AddScoped<IReservationApprovalReminderService, ReservationApprovalReminderService>();
builder.Services.AddScoped<ISmsSender, NoOpSmsSender>();
builder.Services.AddScoped<IEmailSender, NoOpEmailSender>();
builder.Services.AddScoped<IReservationNumberGenerator, ReservationNumberGenerator>();
builder.Services.AddScoped<IBookingSessionCodeGenerator, BookingSessionCodeGenerator>();
builder.Services.AddScoped<IBookingSessionService, BookingSessionService>();
builder.Services.AddScoped<IBookingSessionQueryService, BookingSessionQueryService>();
builder.Services.AddScoped<IPublicBookingOptionsService, PublicBookingOptionsService>();
builder.Services.AddScoped<IReservationStatusWorkflow, ReservationStatusWorkflow>();
builder.Services.AddScoped<IEffectiveAvailabilityService, EffectiveAvailabilityService>();
builder.Services.AddScoped<PublicRoomTypeCalendarService>();
builder.Services.AddScoped<IReservationAvailabilityService, ReservationAvailabilityService>();
builder.Services.AddScoped<ManualBookingAvailabilityService>();
builder.Services.AddScoped<ReservationPricingService>();
builder.Services.AddScoped<IReservationPricingService>(services => services.GetRequiredService<ReservationPricingService>());
builder.Services.AddScoped<DatedPropertyStartingPriceService>();
builder.Services.AddScoped<IReservationService, ReservationService>();
builder.Services.AddScoped<OwnerPropertyOperationalSummaryService>();
builder.Services.AddScoped<ReservationActivityService>();
builder.Services.AddScoped<AdminTaskService>();
builder.Services.AddScoped<AdminAnnouncementService>();
builder.Services.AddScoped<ReservationCancellationRequestService>();
builder.Services.AddScoped<GuestReviewService>();
builder.Services.Configure<ReviewInvitationOptions>(builder.Configuration.GetSection(ReviewInvitationOptions.SectionName));
builder.Services.AddScoped<ReservationCashbackQueryService>();
builder.Services.AddScoped<ICommissionPolicyResolver, CommissionPolicyResolver>();
builder.Services.AddScoped<IPaymentFinancializationService, PaymentFinancializationService>();
builder.Services.AddScoped<SettlementService>();
builder.Services.AddScoped<CancellationFinancialResolutionService>();
builder.Services.AddScoped<ReservationRefundService>();
builder.Services.AddScoped<SettlementReceiptQueryService>();
builder.Services.AddScoped<PropertySettlementHistoryService>();
builder.Services.AddScoped<IVoucherNumberGenerator, VoucherNumberGenerator>();
builder.Services.AddScoped<IReservationVoucherService, ReservationVoucherService>();
builder.Services.AddScoped<IReservationVoucherQueryService, ReservationVoucherQueryService>();
builder.Services.AddScoped<IAdminManualPaymentService, AdminManualPaymentService>();
builder.Services.AddScoped<AdminManualPaymentService>();
builder.Services.AddWriterHostedServices(automaticDatabaseMutationsEnabled);
builder.Services.AddScoped<IPaymentService, PaymentService>();
builder.Services.AddScoped<IAccountBookingSessionPaymentService, AccountBookingSessionPaymentService>();
builder.Services.AddScoped<BookingSessionReceptionCoordinationService>();
builder.Services.AddScoped<IPaymentDomainApplicationHandler, PaymentDomainApplicationHandler>();
builder.Services.AddScoped<IPaymentCallbackService, PaymentCallbackService>();
if (internalTestPaymentsEnabled)
{
    if (string.IsNullOrWhiteSpace(internalTestPaymentOptions.SigningSecret))
    {
        throw new InvalidOperationException(
            "The explicitly enabled internal test payment provider requires a signing secret.");
    }

    builder.Services.AddSingleton(
        new InternalTestPaymentProvider(internalTestPaymentOptions.SigningSecret));
    builder.Services.AddSingleton<IPaymentProvider>(serviceProvider =>
        serviceProvider.GetRequiredService<InternalTestPaymentProvider>());
    builder.Services.AddScoped<IMockPaymentCheckoutService, MockPaymentCheckoutService>();
}
builder.Services.AddScoped<IChildPricingRuleResolver, ChildPricingRuleResolver>();
builder.Services.AddScoped<IReservationRulesResolver, ReservationRulesResolver>();
if (builder.Environment.IsDevelopment())
{
    builder.Services.AddScoped<IAuthorizationDataAuditService, AuthorizationDataAuditService>();
}
builder.Services.AddSingleton<PricingService>();
builder.Services.AddScoped<CouponValidationService>();
builder.Services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();
builder.Services.AddScoped<IAuthorizationHandler, OwnerPanelAccessAuthorizationHandler>();
builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtOptions.Issuer,
            ValidAudience = jwtOptions.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.Key)),
            ClockSkew = TimeSpan.FromSeconds(30)
        };
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var userIdClaim = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                var sessionVersionClaim = context.Principal?.FindFirstValue(KoochJwtClaimTypes.SessionVersion);
                if (!int.TryParse(userIdClaim, out var userId) ||
                    !int.TryParse(sessionVersionClaim, out var sessionVersion))
                {
                    context.Fail(UserSessionVersionValidator.RevokedFailureMessage);
                    return;
                }

                var dbContext = context.HttpContext.RequestServices.GetRequiredService<KoochDbContext>();
                var isValid = await UserSessionVersionValidator.IsValidAsync(
                    dbContext,
                    userId,
                    sessionVersion,
                    context.HttpContext.RequestAborted);
                if (!isValid)
                {
                    context.Fail(UserSessionVersionValidator.RevokedFailureMessage);
                }
            },
            OnChallenge = async context =>
            {
                if (context.AuthenticateFailure?.Message != UserSessionVersionValidator.RevokedFailureMessage ||
                    context.Response.HasStarted)
                {
                    return;
                }

                context.HandleResponse();
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                context.Response.ContentType = "application/json";
                context.Response.Headers["X-Kooch-Auth-Error"] = UserSessionVersionValidator.RevokedFailureMessage;
                await context.Response.WriteAsync(
                    "{\"message\":\"Your session is no longer valid. Please sign in again.\",\"code\":\"session_revoked\"}");
            }
        };
    });

builder.Services.AddAuthorization(options =>
{
    options.AddPolicy(AuthorizationPolicies.SuperAdmin, policy =>
        policy.RequireRole(UserRole.SuperAdmin.ToString()));
    options.AddPolicy(AuthorizationPolicies.AdminUsers, policy =>
        policy.RequireRole(UserRole.SuperAdmin.ToString(), UserRole.AdminAssistant.ToString()));
    options.AddPolicy(AuthorizationPolicies.OwnerUsers, policy =>
        policy.Requirements.Add(new OwnerPanelAccessRequirement()));
    options.AddPolicy(AuthorizationPolicies.ClientUsers, policy =>
        policy.RequireRole(UserRole.Client.ToString()));
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy<string>(
        PropertyDirectBookingContextRateLimitPolicy.Name,
        PropertyDirectBookingContextRateLimitPolicy.CreatePartition);
    options.AddPolicy<string>(
        PropertyUserResolveRateLimitPolicy.Name,
        PropertyUserResolveRateLimitPolicy.CreatePartition);
    options.AddPolicy<string>(
        PaymentCallbackRateLimitPolicy.Name,
        PaymentCallbackRateLimitPolicy.CreatePartition);
    options.AddPolicy<string>(
        PropertyVisitRateLimitPolicy.Name,
        PropertyVisitRateLimitPolicy.CreatePartition);
    if (internalTestPaymentsEnabled)
    {
        options.AddPolicy<string>(
            MockPaymentCheckoutRateLimitPolicy.Name,
            MockPaymentCheckoutRateLimitPolicy.CreatePartition);
    }
});

builder.Services.AddControllers(options => options.Filters.Add<ApiExceptionFilter>())
    .AddJsonOptions(options =>
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo { Title = "Kooch API", Version = "v1" });
    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        In = ParameterLocation.Header,
        Description = "Enter the JWT bearer token."
    });
    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

var app = builder.Build();
var mediaStorage = app.Services.GetRequiredService<IMediaStorage>();
mediaStorage.Initialize();

if (args.Contains("--audit-authorization-data", StringComparer.OrdinalIgnoreCase))
{
    if (!app.Environment.IsDevelopment())
    {
        throw new InvalidOperationException("Authorization data audit is available only in Development.");
    }

    await using var auditScope = app.Services.CreateAsyncScope();
    var auditService = auditScope.ServiceProvider.GetRequiredService<IAuthorizationDataAuditService>();
    var report = await auditService.CreateReportAsync();
    Console.WriteLine(report.ToReadableText());
    return;
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();
app.UseMediaStorageStaticFiles(mediaStorage);
app.UseStaticFiles();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.MapControllers();
app.MapMockPaymentCheckout(internalTestPaymentsEnabled);

if (!automaticDatabaseMutationsEnabled)
{
    app.Logger.LogInformation(
        "Automatic database migrations, seed operations, and non-weather background database writers are disabled. Weather refresh is controlled independently by Weather:Enabled.");
}

await AutomaticDatabaseMutationsStartup.RunInitializationAsync(automaticDatabaseMutationsEnabled, async () =>
{
    await using var scope = app.Services.CreateAsyncScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<KoochDbContext>();
    await dbContext.Database.MigrateAsync();
    await SeedData.InitializeAsync(dbContext);

    var categoryIconMigration = scope.ServiceProvider
        .GetRequiredService<IAmenityCategoryIconMigration>();
    var categoryIconMigrationResult = await categoryIconMigration.MigrateAsync();
    app.Logger.LogInformation(
        "Amenity category icon startup migration completed with {MigratedCount} migrated, {SkippedCount} skipped, and {FailedCount} failures.",
        categoryIconMigrationResult.MigratedCount,
        categoryIconMigrationResult.SkippedCount,
        categoryIconMigrationResult.FailedCount);

    foreach (var failure in categoryIconMigrationResult.Failures)
    {
        app.Logger.LogError(
            "Amenity category icon startup migration failure for {CategorySlug} at {FailureStage}: {FailureMessage}",
            failure.CategorySlug,
            failure.Stage,
            failure.Message);
    }

    if (categoryIconMigrationResult.FailedCount > 0)
    {
        throw new InvalidOperationException(
            $"Amenity category icon startup migration failed with {categoryIconMigrationResult.FailedCount} unresolved failure(s).");
    }

    var amenityIconMigration = scope.ServiceProvider
        .GetRequiredService<IAmenityIconMigration>();
    var amenityIconMigrationResult = await amenityIconMigration.MigrateAsync();
    app.Logger.LogInformation(
        "Amenity icon startup migration completed with {MigratedCount} migrated, {SkippedCount} skipped, and {FailedCount} failures.",
        amenityIconMigrationResult.MigratedCount,
        amenityIconMigrationResult.SkippedCount,
        amenityIconMigrationResult.FailedCount);

    foreach (var failure in amenityIconMigrationResult.Failures)
    {
        app.Logger.LogError(
            "Amenity icon startup migration failure for {AmenitySlug} at {FailureStage}: {FailureMessage}",
            failure.AmenitySlug,
            failure.Stage,
            failure.Message);
    }

    if (amenityIconMigrationResult.FailedCount > 0)
    {
        throw new InvalidOperationException(
            $"Amenity icon startup migration failed with {amenityIconMigrationResult.FailedCount} unresolved failure(s).");
    }
});

app.Run();
