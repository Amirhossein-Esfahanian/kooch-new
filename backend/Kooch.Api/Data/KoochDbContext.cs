using System.Linq.Expressions;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Data;

public class KoochDbContext(DbContextOptions<KoochDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Permission> Permissions => Set<Permission>();
    public DbSet<UserPermission> UserPermissions => Set<UserPermission>();
    public DbSet<PasswordSetupToken> PasswordSetupTokens => Set<PasswordSetupToken>();
    public DbSet<MobileOtpCode> MobileOtpCodes => Set<MobileOtpCode>();
    public DbSet<UserPropertyAccess> UserPropertyAccesses => Set<UserPropertyAccess>();
    public DbSet<NotificationSubscription> NotificationSubscriptions => Set<NotificationSubscription>();
    public DbSet<NotificationLog> NotificationLogs => Set<NotificationLog>();
    public DbSet<AdminAnnouncement> AdminAnnouncements => Set<AdminAnnouncement>();
    public DbSet<AdminAnnouncementRecipient> AdminAnnouncementRecipients => Set<AdminAnnouncementRecipient>();
    public DbSet<PropertyReservationFollowUpRecipient> PropertyReservationFollowUpRecipients => Set<PropertyReservationFollowUpRecipient>();
    public DbSet<Property> Properties => Set<Property>();
    public DbSet<RoomType> RoomTypes => Set<RoomType>();
    public DbSet<Room> Rooms => Set<Room>();
    public DbSet<Availability> Availabilities => Set<Availability>();
    public DbSet<Guest> Guests => Set<Guest>();
    public DbSet<BookingSession> BookingSessions => Set<BookingSession>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<ReservationActivity> ReservationActivities => Set<ReservationActivity>();
    public DbSet<AdminTask> AdminTasks => Set<AdminTask>();
    public DbSet<AdminTaskChange> AdminTaskChanges => Set<AdminTaskChange>();
    public DbSet<ReservationCancellationRequestRecord> ReservationCancellationRequests => Set<ReservationCancellationRequestRecord>();
    public DbSet<ReservationPaymentLinkToken> ReservationPaymentLinkTokens => Set<ReservationPaymentLinkToken>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<PaymentItem> PaymentItems => Set<PaymentItem>();
    public DbSet<PaymentCallbackReceipt> PaymentCallbackReceipts => Set<PaymentCallbackReceipt>();
    public DbSet<ManualPaymentDetails> ManualPaymentDetails => Set<ManualPaymentDetails>();
    public DbSet<ReservationFinancialSnapshot> ReservationFinancialSnapshots => Set<ReservationFinancialSnapshot>();
    public DbSet<FinancialEntry> FinancialEntries => Set<FinancialEntry>();
    public DbSet<WalletAccount> WalletAccounts => Set<WalletAccount>();
    public DbSet<WalletLot> WalletLots => Set<WalletLot>();
    public DbSet<WalletEntry> WalletEntries => Set<WalletEntry>();
    public DbSet<WalletHold> WalletHolds => Set<WalletHold>();
    public DbSet<WalletHoldAllocation> WalletHoldAllocations => Set<WalletHoldAllocation>();
    public DbSet<WalletWithdrawalRequest> WalletWithdrawalRequests => Set<WalletWithdrawalRequest>();
    public DbSet<WalletWithdrawalAllocation> WalletWithdrawalAllocations => Set<WalletWithdrawalAllocation>();
    public DbSet<BookingFundingAttempt> BookingFundingAttempts => Set<BookingFundingAttempt>();
    public DbSet<BookingFundingItem> BookingFundingItems => Set<BookingFundingItem>();
    public DbSet<ReservationWalletFundingAllocation> ReservationWalletFundingAllocations => Set<ReservationWalletFundingAllocation>();
    public DbSet<RefundRecord> RefundRecords => Set<RefundRecord>();
    public DbSet<CancellationFinancialResolution> CancellationFinancialResolutions => Set<CancellationFinancialResolution>();
    public DbSet<CancellationSourceDisposition> CancellationSourceDispositions => Set<CancellationSourceDisposition>();
    public DbSet<CancellationCashRefundExecution> CancellationCashRefundExecutions => Set<CancellationCashRefundExecution>();
    public DbSet<Settlement> Settlements => Set<Settlement>();
    public DbSet<SettlementItem> SettlementItems => Set<SettlementItem>();
    public DbSet<SettlementPaymentRecord> SettlementPaymentRecords => Set<SettlementPaymentRecord>();
    public DbSet<ReservationVoucher> ReservationVouchers => Set<ReservationVoucher>();
    public DbSet<PropertyCommissionRate> PropertyCommissionRates => Set<PropertyCommissionRate>();
    public DbSet<ReservationCashbackEntitlement> ReservationCashbackEntitlements => Set<ReservationCashbackEntitlement>();
    public DbSet<CashbackSetting> CashbackSettings => Set<CashbackSetting>();
    public DbSet<WelcomeGiftCampaign> WelcomeGiftCampaigns => Set<WelcomeGiftCampaign>();
    public DbSet<WelcomeGiftGrant> WelcomeGiftGrants => Set<WelcomeGiftGrant>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<ReviewOwnerReply> ReviewOwnerReplies => Set<ReviewOwnerReply>();
    public DbSet<ReviewInvitationSuppression> ReviewInvitationSuppressions => Set<ReviewInvitationSuppression>();
    public DbSet<Amenity> Amenities => Set<Amenity>();
    public DbSet<AmenityCategory> AmenityCategories => Set<AmenityCategory>();
    public DbSet<PropertyAmenity> PropertyAmenities => Set<PropertyAmenity>();
    public DbSet<RoomTypeAmenity> RoomTypeAmenities => Set<RoomTypeAmenity>();
    public DbSet<PropertyImage> PropertyImages => Set<PropertyImage>();
    public DbSet<RoomTypeImage> RoomTypeImages => Set<RoomTypeImage>();
    public DbSet<TravelPurpose> TravelPurposes => Set<TravelPurpose>();
    public DbSet<PropertyTravelPurpose> PropertyTravelPurposes => Set<PropertyTravelPurpose>();
    public DbSet<NearbyPlace> NearbyPlaces => Set<NearbyPlace>();
    public DbSet<DefaultNearbyPlace> DefaultNearbyPlaces => Set<DefaultNearbyPlace>();
    public DbSet<PropertyCommonArea> PropertyCommonAreas => Set<PropertyCommonArea>();
    public DbSet<PropertyView> PropertyViews => Set<PropertyView>();
    public DbSet<PropertyVisit> PropertyVisits => Set<PropertyVisit>();
    public DbSet<PropertySetting> PropertySettings => Set<PropertySetting>();
    public DbSet<PropertySettingAssignment> PropertySettingAssignments => Set<PropertySettingAssignment>();
    public DbSet<PropertyDescriptionSection> PropertyDescriptionSections => Set<PropertyDescriptionSection>();
    public DbSet<CancellationPolicy> CancellationPolicies => Set<CancellationPolicy>();
    public DbSet<StayRule> StayRules => Set<StayRule>();
    public DbSet<Promotion> Promotions => Set<Promotion>();
    public DbSet<PromotionRoomType> PromotionRoomTypes => Set<PromotionRoomType>();
    public DbSet<RatePlan> RatePlans => Set<RatePlan>();
    public DbSet<PropertyHighlight> PropertyHighlights => Set<PropertyHighlight>();
    public DbSet<PropertyWarning> PropertyWarnings => Set<PropertyWarning>();
    public DbSet<BedType> BedTypes => Set<BedType>();
    public DbSet<RoomTypeBed> RoomTypeBeds => Set<RoomTypeBed>();
    public DbSet<MealPlan> MealPlans => Set<MealPlan>();
    public DbSet<SeoMetadata> SeoMetadata => Set<SeoMetadata>();
    public DbSet<Destination> Destinations => Set<Destination>();
    public DbSet<SiteSetting> SiteSettings => Set<SiteSetting>();
    public DbSet<RoomDailyPrice> RoomDailyPrices => Set<RoomDailyPrice>();
    public DbSet<RoomDailyPriceHistory> RoomDailyPriceHistory => Set<RoomDailyPriceHistory>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<CouponUsage> CouponUsages => Set<CouponUsage>();
    public DbSet<HolidayCalendarDay> HolidayCalendarDays => Set<HolidayCalendarDay>();
    public DbSet<HolidayCalendarOccasion> HolidayCalendarOccasions => Set<HolidayCalendarOccasion>();
    public DbSet<HolidayCalendarDayOverride> HolidayCalendarDayOverrides => Set<HolidayCalendarDayOverride>();
    public DbSet<HolidayCalendarSyncState> HolidayCalendarSyncStates => Set<HolidayCalendarSyncState>();
    public DbSet<WeatherForecastCache> WeatherForecastCaches => Set<WeatherForecastCache>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ConfigureUsers(modelBuilder);
        ConfigurePasswordSetupTokens(modelBuilder);
        ConfigureMobileOtpCodes(modelBuilder);
        ConfigurePermissions(modelBuilder);
        ConfigureUserPropertyAccesses(modelBuilder);
        ConfigureNotifications(modelBuilder);
        ConfigureProperties(modelBuilder);
        ConfigurePropertyCommonAreas(modelBuilder);
        ConfigurePropertyViews(modelBuilder);
        ConfigurePropertyVisits(modelBuilder);
        ConfigurePropertySettings(modelBuilder);
        ConfigurePropertyDescriptionSections(modelBuilder);
        ConfigureDestinationsAndSeo(modelBuilder);
        ConfigureRoomTypes(modelBuilder);
        ConfigureBeds(modelBuilder);
        ConfigureRooms(modelBuilder);
        ConfigureAvailability(modelBuilder);
        ConfigureRoomDailyPrices(modelBuilder);
        ConfigureAuditLogs(modelBuilder);
        ConfigureCoupons(modelBuilder);
        ConfigureHolidayCalendar(modelBuilder);
        ConfigureWeatherForecastCache(modelBuilder);
        ConfigureGuests(modelBuilder);
        ConfigureBookingSessions(modelBuilder);
        ConfigureReservations(modelBuilder);
        ConfigureReservationActivities(modelBuilder);
        ConfigureAdminTasks(modelBuilder);
        ConfigureAdminAnnouncements(modelBuilder);
        ConfigureReservationCancellationRequests(modelBuilder);
        ConfigureReservationPaymentLinkTokens(modelBuilder);
        ConfigurePayments(modelBuilder);
        ConfigureFinancialFoundation(modelBuilder);
        ConfigureWalletFoundation(modelBuilder);
        ConfigureWalletHolds(modelBuilder);
        ConfigureWalletWithdrawals(modelBuilder);
        ConfigureReservationFunding(modelBuilder);
        ConfigureReviews(modelBuilder);
        modelBuilder.Entity<ReviewOwnerReply>(entity =>
        {
            entity.HasIndex(reply => reply.ReviewId).IsUnique();
            entity.Property(reply => reply.Revision).IsConcurrencyToken();
            entity.Property(reply => reply.Body).HasMaxLength(2000).IsRequired();
            entity.Property(reply => reply.PublishedBody).HasMaxLength(2000);
            entity.Property(reply => reply.RejectionReason).HasMaxLength(1000);
            entity.HasOne(reply => reply.Review).WithOne().HasForeignKey<ReviewOwnerReply>(reply => reply.ReviewId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(reply => reply.SubmittedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(reply => reply.ModeratedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table => table.HasCheckConstraint("CK_ReviewOwnerReplies_State",
                "[Revision] >= 1 AND [ModerationStatus] IN (0,1,2) AND LEN(LTRIM(RTRIM([Body]))) > 0 AND " +
                "(([PublishedBody] IS NULL AND [PublishedRevision] IS NULL AND [PublishedAtUtc] IS NULL) OR " +
                "([PublishedBody] IS NOT NULL AND [PublishedRevision] IS NOT NULL AND [PublishedRevision] >= 1 AND [PublishedRevision] <= [Revision] AND [PublishedAtUtc] IS NOT NULL))"));
        });
        modelBuilder.Entity<ReviewInvitationSuppression>(entity =>
        {
            // Unfiltered uniqueness also prevents duplicate preferences after soft deletion.
            entity.HasIndex(row => new { row.UserId, row.ReservationId }).IsUnique();
            entity.HasOne(row => row.User).WithMany().HasForeignKey(row => row.UserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.Reservation).WithMany().HasForeignKey(row => row.ReservationId).OnDelete(DeleteBehavior.NoAction);
        });
        ConfigureAmenities(modelBuilder);
        ConfigureImages(modelBuilder);
        ConfigureTravelPurposes(modelBuilder);
        ConfigurePoliciesAndPricing(modelBuilder);
        ConfigureSiteSettings(modelBuilder);
        ConfigureCashbackSettings(modelBuilder);
        ConfigureWelcomeGiftCampaigns(modelBuilder);
        ConfigureWelcomeGiftGrants(modelBuilder);
        ConfigureReservationCashbackEntitlements(modelBuilder);
        ApplySoftDeleteFilters(modelBuilder);
    }

    public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        EnsureCancellationPolicyConfiguration();
        EnsureFinancialHistoryIsAppendOnly();
        EnsureReservationActivitiesAreAppendOnly();
        EnsureAuditLogsAreAppendOnly();
        EnsureAdminTaskHistory();
        EnsureAdminAnnouncementHistory();
        EnsureCancellationRequestHistory();
        EnsureNotificationInboxHistory();
        EnsureWelcomeGiftGrantHistory();
        var now = DateTime.UtcNow;

        foreach (var entry in ChangeTracker.Entries<BaseEntity>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Entity.CreatedAtUtc = now;
                entry.Entity.UpdatedAtUtc = now;
            }
            else if (entry.State == EntityState.Modified)
            {
                entry.Property(entity => entity.CreatedAtUtc).IsModified = false;
                entry.Entity.UpdatedAtUtc = now;
            }
        }

        foreach (var entry in ChangeTracker.Entries<User>()
                     .Where(entry => entry.State is EntityState.Added or EntityState.Modified))
        {
            if (entry.Entity.Role == UserRole.SuperAdmin)
            {
                entry.Entity.CanBeRestricted = false;
            }
        }

        return await base.SaveChangesAsync(cancellationToken);
    }

    public override int SaveChanges()
    {
        EnsureCancellationPolicyConfiguration();
        EnsureFinancialHistoryIsAppendOnly();
        EnsureReservationActivitiesAreAppendOnly();
        EnsureAuditLogsAreAppendOnly();
        EnsureAdminTaskHistory();
        EnsureAdminAnnouncementHistory();
        EnsureCancellationRequestHistory();
        EnsureNotificationInboxHistory();
        EnsureWelcomeGiftGrantHistory();
        return base.SaveChanges();
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        EnsureCancellationPolicyConfiguration();
        EnsureFinancialHistoryIsAppendOnly();
        EnsureReservationActivitiesAreAppendOnly();
        EnsureAuditLogsAreAppendOnly();
        EnsureAdminTaskHistory();
        EnsureAdminAnnouncementHistory();
        EnsureCancellationRequestHistory();
        EnsureNotificationInboxHistory();
        EnsureWelcomeGiftGrantHistory();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(
        bool acceptAllChangesOnSuccess,
        CancellationToken cancellationToken = default)
    {
        EnsureCancellationPolicyConfiguration();
        EnsureFinancialHistoryIsAppendOnly();
        EnsureReservationActivitiesAreAppendOnly();
        EnsureAuditLogsAreAppendOnly();
        EnsureAdminTaskHistory();
        EnsureAdminAnnouncementHistory();
        EnsureCancellationRequestHistory();
        EnsureNotificationInboxHistory();
        EnsureWelcomeGiftGrantHistory();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void EnsureCancellationPolicyConfiguration()
    {
        foreach (var entry in ChangeTracker.Entries<CancellationPolicy>())
            if (entry.State == EntityState.Added || entry.State == EntityState.Modified &&
                (entry.Property(p => p.FreeCancellationDays).IsModified || entry.Property(p => p.PenaltyPercentage).IsModified))
                Kooch.Api.Services.ReservationCancellationPolicy.ValidateParameters(entry.Entity.FreeCancellationDays, entry.Entity.PenaltyPercentage);
        foreach (var entry in ChangeTracker.Entries<RatePlan>())
            if (entry.State is EntityState.Added or EntityState.Modified)
                Kooch.Api.Services.ReservationCancellationPolicy.ValidateSelection(entry.Entity.CancellationPolicySelection, entry.Entity.CancellationPolicyId);
    }

    private void EnsureNotificationInboxHistory()
    {
        foreach (var entry in ChangeTracker.Entries<NotificationLog>())
        {
            if (entry.State == EntityState.Deleted || entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Notification history cannot be deleted.");
            if (entry.State != EntityState.Modified) continue;
            if (entry.Properties.Any(property => property.IsModified && property.Metadata.Name is not (
                nameof(NotificationLog.ReadAtUtc) or nameof(BaseEntity.UpdatedAtUtc))))
                throw new InvalidOperationException("Notification content is immutable.");
            if (entry.OriginalValues.GetValue<DateTime?>(nameof(NotificationLog.ReadAtUtc)).HasValue ||
                !entry.Entity.ReadAtUtc.HasValue)
                throw new InvalidOperationException("Notification read state may only change from unread to read.");
        }
    }

    private void EnsureAuditLogsAreAppendOnly()
    {
        if (ChangeTracker.Entries<AuditLog>().Any(entry =>
                entry.State is EntityState.Modified or EntityState.Deleted))
            throw new InvalidOperationException("Audit logs are append-only.");
    }

    private void EnsureReservationActivitiesAreAppendOnly()
    {
        foreach (var entry in ChangeTracker.Entries<ReservationActivity>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted ||
                entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Reservation activities are append-only.");
        }
    }

    private void EnsureAdminAnnouncementHistory()
    {
        foreach (var entry in ChangeTracker.Entries<AdminAnnouncement>())
            if (entry.State is EntityState.Modified or EntityState.Deleted ||
                entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Admin announcements are append-only.");
        foreach (var entry in ChangeTracker.Entries<AdminAnnouncementRecipient>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted ||
                entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Announcement recipients are immutable.");
            if (entry.State == EntityState.Added &&
                ChangeTracker.Entries<AdminAnnouncement>().All(announcement =>
                    announcement.Entity != entry.Entity.Announcement || announcement.State != EntityState.Added))
                throw new InvalidOperationException("Recipients may only be added with a new announcement.");
        }
    }

    private void EnsureAdminTaskHistory()
    {
        foreach (var entry in ChangeTracker.Entries<AdminTaskChange>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted ||
                entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Admin task changes are append-only.");
        }
        foreach (var entry in ChangeTracker.Entries<AdminTask>())
        {
            if (entry.State == EntityState.Deleted || entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Admin tasks cannot be deleted.");
        }
    }

    private void EnsureCancellationRequestHistory()
    {
        foreach (var entry in ChangeTracker.Entries<ReservationCancellationRequestRecord>())
        {
            if (entry.State == EntityState.Deleted || entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Cancellation request history cannot be deleted.");
            if (entry.State != EntityState.Modified) continue;
            if (entry.Property(row => row.ReservationId).IsModified ||
                entry.Property(row => row.RequestedByUserId).IsModified ||
                entry.Property(row => row.Reason).IsModified ||
                entry.Property(row => row.RequestSource).IsModified ||
                entry.Property(row => row.GuestMessage).IsModified ||
                entry.Property(row => row.RequestedAtUtc).IsModified)
                throw new InvalidOperationException("Submitted cancellation request details cannot be changed.");
            if (entry.Properties.Any(property => property.IsModified && property.Metadata.Name is not (
                nameof(ReservationCancellationRequestRecord.Status) or
                nameof(ReservationCancellationRequestRecord.ResolvedAtUtc) or
                nameof(ReservationCancellationRequestRecord.ResolvedByUserId) or
                nameof(ReservationCancellationRequestRecord.ResolutionNote) or
                nameof(BaseEntity.UpdatedAtUtc) or
                nameof(BaseEntity.UpdatedByUserId))))
                throw new InvalidOperationException("Only cancellation request resolution fields may change.");
            var previousStatus = entry.OriginalValues.GetValue<ReservationCancellationRequestStatus>(
                nameof(ReservationCancellationRequestRecord.Status));
            if (previousStatus != ReservationCancellationRequestStatus.Pending ||
                entry.Entity.Status is not (ReservationCancellationRequestStatus.Resolved or ReservationCancellationRequestStatus.Rejected) ||
                !entry.Entity.ResolvedAtUtc.HasValue || !entry.Entity.ResolvedByUserId.HasValue ||
                entry.Entity.ResolvedAtUtc < entry.Entity.RequestedAtUtc)
                throw new InvalidOperationException("Cancellation request status transition is invalid.");
        }
    }

    private static void ConfigureReservationCancellationRequests(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ReservationCancellationRequestRecord>(entity =>
        {
            entity.ToTable("ReservationCancellationRequests");
            entity.Property(row => row.Status).IsRequired();
            entity.Property(row => row.RequestSource).IsRequired().HasDefaultValue(ReservationCancellationRequestSource.GuestOnline);
            entity.Property(row => row.Reason).IsRequired();
            entity.Property(row => row.GuestMessage).HasMaxLength(2000);
            entity.Property(row => row.ResolutionNote).HasMaxLength(2000);
            entity.Property(row => row.RequestedAtUtc).IsRequired();
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_ReservationCancellationRequests_Status", "[Status] IN (0, 1, 2)"));
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_ReservationCancellationRequests_RequestSource", "[RequestSource] IN (0, 1)"));
            entity.HasIndex(row => row.ReservationId)
                .IsUnique()
                .HasFilter("[Status] = 0");
            entity.HasIndex(row => new { row.ReservationId, row.RequestedAtUtc, row.Id });
            entity.HasOne(row => row.Reservation).WithMany()
                .HasForeignKey(row => row.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.RequestedByUser).WithMany()
                .HasForeignKey(row => row.RequestedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.ResolvedByUser).WithMany()
                .HasForeignKey(row => row.ResolvedByUserId).OnDelete(DeleteBehavior.NoAction);
        });
    }

    private void EnsureFinancialHistoryIsAppendOnly()
    {
        EnsureWalletHistoryIsImmutable();
        foreach (var entry in ChangeTracker.Entries<BookingSession>().Where(entry => entry.State == EntityState.Modified))
        {
            if (entry.Property(session => session.CurrencyLabel).IsModified)
                throw new InvalidOperationException("Booking currency display titles are immutable after creation.");
        }
        foreach (var entry in ChangeTracker.Entries<ReservationCashbackEntitlement>())
        {
            var granting = entry.State == EntityState.Modified &&
                entry.OriginalValues.GetValue<CashbackEntitlementStatus>(nameof(ReservationCashbackEntitlement.Status)) ==
                    CashbackEntitlementStatus.Pending &&
                entry.Entity.Status == CashbackEntitlementStatus.Granted &&
                entry.Entity.GrantedAtUtc is { Kind: DateTimeKind.Utc } &&
                entry.Entity.GrantedWalletLotId.HasValue && entry.Entity.GrantedWalletEntryId.HasValue &&
                entry.Properties.All(property => !property.IsModified || property.Metadata.Name is
                    (nameof(ReservationCashbackEntitlement.Status) or
                     nameof(ReservationCashbackEntitlement.GrantedAtUtc) or
                     nameof(ReservationCashbackEntitlement.GrantedWalletLotId) or
                     nameof(ReservationCashbackEntitlement.GrantedWalletEntryId) or
                     nameof(BaseEntity.UpdatedAtUtc)));
            if (entry.State == EntityState.Deleted ||
                (entry.State == EntityState.Modified &&
                 !granting &&
                 (entry.OriginalValues.GetValue<CashbackEntitlementStatus>(nameof(ReservationCashbackEntitlement.Status)) !=
                      CashbackEntitlementStatus.Pending ||
                  entry.Entity.Status != CashbackEntitlementStatus.Voided ||
                  entry.Entity.GrantedWalletLotId.HasValue || entry.Entity.GrantedWalletEntryId.HasValue ||
                  entry.Entity.GrantedAtUtc.HasValue ||
                  entry.Properties.Any(property => property.IsModified &&
                      property.Metadata.Name is not (nameof(ReservationCashbackEntitlement.Status) or
                          nameof(BaseEntity.UpdatedAtUtc))))))
                throw new InvalidOperationException("Cashback entitlement history cannot be modified or deleted.");
            if (entry.State == EntityState.Added &&
                (entry.Entity.Status != CashbackEntitlementStatus.Pending ||
                 entry.Entity.GrantedWalletLotId.HasValue || entry.Entity.GrantedWalletEntryId.HasValue ||
                 entry.Entity.GrantedAtUtc.HasValue || entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue))
                throw new InvalidOperationException("New Cashback entitlements must be ungranted Pending records.");
        }
        foreach (var entry in ChangeTracker.Entries<BookingFundingItem>().Where(e => e.State == EntityState.Added))
        {
            var item = entry.Entity;
            if (item.BookingFundingAttempt is null || Entry(item.BookingFundingAttempt).State != EntityState.Added ||
                !ValidWalletAmount(item.GuestPayable) || item.WalletAmount < 0 || item.WalletAmount > item.GuestPayable ||
                item.WalletAmount != decimal.Round(item.WalletAmount, 2) || item.IsDeleted || item.DeletedAtUtc.HasValue)
                throw new InvalidOperationException("Funding items must be created with their immutable checkout plan.");
        }
        foreach (var entry in ChangeTracker.Entries<ReservationWalletFundingAllocation>().Where(e => e.State == EntityState.Added))
        {
            var row = entry.Entity;
            var snapshot = row.ReservationFinancialSnapshot;
            var source = WalletHoldAllocations.Local.SingleOrDefault(a => a.Id == row.WalletHoldAllocationId);
            var attempt = BookingFundingAttempts.Local.SingleOrDefault(a => a.Id == snapshot?.BookingFundingAttemptId);
            var reservation = Reservations.Local.SingleOrDefault(r => r.Id == snapshot?.ReservationId);
            if (snapshot is null || Entry(snapshot).State != EntityState.Added || !ValidWalletAmount(row.Amount) ||
                row.IsDeleted || row.DeletedAtUtc.HasValue || source is null || attempt is null || reservation is null ||
                source.WalletHoldId != attempt.WalletHoldId || source.WalletLotId != row.WalletLotId ||
                source.WalletAccountId != row.WalletAccountId || reservation.BookingSessionId != attempt.BookingSessionId)
                throw new InvalidOperationException("Wallet provenance must be finalized with its original reservation snapshot and consumed hold.");
        }
        foreach (var entry in ChangeTracker.Entries<BookingFundingAttempt>())
        {
            if (entry.State == EntityState.Deleted || (entry.State == EntityState.Modified &&
                (entry.OriginalValues.GetValue<DateTime?>(nameof(BookingFundingAttempt.AppliedAtUtc)).HasValue ||
                 !entry.Entity.AppliedAtUtc.HasValue || entry.Properties.Any(p => p.IsModified &&
                     p.Metadata.Name is not (nameof(BookingFundingAttempt.AppliedAtUtc) or nameof(BookingFundingAttempt.UpdatedAtUtc))))))
                throw new InvalidOperationException("Checkout funding plans are immutable and may only be applied once.");
        }
        foreach (var entry in ChangeTracker.Entries<Reservation>()
                     .Where(entry => entry.State is EntityState.Added or EntityState.Modified))
        {
            var key = entry.Entity.CancellationIdempotencyKey;
            var fingerprint = entry.Entity.CancellationRequestFingerprint;
            if ((key is null) != (fingerprint is null) ||
                (key is not null && (string.IsNullOrWhiteSpace(key) || fingerprint?.Length != 64)))
                throw new InvalidOperationException("Reservation cancellation idempotency key and fingerprint must be a valid pair.");

            if (entry.State == EntityState.Added && entry.Entity.OccupancyOverrideSnapshotJson is { } occupancySnapshot)
            {
                if (entry.Entity.Source != ReservationSource.AdminCreated || occupancySnapshot.Length > 4000)
                    throw new InvalidOperationException("Occupancy override snapshots require a new manual reservation.");
                Kooch.Api.Services.ReservationOccupancyOverride.Validate(
                    Kooch.Api.Services.ReservationOccupancyOverride.Read(occupancySnapshot));
            }
            if (entry.State != EntityState.Modified) continue;
            if (entry.Property(r => r.OccupancyOverrideSnapshotJson).IsModified)
                throw new InvalidOperationException("Reservation occupancy override snapshots are immutable after creation.");
            if (entry.Property(reservation => reservation.CurrencyLabel).IsModified)
                throw new InvalidOperationException("Reservation currency display titles are immutable after creation.");
            if (entry.Property(r => r.CancellationPolicyNameSnapshot).IsModified ||
                entry.Property(r => r.CancellationPolicyDescriptionSnapshot).IsModified ||
                entry.Property(r => r.CancellationFreeDaysSnapshot).IsModified ||
                entry.Property(r => r.CancellationPenaltyPercentageSnapshot).IsModified ||
                entry.Property(r => r.CancellationPolicyCapturedAtUtc).IsModified)
                throw new InvalidOperationException("Reservation cancellation policy snapshots are immutable after creation.");
            if (entry.Property(reservation => reservation.RatePlanNameSnapshot).IsModified ||
                entry.Property(reservation => reservation.MealPlanNameSnapshot).IsModified ||
                entry.Property(reservation => reservation.MealPlanSlugSnapshot).IsModified ||
                entry.Property(reservation => reservation.RatePlanPriceModifierTypeSnapshot).IsModified ||
                entry.Property(reservation => reservation.RatePlanPriceModifierValueSnapshot).IsModified)
                throw new InvalidOperationException("Reservation rate plan snapshots are immutable after creation.");
            var originalKey = entry.OriginalValues.GetValue<string?>(nameof(Reservation.CancellationIdempotencyKey));
            var originalFingerprint = entry.OriginalValues.GetValue<string?>(nameof(Reservation.CancellationRequestFingerprint));
            if (originalKey is not null || originalFingerprint is not null)
            {
                if (key != originalKey || fingerprint != originalFingerprint)
                    throw new InvalidOperationException("Reservation cancellation idempotency metadata is immutable.");
            }
            else if (key is not null &&
                     (entry.OriginalValues.GetValue<ReservationStatus>(nameof(Reservation.Status)) == ReservationStatus.Cancelled ||
                      entry.Entity.Status != ReservationStatus.Cancelled))
                throw new InvalidOperationException("Cancellation idempotency metadata must be set with the cancellation transition.");
        }

        var hasHistoricalMutation = ChangeTracker.Entries()
            .Any(entry =>
                (entry.Entity is ReservationFinancialSnapshot or FinancialEntry or ReservationVoucher or RefundRecord
                    or CancellationFinancialResolution or CancellationSourceDisposition or CancellationCashRefundExecution
                    or BookingFundingItem or ReservationWalletFundingAllocation) &&
                entry.State is EntityState.Modified or EntityState.Deleted);

        if (hasHistoricalMutation)
        {
            throw new InvalidOperationException("Financial history entries are append-only and cannot be modified or deleted.");
        }
        foreach (var entry in ChangeTracker.Entries<CancellationFinancialResolution>().Where(e => e.State == EntityState.Added))
        {
            var resolution = entry.Entity;
            decimal[] amounts = [resolution.GrossPaidAmount, resolution.GuestRefundAmount,
                resolution.FinalPropertyShare, resolution.FinalKoochShare, resolution.GuestWalletRestoreAmount, resolution.ForfeitedAmount];
            // Reject excess precision before SQL Server can round values independently on insert.
            if (amounts.Any(amount => amount < 0 || amount > 9999999999999999.99m ||
                    amount != decimal.Truncate(amount * 100m) / 100m) ||
                resolution.GuestRefundAmount + resolution.GuestWalletRestoreAmount + resolution.ForfeitedAmount +
                resolution.FinalPropertyShare + resolution.FinalKoochShare != resolution.GrossPaidAmount)
                throw new InvalidOperationException("Cancellation allocation must contain nonnegative decimal(18,2) amounts whose sum equals gross paid.");
        }
        foreach (var entry in ChangeTracker.Entries<CancellationSourceDisposition>().Where(e => e.State == EntityState.Added))
        {
            var source = entry.Entity;
            var newResolution = ChangeTracker.Entries<CancellationFinancialResolution>().SingleOrDefault(r =>
                r.State == EntityState.Added && ReferenceEquals(r.Entity, source.Resolution));
            if (newResolution is null || newResolution.Entity.Mode != CancellationFinancialResolutionMode.ManualFundingV2)
                throw new InvalidOperationException("Source history can only be attached to a new V2 resolution.");
            decimal[] values = [source.FundedAmount, source.CashRefundAmount, source.WalletRestoreAmount, source.NotReturnedAmount];
            if (source.IsDeleted || values.Any(v => v < 0 || v > 9999999999999999.99m || decimal.Round(v, 2) != v) ||
                source.FundedAmount <= 0 || source.CashRefundAmount + source.WalletRestoreAmount + source.NotReturnedAmount != source.FundedAmount ||
                source.PaymentId.HasValue == source.ReservationWalletFundingAllocationId.HasValue ||
                (source.PaymentId.HasValue && source.WalletRestoreAmount != 0))
                throw new InvalidOperationException("Cancellation source disposition is inconsistent.");
            if (source.WalletRestoreAmount > 0 && (source.RestoreWalletEntry is null ||
                Entry(source.RestoreWalletEntry).State != EntityState.Added ||
                source.RestoreWalletEntry.Direction != WalletEntryDirection.Credit ||
                source.RestoreWalletEntry.Amount != source.WalletRestoreAmount))
                throw new InvalidOperationException("Wallet restore must insert its matching credit atomically.");
        }
        foreach (var entry in ChangeTracker.Entries<CancellationCashRefundExecution>().Where(e => e.State == EntityState.Added))
            if (entry.Entity.IsDeleted || entry.Entity.Amount <= 0 || entry.Entity.Amount > 9999999999999999.99m ||
                decimal.Round(entry.Entity.Amount, 2) != entry.Entity.Amount)
                throw new InvalidOperationException("Cancellation cash execution must contain a positive decimal(18,2) amount.");
        EnsureSuccessfulPaymentFactsAreImmutable();
        foreach (var entry in ChangeTracker.Entries<Settlement>())
        {
            if (entry.State == EntityState.Modified && entry.Property(settlement => settlement.SettlementNumber).IsModified)
                throw new InvalidOperationException("Settlement reference is immutable.");
            if (entry.State == EntityState.Deleted || (entry.State == EntityState.Modified &&
                (entry.OriginalValues.GetValue<DateTime?>(nameof(Settlement.PaidAtUtc)).HasValue ||
                 entry.OriginalValues.GetValue<DateTime?>(nameof(Settlement.CancelledAtUtc)).HasValue ||
                 entry.Properties.Any(property => property.IsModified && property.Metadata.Name != nameof(Settlement.PaidAtUtc)
                     && property.Metadata.Name != nameof(Settlement.CancelledAtUtc)
                     && property.Metadata.Name != nameof(Settlement.CancelledByUserId)
                     && property.Metadata.Name != nameof(Settlement.CancellationReason)
                     && property.Metadata.Name != nameof(Settlement.UpdatedAtUtc)))))
                throw new InvalidOperationException("Settlement history can only transition once to paid or cancelled.");
            if (entry.State == EntityState.Modified &&
                !entry.OriginalValues.GetValue<DateTime?>(nameof(Settlement.PaidAtUtc)).HasValue &&
                entry.Entity.PaidAtUtc.HasValue &&
                !ChangeTracker.Entries<SettlementPaymentRecord>().Any(payment =>
                    payment.State == EntityState.Added && ReferenceEquals(payment.Entity.Settlement, entry.Entity)))
                throw new InvalidOperationException("A settlement can only become Paid with a payment record.");
            if (entry.State == EntityState.Modified)
            {
                var cancelling = entry.Entity.CancelledAtUtc.HasValue;
                if (cancelling ? entry.Entity.PaidAtUtc.HasValue || string.IsNullOrWhiteSpace(entry.Entity.CancellationReason)
                        || !entry.Collection(settlement => settlement.Items).IsLoaded
                        || entry.Entity.Items.Any(item => item.ReleasedAtUtc != entry.Entity.CancelledAtUtc)
                    : !entry.Entity.PaidAtUtc.HasValue || entry.Entity.CancellationReason != null || entry.Entity.CancelledByUserId.HasValue)
                    throw new InvalidOperationException("Settlement transition metadata is incomplete or inconsistent.");
            }
        }
        foreach (var entry in ChangeTracker.Entries<SettlementPaymentRecord>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new InvalidOperationException("Settlement payment records are immutable.");
            if (entry.State != EntityState.Added) continue;
            var settlement = entry.Entity.Settlement;
            if (settlement is null || Entry(settlement).State != EntityState.Modified ||
                !settlement.PaidAtUtc.HasValue || settlement.PaidAtUtc.Value != entry.Entity.PaidAtUtc ||
                Entry(settlement).OriginalValues.GetValue<DateTime?>(nameof(Settlement.PaidAtUtc)).HasValue ||
                settlement.CancelledAtUtc.HasValue ||
                string.IsNullOrWhiteSpace(entry.Entity.PropertyNameSnapshot) ||
                entry.Entity.PropertyNameSnapshot != entry.Entity.PropertyNameSnapshot.Trim() ||
                entry.Entity.PropertyNameSnapshot.Length > 200 ||
                entry.Entity.PropertyNameSnapshot != settlement.Property?.Name?.Trim() ||
                !Enum.IsDefined(entry.Entity.PaymentMethod) || string.IsNullOrWhiteSpace(entry.Entity.ReferenceNumber) ||
                entry.Entity.RecordedByUserId <= 0 || entry.Entity.RecordedAtUtc == default)
                throw new InvalidOperationException("Settlement payment records can only be created with a valid Paid transition.");
        }
        foreach (var entry in ChangeTracker.Entries<SettlementItem>())
        {
            if (entry.State == EntityState.Added && (entry.Entity.ReleasedAtUtc.HasValue ||
                entry.Entity.Settlement is null || Entry(entry.Entity.Settlement).State != EntityState.Added ||
                string.IsNullOrWhiteSpace(entry.Entity.ReservationNumberSnapshot) ||
                entry.Entity.ReservationNumberSnapshot != entry.Entity.ReservationNumberSnapshot.Trim() ||
                entry.Entity.ReservationNumberSnapshot.Length > 32))
                throw new InvalidOperationException("Active settlement items can only be added with a new settlement.");
            if (entry.State == EntityState.Deleted)
                throw new InvalidOperationException("Settlement item history cannot be deleted.");
            if (entry.State != EntityState.Modified) continue;
            var settlement = entry.Entity.Settlement;
            if (entry.OriginalValues.GetValue<DateTime?>(nameof(SettlementItem.ReleasedAtUtc)).HasValue ||
                !entry.Entity.ReleasedAtUtc.HasValue || settlement is null || Entry(settlement).State != EntityState.Modified ||
                settlement.PaidAtUtc.HasValue || settlement.CancelledAtUtc != entry.Entity.ReleasedAtUtc ||
                Entry(settlement).OriginalValues.GetValue<DateTime?>(nameof(Settlement.CancelledAtUtc)).HasValue ||
                entry.Properties.Any(property => property.IsModified && property.Metadata.Name != nameof(SettlementItem.ReleasedAtUtc)
                    && property.Metadata.Name != nameof(SettlementItem.UpdatedAtUtc)))
                throw new InvalidOperationException("Settlement items can only be released during cancellation; their history is immutable.");
        }
    }

    private void EnsureWalletHistoryIsImmutable()
    {
        EnsureWalletHoldsAreValid();
        EnsureWalletWithdrawalsAreValid();
        foreach (var entry in ChangeTracker.Entries<WalletAccount>())
        {
            if (entry.State == EntityState.Deleted || (entry.State == EntityState.Modified &&
                (entry.Property(account => account.UserId).IsModified ||
                 entry.Property(account => account.Currency).IsModified ||
                 entry.Property(account => account.IsDeleted).IsModified ||
                 entry.Property(account => account.DeletedAtUtc).IsModified)))
                throw new InvalidOperationException("Wallet ownership and currency are immutable; accounts cannot be deleted.");
            if (entry.State == EntityState.Added && (entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue ||
                entry.Entity.Currency.Length != 3 || entry.Entity.Currency.Any(c => c is < 'A' or > 'Z')))
                throw new InvalidOperationException("Wallet account requires a canonical three-letter currency and cannot be deleted.");
        }
        foreach (var entry in ChangeTracker.Entries<WalletLot>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new InvalidOperationException("Wallet lot provenance is immutable.");
            if (entry.State == EntityState.Added && (entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue ||
                !Enum.IsDefined(entry.Entity.SourceType) ||
                entry.Entity.IsWithdrawable != (entry.Entity.SourceType == WalletSourceType.CashReceived)))
                throw new InvalidOperationException("Wallet lot must have valid server-defined funding provenance.");
        }
        foreach (var entry in ChangeTracker.Entries<WalletEntry>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new InvalidOperationException("Wallet ledger entries are append-only.");
            if (entry.State == EntityState.Added && (entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue ||
                !Enum.IsDefined(entry.Entity.Direction) || entry.Entity.Amount <= 0 ||
                entry.Entity.Amount > 9999999999999999.99m ||
                entry.Entity.Amount != decimal.Round(entry.Entity.Amount, 2)))
                throw new InvalidOperationException("Wallet ledger amounts must be positive decimal(18,2) values.");
            if (entry.State == EntityState.Added && entry.Entity.WalletWithdrawalAllocationId.HasValue)
            {
                var allocation = entry.Entity.WalletWithdrawalAllocation;
                if (entry.Entity.Direction != WalletEntryDirection.Debit || allocation is null ||
                    entry.Entity.WalletAccountId != allocation.WalletAccountId ||
                    entry.Entity.WalletLotId != allocation.WalletLotId ||
                    entry.Entity.Amount != allocation.Amount ||
                    !ChangeTracker.Entries<WalletWithdrawalRequest>().Any(request =>
                        request.Entity.Id == allocation.WalletWithdrawalRequestId &&
                        request.State == EntityState.Modified &&
                        request.Entity.Status == WalletWithdrawalStatus.Paid &&
                        entry.Entity.CreatedByUserId == request.Entity.PaidByUserId))
                    throw new InvalidOperationException("Withdrawal debits require an exact Paid allocation transition.");
            }
        }
    }

    private void EnsureWalletHoldsAreValid()
    {
        foreach (var entry in ChangeTracker.Entries<WalletHoldAllocation>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new InvalidOperationException("Wallet hold allocations are immutable.");
            if (entry.State != EntityState.Added) continue;
            var allocation = entry.Entity;
            if (!ValidWalletAmount(allocation.Amount) || allocation.IsDeleted || allocation.DeletedAtUtc.HasValue ||
                allocation.WalletHold is null || Entry(allocation.WalletHold).State != EntityState.Added ||
                allocation.WalletAccountId != allocation.WalletHold.WalletAccountId)
                throw new InvalidOperationException("Allocations must be created with their new hold and wallet account.");
        }
        var consumed = new List<WalletHold>();
        foreach (var entry in ChangeTracker.Entries<WalletHold>())
        {
            if (entry.State == EntityState.Deleted)
                throw new InvalidOperationException("Wallet hold history cannot be deleted.");
            if (entry.State is not (EntityState.Added or EntityState.Modified)) continue;
            var hold = entry.Entity;
            var validState = hold.Status switch
            {
                WalletHoldStatus.Active => hold.ConsumedAtUtc is null && hold.ReleasedAtUtc is null && hold.ExpiredAtUtc is null,
                WalletHoldStatus.Consumed => hold.ConsumedAtUtc.HasValue && hold.ConsumedAtUtc < hold.ExpiresAtUtc &&
                    hold.ReleasedAtUtc is null && hold.ExpiredAtUtc is null,
                WalletHoldStatus.Released => hold.ReleasedAtUtc.HasValue && hold.ReleasedAtUtc < hold.ExpiresAtUtc &&
                    hold.ConsumedAtUtc is null && hold.ExpiredAtUtc is null,
                WalletHoldStatus.Expired => hold.ExpiredAtUtc.HasValue && hold.ExpiredAtUtc >= hold.ExpiresAtUtc &&
                    hold.ConsumedAtUtc is null && hold.ReleasedAtUtc is null,
                _ => false
            };
            if (!ValidWalletAmount(hold.Amount) || hold.IsDeleted || hold.DeletedAtUtc.HasValue || !validState)
                throw new InvalidOperationException("Wallet hold amount and lifecycle metadata are invalid.");
            if (entry.State == EntityState.Added)
            {
                if (hold.Status != WalletHoldStatus.Active || hold.Allocations.Count == 0 ||
                    hold.Allocations.Sum(allocation => allocation.Amount) != hold.Amount ||
                    hold.Allocations.Select(allocation => allocation.WalletLotId).Distinct().Count() != hold.Allocations.Count)
                    throw new InvalidOperationException("A new active hold requires exact, distinct lot allocations.");
                continue;
            }
            if (entry.OriginalValues.GetValue<WalletHoldStatus>(nameof(WalletHold.Status)) != WalletHoldStatus.Active ||
                hold.Status == WalletHoldStatus.Active || entry.Properties.Any(property => property.IsModified &&
                    property.Metadata.Name is not (nameof(WalletHold.Status) or nameof(WalletHold.ConsumedAtUtc) or
                    nameof(WalletHold.ReleasedAtUtc) or nameof(WalletHold.ExpiredAtUtc) or nameof(WalletHold.UpdatedAtUtc))))
                throw new InvalidOperationException("Only an active wallet hold can transition once; its identity and allocation cannot change.");
            if (hold.Status == WalletHoldStatus.Consumed)
            {
                if (!entry.Collection(item => item.Allocations).IsLoaded ||
                    hold.Allocations.Sum(allocation => allocation.Amount) != hold.Amount)
                    throw new InvalidOperationException("Consuming a hold requires all persisted allocations.");
                consumed.Add(hold);
            }
        }
        if (consumed.Count == 0) return;
        var expected = consumed.SelectMany(hold => hold.Allocations)
            .GroupBy(a => (a.WalletAccountId, a.WalletLotId, a.Amount)).ToDictionary(group => group.Key, group => group.Count());
        var actual = ChangeTracker.Entries<WalletEntry>().Where(entry => entry.State == EntityState.Added &&
                entry.Entity.Direction == WalletEntryDirection.Debit)
            .GroupBy(entry => (entry.Entity.WalletAccountId, entry.Entity.WalletLotId, entry.Entity.Amount))
            .ToDictionary(group => group.Key, group => group.Count());
        if (expected.Count != actual.Count || expected.Any(pair => actual.GetValueOrDefault(pair.Key) != pair.Value))
            throw new InvalidOperationException("Hold consumption requires exactly one matching debit per allocation.");
    }

    private static bool ValidWalletAmount(decimal amount) => amount > 0 && amount <= 9999999999999999.99m &&
        amount == decimal.Round(amount, 2);

    private void EnsureWalletWithdrawalsAreValid()
    {
        foreach (var entry in ChangeTracker.Entries<WalletWithdrawalAllocation>())
        {
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new InvalidOperationException("Wallet withdrawal allocations are immutable.");
            if (entry.State != EntityState.Added) continue;
            var allocation = entry.Entity;
            if (!ValidWalletAmount(allocation.Amount) || allocation.IsDeleted || allocation.DeletedAtUtc.HasValue ||
                allocation.WalletWithdrawalRequest is null ||
                Entry(allocation.WalletWithdrawalRequest).State != EntityState.Added ||
                allocation.WalletAccountId != allocation.WalletWithdrawalRequest.WalletAccountId)
                throw new InvalidOperationException("Withdrawal allocations require a new request and its wallet account.");
        }
        foreach (var entry in ChangeTracker.Entries<WalletWithdrawalRequest>())
        {
            if (entry.State == EntityState.Deleted)
                throw new InvalidOperationException("Wallet withdrawal requests cannot be deleted.");
            if (entry.State == EntityState.Modified)
            {
                var reviewed = entry.Entity;
                var originalStatus = entry.OriginalValues.GetValue<WalletWithdrawalStatus>(nameof(WalletWithdrawalRequest.Status));
                if (originalStatus == WalletWithdrawalStatus.Pending &&
                    reviewed.Status is WalletWithdrawalStatus.Approved or WalletWithdrawalStatus.Rejected)
                {
                    if (reviewed.UpdatedByUserId is null || reviewed.PaidAtUtc.HasValue ||
                        reviewed.PaidByUserId.HasValue || reviewed.PayoutMethod.HasValue ||
                        reviewed.PayoutReferenceNumber is not null || reviewed.PayoutNote is not null ||
                        entry.Properties.Any(property => property.IsModified && property.Metadata.Name is not
                            (nameof(WalletWithdrawalRequest.Status) or nameof(BaseEntity.UpdatedAtUtc) or
                             nameof(BaseEntity.UpdatedByUserId))))
                        throw new InvalidOperationException("Only review status and actor can change on a Pending withdrawal.");
                    continue;
                }
                if (originalStatus != WalletWithdrawalStatus.Approved || reviewed.Status != WalletWithdrawalStatus.Paid ||
                    reviewed.PaidAtUtc is not { Kind: DateTimeKind.Utc } || reviewed.PaidByUserId is null ||
                    reviewed.UpdatedByUserId != reviewed.PaidByUserId ||
                    reviewed.PayoutMethod is null || !Enum.IsDefined(reviewed.PayoutMethod.Value) ||
                    string.IsNullOrWhiteSpace(reviewed.PayoutReferenceNumber) ||
                    reviewed.PayoutReferenceNumber.Length > 200 || reviewed.PayoutNote?.Length > 2000 ||
                    entry.Properties.Any(property => property.IsModified && property.Metadata.Name is not
                        (nameof(WalletWithdrawalRequest.Status) or nameof(WalletWithdrawalRequest.PaidAtUtc) or
                         nameof(WalletWithdrawalRequest.PaidByUserId) or nameof(WalletWithdrawalRequest.PayoutMethod) or
                         nameof(WalletWithdrawalRequest.PayoutReferenceNumber) or nameof(WalletWithdrawalRequest.PayoutNote) or
                         nameof(BaseEntity.UpdatedAtUtc) or nameof(BaseEntity.UpdatedByUserId))))
                    throw new InvalidOperationException("Only Approved withdrawals can be paid with immutable execution facts.");
                if (!entry.Collection(request => request.Allocations).IsLoaded || reviewed.Allocations.Count == 0 ||
                    reviewed.Allocations.Sum(allocation => allocation.Amount) != reviewed.Amount ||
                    reviewed.Allocations.Select(allocation => allocation.Id).Distinct().Count() != reviewed.Allocations.Count)
                    throw new InvalidOperationException("Paid withdrawals require their original complete allocations.");
                var debits = ChangeTracker.Entries<WalletEntry>().Where(debit => debit.State == EntityState.Added &&
                    debit.Entity.WalletWithdrawalAllocationId.HasValue &&
                    reviewed.Allocations.Any(allocation => allocation.Id == debit.Entity.WalletWithdrawalAllocationId))
                    .Select(debit => debit.Entity).ToArray();
                if (debits.Length != reviewed.Allocations.Count ||
                    reviewed.Allocations.Any(allocation => debits.Count(debit =>
                        debit.WalletWithdrawalAllocationId == allocation.Id &&
                        debit.WalletAccountId == allocation.WalletAccountId && debit.WalletLotId == allocation.WalletLotId &&
                        debit.Amount == allocation.Amount && debit.Direction == WalletEntryDirection.Debit) != 1))
                    throw new InvalidOperationException("Paid withdrawals require exactly one debit per original allocation.");
                continue;
            }
            if (entry.State != EntityState.Added) continue;
            var request = entry.Entity;
            if ((request.IdempotencyKey is null) != (request.RequestHash is null) ||
                (request.IdempotencyKey is not null &&
                 (string.IsNullOrWhiteSpace(request.IdempotencyKey) || request.IdempotencyKey.Length > 200 ||
                  request.RequestHash!.Length != 64 || request.CreatedByUserId is null or <= 0)))
                throw new InvalidOperationException("Withdrawal idempotency requires a key, hash and authenticated creator.");
            if (!ValidWalletAmount(request.Amount) || request.Status != WalletWithdrawalStatus.Pending ||
                request.RequestedAtUtc == default || request.RequestedAtUtc.Kind != DateTimeKind.Utc ||
                request.PaidAtUtc.HasValue || request.PaidByUserId.HasValue || request.PayoutMethod.HasValue ||
                request.PayoutReferenceNumber is not null || request.PayoutNote is not null ||
                request.IsDeleted || request.DeletedAtUtc.HasValue || request.Allocations.Count == 0 ||
                request.Allocations.Sum(allocation => allocation.Amount) != request.Amount ||
                request.Allocations.Select(allocation => allocation.WalletLotId).Distinct().Count() != request.Allocations.Count)
                throw new InvalidOperationException("A new withdrawal requires exact, distinct lot allocations and Pending status.");
        }
    }

    private static void ConfigureWalletWithdrawals(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WalletWithdrawalRequest>(entity =>
        {
            entity.Property(request => request.Amount).HasPrecision(18, 2);
            entity.Property(request => request.Status).IsConcurrencyToken();
            entity.Property(request => request.PayoutReferenceNumber).HasMaxLength(200);
            entity.Property(request => request.PayoutNote).HasMaxLength(2000);
            entity.Property(request => request.IdempotencyKey).HasMaxLength(200);
            entity.Property(request => request.RequestHash).HasMaxLength(64);
            entity.HasIndex(request => new { request.WalletAccountId, request.CreatedByUserId, request.IdempotencyKey })
                .IsUnique().HasFilter("[IdempotencyKey] IS NOT NULL AND [CreatedByUserId] IS NOT NULL");
            entity.HasAlternateKey(request => new { request.Id, request.WalletAccountId });
            entity.HasIndex(request => new { request.WalletAccountId, request.Status, request.RequestedAtUtc });
            entity.HasOne(request => request.WalletAccount).WithMany()
                .HasForeignKey(request => request.WalletAccountId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(request => request.PaidByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletWithdrawalRequests", table =>
            {
                table.HasCheckConstraint("CK_WalletWithdrawalRequests_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WalletWithdrawalRequests_Idempotency",
                    "([IdempotencyKey] IS NULL AND [RequestHash] IS NULL) OR ([IdempotencyKey] IS NOT NULL AND [RequestHash] IS NOT NULL AND [CreatedByUserId] IS NOT NULL AND [CreatedByUserId] > 0)");
                table.HasCheckConstraint("CK_WalletWithdrawalRequests_Status", "[Status] IN (0, 1, 2, 3, 4)");
                table.HasCheckConstraint("CK_WalletWithdrawalRequests_PayoutFacts",
                    "([Status] = 2 AND [PaidAtUtc] IS NOT NULL AND [PaidByUserId] IS NOT NULL AND [PayoutMethod] IN (0, 1, 2) AND [PayoutReferenceNumber] IS NOT NULL) OR ([Status] <> 2 AND [PaidAtUtc] IS NULL AND [PaidByUserId] IS NULL AND [PayoutMethod] IS NULL AND [PayoutReferenceNumber] IS NULL AND [PayoutNote] IS NULL)");
                table.HasCheckConstraint("CK_WalletWithdrawalRequests_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
        modelBuilder.Entity<WalletWithdrawalAllocation>(entity =>
        {
            entity.Property(allocation => allocation.Amount).HasPrecision(18, 2);
            entity.HasAlternateKey(allocation => new { allocation.Id, allocation.WalletAccountId, allocation.WalletLotId });
            entity.HasIndex(allocation => new { allocation.WalletWithdrawalRequestId, allocation.WalletLotId }).IsUnique();
            entity.HasOne(allocation => allocation.WalletWithdrawalRequest).WithMany(request => request.Allocations)
                .HasForeignKey(allocation => new { allocation.WalletWithdrawalRequestId, allocation.WalletAccountId })
                .HasPrincipalKey(request => new { request.Id, request.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(allocation => allocation.WalletLot).WithMany()
                .HasForeignKey(allocation => new { allocation.WalletLotId, allocation.WalletAccountId })
                .HasPrincipalKey(lot => new { lot.Id, lot.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletWithdrawalAllocations", table =>
            {
                table.HasCheckConstraint("CK_WalletWithdrawalAllocations_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WalletWithdrawalAllocations_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ConfigureWalletHolds(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WalletHold>(entity =>
        {
            entity.Property(hold => hold.Amount).HasPrecision(18, 2);
            entity.Property(hold => hold.Status).IsConcurrencyToken();
            entity.HasAlternateKey(hold => new { hold.Id, hold.WalletAccountId });
            entity.HasIndex(hold => new { hold.WalletAccountId, hold.Status, hold.ExpiresAtUtc });
            entity.HasOne(hold => hold.WalletAccount).WithMany().HasForeignKey(hold => hold.WalletAccountId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletHolds", table =>
            {
                table.HasCheckConstraint("CK_WalletHolds_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WalletHolds_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
                table.HasCheckConstraint("CK_WalletHolds_State", "([Status] = 0 AND [ConsumedAtUtc] IS NULL AND [ReleasedAtUtc] IS NULL AND [ExpiredAtUtc] IS NULL) OR " +
                    "([Status] = 1 AND [ConsumedAtUtc] IS NOT NULL AND [ConsumedAtUtc] < [ExpiresAtUtc] AND [ReleasedAtUtc] IS NULL AND [ExpiredAtUtc] IS NULL) OR " +
                    "([Status] = 2 AND [ReleasedAtUtc] IS NOT NULL AND [ReleasedAtUtc] < [ExpiresAtUtc] AND [ConsumedAtUtc] IS NULL AND [ExpiredAtUtc] IS NULL) OR " +
                    "([Status] = 3 AND [ExpiredAtUtc] IS NOT NULL AND [ExpiredAtUtc] >= [ExpiresAtUtc] AND [ConsumedAtUtc] IS NULL AND [ReleasedAtUtc] IS NULL)");
            });
        });
        modelBuilder.Entity<WalletHoldAllocation>(entity =>
        {
            entity.Property(allocation => allocation.Amount).HasPrecision(18, 2);
            entity.HasIndex(allocation => new { allocation.WalletHoldId, allocation.WalletLotId }).IsUnique();
            entity.HasOne(allocation => allocation.WalletHold).WithMany(hold => hold.Allocations)
                .HasForeignKey(allocation => new { allocation.WalletHoldId, allocation.WalletAccountId })
                .HasPrincipalKey(hold => new { hold.Id, hold.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(allocation => allocation.WalletLot).WithMany()
                .HasForeignKey(allocation => new { allocation.WalletLotId, allocation.WalletAccountId })
                .HasPrincipalKey(lot => new { lot.Id, lot.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletHoldAllocations", table =>
            {
                table.HasCheckConstraint("CK_WalletHoldAllocations_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WalletHoldAllocations_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ConfigureReservationFunding(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<BookingFundingAttempt>(entity =>
        {
            entity.Property(a => a.IdempotencyKey).HasMaxLength(200).IsRequired();
            entity.Property(a => a.RequestHash).HasMaxLength(64).IsRequired();
            entity.Property(a => a.Currency).HasMaxLength(3).IsRequired();
            entity.Property(a => a.AppliedAtUtc).IsConcurrencyToken();
            entity.HasIndex(a => new { a.BookingSessionId, a.IdempotencyKey }).IsUnique();
            entity.HasIndex(a => a.WalletHoldId).IsUnique();
            entity.HasIndex(a => a.PaymentId).IsUnique().HasFilter("[PaymentId] IS NOT NULL");
            entity.HasOne<BookingSession>().WithMany().HasForeignKey(a => a.BookingSessionId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(a => a.WalletHold).WithMany().HasForeignKey(a => a.WalletHoldId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(a => a.Payment).WithMany().HasForeignKey(a => a.PaymentId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("BookingFundingAttempts", t => t.HasCheckConstraint("CK_BookingFundingAttempts_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL"));
        });
        modelBuilder.Entity<BookingFundingItem>(entity =>
        {
            entity.Property(i => i.GuestPayable).HasPrecision(18, 2);
            entity.Property(i => i.WalletAmount).HasPrecision(18, 2);
            entity.HasIndex(i => new { i.BookingFundingAttemptId, i.ReservationId }).IsUnique();
            entity.HasOne(i => i.BookingFundingAttempt).WithMany(a => a.Items).HasForeignKey(i => i.BookingFundingAttemptId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Reservation>().WithMany().HasForeignKey(i => i.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("BookingFundingItems", t =>
            {
                t.HasCheckConstraint("CK_BookingFundingItems_Amounts", "CAST([GuestPayable] AS decimal(18,2)) > 0 AND CAST([WalletAmount] AS decimal(18,2)) >= 0 AND CAST([WalletAmount] AS decimal(18,2)) <= CAST([GuestPayable] AS decimal(18,2))");
                t.HasCheckConstraint("CK_BookingFundingItems_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
        modelBuilder.Entity<WalletHoldAllocation>().HasAlternateKey(a => new { a.Id, a.WalletLotId, a.WalletAccountId });
        modelBuilder.Entity<ReservationWalletFundingAllocation>(entity =>
        {
            entity.Property(a => a.Amount).HasPrecision(18, 2);
            entity.HasIndex(a => new { a.ReservationFinancialSnapshotId, a.WalletHoldAllocationId }).IsUnique();
            entity.HasOne(a => a.ReservationFinancialSnapshot).WithMany().HasForeignKey(a => a.ReservationFinancialSnapshotId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(a => a.WalletHoldAllocation).WithMany()
                .HasForeignKey(a => new { a.WalletHoldAllocationId, a.WalletLotId, a.WalletAccountId })
                .HasPrincipalKey(a => new { a.Id, a.WalletLotId, a.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("ReservationWalletFundingAllocations", t =>
            {
                t.HasCheckConstraint("CK_ReservationWalletFundingAllocations_Amount", "CAST([Amount] AS decimal(18,2)) > 0");
                t.HasCheckConstraint("CK_ReservationWalletFundingAllocations_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ConfigureWalletFoundation(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WalletAccount>(entity =>
        {
            entity.Property(account => account.Currency).HasMaxLength(3).IsRequired();
            entity.Property(account => account.RowVersion).IsRowVersion();
            entity.HasIndex(account => new { account.UserId, account.Currency }).IsUnique();
            entity.HasOne(account => account.User).WithMany().HasForeignKey(account => account.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletAccounts", table =>
            {
                table.HasCheckConstraint("CK_WalletAccounts_CurrencyLength", "[Currency] LIKE '___'");
                table.HasCheckConstraint("CK_WalletAccounts_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
        modelBuilder.Entity<WalletLot>(entity =>
        {
            entity.Property(lot => lot.SourceReference).HasMaxLength(200);
            entity.Property(lot => lot.Reason).HasMaxLength(1000);
            entity.HasAlternateKey(lot => new { lot.Id, lot.WalletAccountId });
            entity.HasIndex(lot => new { lot.WalletAccountId, lot.ExpiresAtUtc });
            entity.HasOne(lot => lot.WalletAccount).WithMany().HasForeignKey(lot => lot.WalletAccountId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(lot => lot.CreatedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletLots", table =>
            {
                table.HasCheckConstraint("CK_WalletLots_Source", "([SourceType] = 0 AND [IsWithdrawable] = 1) OR ([SourceType] = 1 AND [IsWithdrawable] = 0)");
                table.HasCheckConstraint("CK_WalletLots_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
        modelBuilder.Entity<WalletEntry>(entity =>
        {
            entity.Property(entry => entry.Amount).HasPrecision(18, 2);
            entity.HasIndex(entry => entry.WalletWithdrawalAllocationId).IsUnique()
                .HasFilter("[WalletWithdrawalAllocationId] IS NOT NULL");
            entity.HasOne(entry => entry.WalletAccount).WithMany().HasForeignKey(entry => entry.WalletAccountId)
                .OnDelete(DeleteBehavior.NoAction);
            // Prevent an entry from referring to a lot belonging to a different wallet/currency.
            entity.HasOne(entry => entry.WalletLot).WithMany()
                .HasForeignKey(entry => new { entry.WalletLotId, entry.WalletAccountId })
                .HasPrincipalKey(lot => new { lot.Id, lot.WalletAccountId }).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(entry => entry.WalletWithdrawalAllocation).WithMany()
                .HasForeignKey(entry => new { entry.WalletWithdrawalAllocationId, entry.WalletAccountId, entry.WalletLotId })
                .HasPrincipalKey(allocation => new { allocation.Id, allocation.WalletAccountId, allocation.WalletLotId })
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(entry => entry.CreatedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable("WalletEntries", table =>
            {
                table.HasCheckConstraint("CK_WalletEntries_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WalletEntries_Direction", "[Direction] IN (0, 1)");
                table.HasCheckConstraint("CK_WalletEntries_WithdrawalDebit",
                    "[WalletWithdrawalAllocationId] IS NULL OR [Direction] = 1");
                table.HasCheckConstraint("CK_WalletEntries_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private void EnsureSuccessfulPaymentFactsAreImmutable()
    {
        foreach (var entry in ChangeTracker.Entries<Payment>().Where(e =>
                     e.State is EntityState.Modified or EntityState.Deleted))
        {
            if (entry.OriginalValues.GetValue<PaymentStatus>(nameof(Payment.Status)) != PaymentStatus.Successful) continue;
            if (entry.State == EntityState.Deleted || entry.Properties.Any(p => p.IsModified && p.Metadata.Name is
                    nameof(Payment.Amount) or nameof(Payment.Currency) or nameof(Payment.ReservationId) or
                    nameof(Payment.BookingSessionId) or nameof(Payment.Status) or nameof(Payment.IsDeleted)))
                throw new InvalidOperationException("Successful payment monetary facts are immutable.");
        }
        var changedItems = ChangeTracker.Entries<PaymentItem>().Where(e =>
            e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted).ToArray();
        if (changedItems.Length == 0) return;
        var paymentIds = changedItems.SelectMany(e => new[] { e.Entity.PaymentId,
            e.OriginalValues.GetValue<int>(nameof(PaymentItem.PaymentId)) }).Distinct().ToArray();
        // A single lookup also covers unloaded parents; callback/processing metadata stays editable.
        var successfulIds = Payments.IgnoreQueryFilters().AsNoTracking()
            .Where(p => paymentIds.Contains(p.Id) && p.Status == PaymentStatus.Successful)
            .Select(p => p.Id).ToHashSet();
        foreach (var entry in changedItems)
        {
            if (!successfulIds.Contains(entry.Entity.PaymentId) &&
                !successfulIds.Contains(entry.OriginalValues.GetValue<int>(nameof(PaymentItem.PaymentId)))) continue;
            if (entry.State is EntityState.Added or EntityState.Deleted || entry.Properties.Any(p => p.IsModified &&
                    p.Metadata.Name is nameof(PaymentItem.AllocatedAmount) or nameof(PaymentItem.Currency) or
                        nameof(PaymentItem.PaymentId) or nameof(PaymentItem.ReservationId) or nameof(PaymentItem.IsDeleted)))
                throw new InvalidOperationException("Successful payment allocations are immutable.");
        }
    }

    private static void ConfigureUsers(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.Property(user => user.FirstName).HasMaxLength(100).IsRequired();
            entity.Property(user => user.LastName).HasMaxLength(100).IsRequired();
            entity.Property(user => user.Email).HasMaxLength(320);
            entity.Property(user => user.Username).HasMaxLength(100);
            entity.Property(user => user.PasswordHash).HasMaxLength(500).IsRequired();
            entity.Property(user => user.PhoneNumber).HasMaxLength(30);
            entity.Property(user => user.PendingRegistrationNationalCode).HasMaxLength(10);
            entity.Property(user => user.PasswordSetupRequired).HasDefaultValue(false);
            entity.Property(user => user.SecurityStampVersion).HasDefaultValue(0);
            entity.Property(user => user.CanBeRestricted).HasDefaultValue(true);
            entity.HasIndex(user => user.Email)
                .IsUnique()
                .HasFilter("[Email] IS NOT NULL AND [Email] <> ''");
            entity.HasIndex(user => user.PhoneNumber)
                .IsUnique()
                .HasFilter("[PhoneNumber] IS NOT NULL AND [PhoneNumber] <> ''");
            entity.HasOne(user => user.ParentUser)
                .WithMany(user => user.Children)
                .HasForeignKey(user => user.ParentUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigurePasswordSetupTokens(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PasswordSetupToken>(entity =>
        {
            entity.Property(token => token.TokenHash).HasMaxLength(128).IsRequired();
            entity.HasIndex(token => token.TokenHash).IsUnique();
            entity.HasIndex(token => new { token.UserId, token.UsedAtUtc, token.ExpiresAtUtc });
            entity.HasOne(token => token.User)
                .WithMany(user => user.PasswordSetupTokens)
                .HasForeignKey(token => token.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigureMobileOtpCodes(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<MobileOtpCode>(entity =>
        {
            entity.Property(code => code.Mobile).HasMaxLength(30).IsRequired();
            entity.Property(code => code.CodeHash).HasMaxLength(128).IsRequired();
            entity.HasIndex(code => new { code.Mobile, code.CreatedAtUtc });
            entity.HasIndex(code => new { code.Mobile, code.UsedAtUtc, code.ExpiresAtUtc });
            entity.HasOne(code => code.User)
                .WithMany()
                .HasForeignKey(code => code.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurePermissions(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Permission>(entity =>
        {
            entity.Property(permission => permission.Name).HasMaxLength(150).IsRequired();
            entity.Property(permission => permission.Description).HasMaxLength(1000);
            entity.HasAlternateKey(permission => permission.Key);
        });

        modelBuilder.Entity<UserPermission>(entity =>
        {
            entity.HasIndex(permission => new
            {
                permission.UserId,
                permission.PermissionKey
            }).IsUnique().HasFilter(null);
            entity.HasOne(permission => permission.User)
                .WithMany(user => user.UserPermissions)
                .HasForeignKey(permission => permission.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(permission => permission.Permission)
                .WithMany(permission => permission.UserPermissions)
                .HasForeignKey(permission => permission.PermissionKey)
                .HasPrincipalKey(permission => permission.Key)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureNotifications(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<NotificationSubscription>(entity =>
        {
            entity.Property(subscription => subscription.IsEnabled).HasDefaultValue(true);
            entity.HasIndex(subscription => new
            {
                subscription.UserId,
                subscription.PropertyId,
                subscription.EventType,
                subscription.Channel
            }).IsUnique().HasFilter(null);
            entity.HasOne(subscription => subscription.User)
                .WithMany(user => user.NotificationSubscriptions)
                .HasForeignKey(subscription => subscription.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(subscription => subscription.Property)
                .WithMany(property => property.NotificationSubscriptions)
                .HasForeignKey(subscription => subscription.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<NotificationLog>(entity =>
        {
            entity.Property(log => log.Recipient).HasMaxLength(500).IsRequired();
            entity.Property(log => log.Mobile).HasMaxLength(30);
            entity.Property(log => log.Email).HasMaxLength(320);
            entity.Property(log => log.Subject).HasMaxLength(500);
            entity.Property(log => log.Message).HasMaxLength(4000).IsRequired();
            entity.Property(log => log.DataJson).HasMaxLength(4000);
            entity.Property(log => log.DedupeKey).HasMaxLength(240);
            entity.Property(log => log.Error).HasMaxLength(4000);
            entity.HasIndex(log => log.DedupeKey)
                .IsUnique()
                .HasFilter("[DedupeKey] IS NOT NULL");
            entity.HasIndex(log => log.Status);
            entity.HasIndex(log => log.SentAtUtc);
            entity.HasIndex(log => new { log.RecipientUserId, log.CreatedAtUtc, log.Id })
                .IsDescending(false, true, true);
            entity.HasOne(log => log.RecipientUser)
                .WithMany(user => user.NotificationLogs)
                .HasForeignKey(log => log.RecipientUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(log => log.RecipientGuest)
                .WithMany(guest => guest.NotificationLogs)
                .HasForeignKey(log => log.RecipientGuestId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(log => log.Property)
                .WithMany(property => property.NotificationLogs)
                .HasForeignKey(log => log.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(log => log.Reservation)
                .WithMany(reservation => reservation.NotificationLogs)
                .HasForeignKey(log => log.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureUserPropertyAccesses(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<UserPropertyAccess>(entity =>
        {
            entity.Property(access => access.IsActive).HasDefaultValue(true);
            entity.Property(access => access.PermissionMatrixJson).HasDefaultValue("{}");
            entity.HasIndex(access => new { access.UserId, access.PropertyId }).IsUnique();
            entity.HasOne(access => access.User)
                .WithMany(user => user.UserPropertyAccesses)
                .HasForeignKey(access => access.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(access => access.Property)
                .WithMany(property => property.UserPropertyAccesses)
                .HasForeignKey(access => access.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureProperties(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Property>(entity =>
        {
            entity.Property(property => property.Name).HasMaxLength(200).IsRequired();
            entity.Property(property => property.EnglishName).HasMaxLength(200);
            entity.Property(property => property.Slug).HasMaxLength(220).IsRequired();
            entity.Property(property => property.Description).HasMaxLength(4000);
            entity.Property(property => property.SeoTitle).HasMaxLength(200);
            entity.Property(property => property.SeoDescription).HasMaxLength(500);
            entity.Property(property => property.Address).HasMaxLength(500).IsRequired();
            entity.Property(property => property.City).HasMaxLength(100).IsRequired();
            entity.Property(property => property.Country).HasMaxLength(100).IsRequired();
            entity.Property(property => property.Latitude).HasPrecision(9, 6);
            entity.Property(property => property.Longitude).HasPrecision(9, 6);
            entity.Property(property => property.TotalAreaM2).HasPrecision(12, 2);
            entity.Property(property => property.LandAreaM2).HasPrecision(12, 2);
            entity.Property(property => property.ChildPrice).HasPrecision(18, 2);
            entity.Property(property => property.ExtraGuestPrice).HasPrecision(18, 2);
            entity.Property(property => property.RegularReceptionFrom).HasColumnType("time");
            entity.Property(property => property.RegularReceptionUntil).HasColumnType("time");
            entity.Property(property => property.SameNightInstantBookingTime).HasColumnType("time");
            entity.Property(property => property.SameNightInstantBookingDayOffset).HasColumnType("smallint");
            entity.Property(property => property.SameNightFinalBookingTime).HasColumnType("time");
            entity.Property(property => property.SameNightFinalBookingDayOffset).HasColumnType("smallint");
            entity.HasIndex(property => property.Slug).IsUnique();
            entity.HasOne(property => property.Owner)
                .WithMany(user => user.OwnedProperties)
                .HasForeignKey(property => property.OwnerId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(property => property.Destination)
                .WithMany(destination => destination.Properties)
                .HasForeignKey(property => property.DestinationId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(property => property.DefaultMealPlan)
                .WithMany(mealPlan => mealPlan.DefaultProperties)
                .HasForeignKey(property => property.DefaultMealPlanId)
                .OnDelete(DeleteBehavior.Restrict);
                entity.Property(property => property.HasSeparateForeignPricing).HasDefaultValue(false);
            entity.Property(property => property.ShowGuestPhoneToPropertyUsers).HasDefaultValue(false);
        });

        modelBuilder.Entity<PropertyHighlight>(entity =>
        {
            entity.Property(highlight => highlight.Slug).HasMaxLength(150).IsRequired();
            entity.Property(highlight => highlight.Title).HasMaxLength(200).IsRequired();
            entity.Property(highlight => highlight.Description).HasMaxLength(1000);
            entity.Property(highlight => highlight.Icon).HasMaxLength(100);
            entity.HasIndex(highlight => new { highlight.PropertyId, highlight.Slug }).IsUnique();
            entity.HasOne(highlight => highlight.Property)
                .WithMany(property => property.Highlights)
                .HasForeignKey(highlight => highlight.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PropertyWarning>(entity =>
        {
            entity.Property(warning => warning.Title).HasMaxLength(200).IsRequired();
            entity.Property(warning => warning.Description).HasMaxLength(1000);
            entity.HasOne(warning => warning.Property)
                .WithMany(property => property.Warnings)
                .HasForeignKey(warning => warning.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<NearbyPlace>(entity =>
        {
            entity.Property(place => place.Title).HasMaxLength(200).IsRequired();
            entity.Property(place => place.Description).HasMaxLength(1000);
            entity.Property(place => place.Latitude).HasPrecision(9, 6);
            entity.Property(place => place.Longitude).HasPrecision(9, 6);
            entity.Property(place => place.IsActive).HasDefaultValue(true);
            entity.HasIndex(place => new { place.PropertyId, place.Category });
            entity.HasIndex(place => new { place.PropertyId, place.Title });
            entity.HasOne(place => place.Property)
                .WithMany(property => property.NearbyPlaces)
                .HasForeignKey(place => place.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurePropertyCommonAreas(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertyCommonArea>(entity =>
        {
            entity.Property(area => area.Name).HasMaxLength(200).IsRequired();
            entity.Property(area => area.Description).HasMaxLength(1000);
            entity.HasIndex(area => new { area.PropertyId, area.SortOrder });
            entity.HasOne(area => area.Property)
                .WithMany(property => property.CommonAreas)
                .HasForeignKey(area => area.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurePropertyViews(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertyView>(entity =>
        {
            entity.HasIndex(view => new { view.PropertyId, view.ViewType }).IsUnique();
            entity.HasOne(view => view.Property)
                .WithMany(property => property.Views)
                .HasForeignKey(view => view.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurePropertyDescriptionSections(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertyDescriptionSection>(entity =>
        {
            entity.Property(section => section.Title).HasMaxLength(200).IsRequired();
            entity.Property(section => section.Content).HasMaxLength(4000).IsRequired();
            entity.HasIndex(section => new { section.PropertyId, section.SectionType, section.SortOrder });
            entity.HasOne(section => section.Property)
                .WithMany(property => property.DescriptionSections)
                .HasForeignKey(section => section.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigureDestinationsAndSeo(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Destination>(entity =>
        {
            entity.Property(destination => destination.Name).HasMaxLength(200).IsRequired();
            entity.Property(destination => destination.Slug).HasMaxLength(220).IsRequired();
            entity.Property(destination => destination.Country).HasMaxLength(100);
            entity.Property(destination => destination.Latitude).HasPrecision(9, 6);
            entity.Property(destination => destination.Longitude).HasPrecision(9, 6);
            entity.HasIndex(destination => destination.Slug).IsUnique();
            entity.HasOne(destination => destination.ParentDestination)
                .WithMany(destination => destination.Children)
                .HasForeignKey(destination => destination.ParentDestinationId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<DefaultNearbyPlace>(entity =>
        {
            entity.Property(place => place.Title).HasMaxLength(200).IsRequired();
            entity.Property(place => place.Description).HasMaxLength(1000);
            entity.Property(place => place.Latitude).HasPrecision(9, 6);
            entity.Property(place => place.Longitude).HasPrecision(9, 6);
            entity.Property(place => place.IsActive).HasDefaultValue(true);
            entity.HasIndex(place => new { place.DestinationId, place.Title }).IsUnique();
            entity.HasOne(place => place.Destination)
                .WithMany(destination => destination.DefaultNearbyPlaces)
                .HasForeignKey(place => place.DestinationId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<SeoMetadata>(entity =>
        {
            entity.Property(metadata => metadata.PageKey).HasMaxLength(200);
            entity.Property(metadata => metadata.Title).HasMaxLength(200).IsRequired();
            entity.Property(metadata => metadata.Description).HasMaxLength(500).IsRequired();
            entity.Property(metadata => metadata.Keywords).HasMaxLength(1000);
            entity.Property(metadata => metadata.CanonicalUrl).HasMaxLength(2000);
            entity.Property(metadata => metadata.OpenGraphImageUrl).HasMaxLength(2000);
            entity.HasIndex(metadata => metadata.PropertyId).IsUnique()
                .HasFilter("[PropertyId] IS NOT NULL");
            entity.HasIndex(metadata => metadata.DestinationId).IsUnique()
                .HasFilter("[DestinationId] IS NOT NULL");
            entity.HasIndex(metadata => metadata.PageKey).IsUnique()
                .HasFilter("[PageKey] IS NOT NULL");
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_SeoMetadata_Target",
                "(CASE WHEN [PropertyId] IS NULL THEN 0 ELSE 1 END + CASE WHEN [DestinationId] IS NULL THEN 0 ELSE 1 END + CASE WHEN [PageKey] IS NULL THEN 0 ELSE 1 END) = 1"));
            entity.HasOne(metadata => metadata.Property)
                .WithOne(property => property.SeoMetadata)
                .HasForeignKey<SeoMetadata>(metadata => metadata.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(metadata => metadata.Destination)
                .WithOne(destination => destination.SeoMetadata)
                .HasForeignKey<SeoMetadata>(metadata => metadata.DestinationId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureRoomTypes(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<RoomType>(entity =>
        {
            entity.Property(roomType => roomType.Name).HasMaxLength(150).IsRequired();
            entity.Property(roomType => roomType.EnglishName).HasMaxLength(150);
            entity.Property(roomType => roomType.Slug).HasMaxLength(170).IsRequired();
            entity.Property(roomType => roomType.Description).HasMaxLength(3000);
            entity.Property(roomType => roomType.SeoTitle).HasMaxLength(200);
            entity.Property(roomType => roomType.SeoDescription).HasMaxLength(500);
            entity.Property(roomType => roomType.Notes).HasMaxLength(2000);
            entity.Property(roomType => roomType.BasePrice).HasPrecision(18, 2);
            entity.Property(roomType => roomType.RoomKind).IsRequired();
            entity.HasIndex(roomType => new { roomType.PropertyId, roomType.Slug }).IsUnique();
            entity.HasOne(roomType => roomType.Property)
                .WithMany(property => property.RoomTypes)
                .HasForeignKey(roomType => roomType.PropertyId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(roomType => roomType.DefaultMealPlan)
                .WithMany(mealPlan => mealPlan.DefaultRoomTypes)
                .HasForeignKey(roomType => roomType.DefaultMealPlanId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureRooms(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Room>(entity =>
        {
            entity.Property(room => room.Name).HasMaxLength(100).IsRequired();
            entity.Property(room => room.EnglishName).HasMaxLength(100);
            entity.Property(room => room.Description).HasMaxLength(3000);
            entity.Property(room => room.Notes).HasMaxLength(2000);
            entity.HasIndex(room => new { room.RoomTypeId, room.Name }).IsUnique();
            entity.HasOne(room => room.RoomType)
                .WithMany(roomType => roomType.Rooms)
                .HasForeignKey(room => room.RoomTypeId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureBeds(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<BedType>(entity =>
        {
            entity.Property(bedType => bedType.Name).HasMaxLength(150).IsRequired();
            entity.Property(bedType => bedType.Slug).HasMaxLength(170).IsRequired();
            entity.Property(bedType => bedType.Icon).HasMaxLength(100);
            entity.HasIndex(bedType => bedType.Slug).IsUnique();
        });

        modelBuilder.Entity<RoomTypeBed>(entity =>
        {
            entity.HasIndex(configuration => new { configuration.RoomTypeId, configuration.BedTypeId }).IsUnique();
            entity.HasOne(configuration => configuration.RoomType)
                .WithMany(roomType => roomType.BedConfigurations)
                .HasForeignKey(configuration => configuration.RoomTypeId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(configuration => configuration.BedType)
                .WithMany(bedType => bedType.RoomTypeBeds)
                .HasForeignKey(configuration => configuration.BedTypeId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureAvailability(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Availability>(entity =>
        {
            entity.Property(availability => availability.Price).HasPrecision(18, 2);
            entity.Property(availability => availability.OriginalPrice).HasPrecision(18, 2);
            entity.Property(availability => availability.RowVersion).IsRowVersion();
            entity.HasIndex(availability => new { availability.RoomTypeId, availability.Date }).IsUnique();
            entity.HasIndex(availability => new
            {
                availability.RoomTypeId,
                availability.Date,
                availability.Status
            });
            entity.HasOne(availability => availability.RoomType)
                .WithMany(roomType => roomType.Availability)
                .HasForeignKey(availability => availability.RoomTypeId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureRoomDailyPrices(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<RoomDailyPrice>(entity =>
        {
            entity.Property(price => price.GuestType)
                .HasConversion<string>()
                .HasMaxLength(20)
                .HasDefaultValue(PricingGuestType.Iranian);
            entity.Property(price => price.BasePrice).HasPrecision(18, 2);
            entity.HasIndex(price => new { price.RoomTypeId, price.Date, price.GuestType }).IsUnique();
            entity.HasOne(price => price.RoomType)
                .WithMany(roomType => roomType.DailyPrices)
                .HasForeignKey(price => price.RoomTypeId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<RoomDailyPriceHistory>(entity =>
        {
            entity.HasIndex(history => new { history.AuditLogId, history.AffectedDateFrom, history.Id });
            entity.HasOne(history => history.AuditLog)
                .WithMany()
                .HasForeignKey(history => history.AuditLogId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.Property(history => history.GuestType)
                .HasConversion<string>()
                .HasMaxLength(20)
                .HasDefaultValue(PricingGuestType.Iranian);
            entity.Property(history => history.OldBasePrice).HasPrecision(18, 2);
            entity.Property(history => history.NewBasePrice).HasPrecision(18, 2);
            entity.Property(history => history.OldChildPrice).HasPrecision(18, 2);
            entity.Property(history => history.NewChildPrice).HasPrecision(18, 2);
            entity.Property(history => history.OldExtraGuestPrice).HasPrecision(18, 2);
            entity.Property(history => history.NewExtraGuestPrice).HasPrecision(18, 2);
            entity.HasIndex(history => new { history.PropertyId, history.ChangedAtUtc });
            entity.HasIndex(history => new { history.RoomTypeId, history.GuestType, history.ChangedAtUtc });
            entity.HasOne(history => history.RoomType)
                .WithMany(roomType => roomType.DailyPriceHistory)
                .HasForeignKey(history => history.RoomTypeId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(history => history.User)
                .WithMany()
                .HasForeignKey(history => history.ChangedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureCoupons(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Coupon>(entity =>
        {
            entity.Property(coupon => coupon.Code).HasMaxLength(64).IsRequired();
            entity.Property(coupon => coupon.Title).HasMaxLength(150).IsRequired();
            entity.Property(coupon => coupon.Description).HasMaxLength(1000);
            entity.Property(coupon => coupon.Percentage).HasPrecision(5, 2);
            entity.Property(coupon => coupon.Amount).HasPrecision(18, 2);
            entity.Property(coupon => coupon.MinimumOrderAmount).HasPrecision(18, 2);
            entity.HasIndex(coupon => coupon.Code).IsUnique();
            entity.HasIndex(coupon => new { coupon.IsActive, coupon.StartDate, coupon.EndDate });
        });

        modelBuilder.Entity<CouponUsage>(entity =>
        {
            entity.Property(usage => usage.DiscountAmount).HasPrecision(18, 2);
            entity.HasIndex(usage => new { usage.CouponId, usage.UserId });
            entity.HasIndex(usage => usage.ReservationId);
            entity.HasOne(usage => usage.Coupon).WithMany(coupon => coupon.Usages)
                .HasForeignKey(usage => usage.CouponId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(usage => usage.User).WithMany()
                .HasForeignKey(usage => usage.UserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(usage => usage.Reservation).WithMany()
                .HasForeignKey(usage => usage.ReservationId).OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureAuditLogs(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AuditLog>(entity =>
        {
            entity.Property(log => log.Action)
                .HasConversion<string>()
                .HasMaxLength(60)
                .IsRequired();
            entity.Property(log => log.EntityType).HasMaxLength(100).IsRequired();
            entity.Property(log => log.EntityName).HasMaxLength(300);
            entity.Property(log => log.Description).HasMaxLength(1000);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_AuditLogs_PreviousValuesJson",
                    "[PreviousValuesJson] IS NULL OR ISJSON([PreviousValuesJson]) = 1");
                table.HasCheckConstraint("CK_AuditLogs_NewValuesJson",
                    "[NewValuesJson] IS NULL OR ISJSON([NewValuesJson]) = 1");
            });
            entity.HasIndex(log => new { log.OccurredAtUtc, log.Id }).IsDescending(true, true);
            entity.HasIndex(log => new { log.Action, log.OccurredAtUtc, log.Id }).IsDescending(false, true, true);
            entity.HasIndex(log => new { log.PropertyId, log.OccurredAtUtc });
            entity.HasIndex(log => new { log.UserId, log.OccurredAtUtc });
            entity.HasIndex(log => new { log.EntityType, log.EntityId });
            entity.HasOne(log => log.User)
                .WithMany()
                .HasForeignKey(log => log.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(log => log.Property)
                .WithMany()
                .HasForeignKey(log => log.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureHolidayCalendar(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<HolidayCalendarDay>(entity =>
        {
            entity.ToTable(table =>
            {
                table.HasCheckConstraint(
                    "CK_HolidayCalendarDays_DayOfWeek",
                    "[DayOfWeek] BETWEEN 0 AND 6");
                table.HasCheckConstraint(
                    "CK_HolidayCalendarDays_HolidayClassification",
                    "([IsWeeklyHoliday] = 1 AND [IsOfficialHoliday] = 0 AND [DayOfWeek] = 5) OR " +
                    "([IsWeeklyHoliday] = 0 AND [IsOfficialHoliday] = 1 AND [DayOfWeek] <> 5)");
            });
            entity.Property(day => day.ProviderName).HasMaxLength(100).IsRequired();
            entity.HasIndex(day => day.GregorianDate).IsUnique();
            entity.HasIndex(day => new { day.SolarYear, day.SolarMonth, day.SolarDay }).IsUnique();
            entity.HasIndex(day => new { day.SolarYear, day.SolarMonth });
            entity.HasMany(day => day.Occasions)
                .WithOne(occasion => occasion.HolidayCalendarDay)
                .HasForeignKey(occasion => occasion.HolidayCalendarDayId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(day => day.Override)
                .WithOne(dayOverride => dayOverride.HolidayCalendarDay)
                .HasForeignKey<HolidayCalendarDayOverride>(dayOverride => dayOverride.HolidayCalendarDayId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<HolidayCalendarOccasion>(entity =>
        {
            entity.Property(occasion => occasion.Title).HasMaxLength(512).IsRequired();
            entity.Property(occasion => occasion.NormalizedTitle).HasMaxLength(512).IsRequired();
            entity.HasIndex(occasion => occasion.HolidayCalendarDayId);
            entity.HasIndex(occasion => new
            {
                occasion.HolidayCalendarDayId,
                occasion.Source,
                occasion.NormalizedTitle
            }).IsUnique();
        });

        modelBuilder.Entity<HolidayCalendarDayOverride>(entity =>
        {
            entity.Property(dayOverride => dayOverride.Note).HasMaxLength(1000);
            entity.HasIndex(dayOverride => dayOverride.HolidayCalendarDayId).IsUnique();
        });

        modelBuilder.Entity<HolidayCalendarSyncState>(entity =>
        {
            entity.Property(state => state.ProviderName).HasMaxLength(100).IsRequired();
            entity.Property(state => state.LastResponseHash).HasMaxLength(128);
            entity.Property(state => state.LastErrorSummary).HasMaxLength(1000);
            entity.Property(state => state.LeaseOwner).HasMaxLength(200);
            entity.Property(state => state.RowVersion).IsRowVersion();
            entity.HasIndex(state => state.ProviderName).IsUnique();
        });
    }

    private static void ConfigurePropertySettings(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertySetting>(entity =>
        {
            entity.Property(setting => setting.Name).HasMaxLength(150).IsRequired();
            entity.Property(setting => setting.Slug).HasMaxLength(170).IsRequired();
            entity.Property(setting => setting.IsActive).HasDefaultValue(true);
            entity.HasIndex(setting => setting.Slug).IsUnique();
        });

        modelBuilder.Entity<PropertySettingAssignment>(entity =>
        {
            entity.HasIndex(assignment => new { assignment.PropertyId, assignment.PropertySettingId })
                .IsUnique();
            entity.HasIndex(assignment => new { assignment.PropertySettingId, assignment.PropertyId });
            entity.HasOne(assignment => assignment.Property)
                .WithMany(property => property.PropertySettingAssignments)
                .HasForeignKey(assignment => assignment.PropertyId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(assignment => assignment.PropertySetting)
                .WithMany(setting => setting.PropertyAssignments)
                .HasForeignKey(assignment => assignment.PropertySettingId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureBookingSessions(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<BookingSession>(entity =>
        {
            entity.Property(session => session.CommissionType).HasColumnType("int");
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_BookingSessions_CommissionType",
                "[CommissionType] IS NULL OR [CommissionType] IN (0, 1, 2)"));
            entity.Property(item => item.TravelerSnapshotKind).HasColumnType("tinyint");
            entity.Property(item => item.TravelerFirstNameSnapshot).HasMaxLength(100);
            entity.Property(item => item.TravelerLastNameSnapshot).HasMaxLength(100);
            entity.Property(item => item.TravelerMobileSnapshot).HasMaxLength(30);
            entity.Property(item => item.TravelerEmailSnapshot).HasMaxLength(320);
            entity.Property(item => item.TravelerNationalCodeSnapshot).HasMaxLength(20);
            entity.Property(item => item.TravelerSnapshotCapturedAtUtc).HasColumnType("datetime2(7)");
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_BookingSessions_TravelerSnapshot",
                "([TravelerSnapshotKind] IS NULL AND [TravelerFirstNameSnapshot] IS NULL AND [TravelerLastNameSnapshot] IS NULL AND [TravelerMobileSnapshot] IS NULL AND [TravelerEmailSnapshot] IS NULL AND [TravelerNationalCodeSnapshot] IS NULL AND [TravelerSnapshotCapturedAtUtc] IS NULL) OR ([TravelerSnapshotKind] IS NOT NULL AND [TravelerSnapshotKind] IN (1, 2) AND [TravelerSnapshotCapturedAtUtc] IS NOT NULL AND [TravelerFirstNameSnapshot] IS NOT NULL AND LEN(LTRIM(RTRIM([TravelerFirstNameSnapshot]))) > 0 AND [TravelerLastNameSnapshot] IS NOT NULL AND LEN(LTRIM(RTRIM([TravelerLastNameSnapshot]))) > 0)"));
            entity.Property(session => session.SessionCode).HasMaxLength(32).IsRequired();
            entity.Property(session => session.Currency).HasMaxLength(3).IsRequired();
            entity.Property(session => session.ExpectedArrivalTime).HasColumnType("time");
            entity.Property(session => session.ExpectedArrivalDayOffset).HasColumnType("tinyint");
            entity.Property(session => session.ReceptionCoordinationRequired).HasDefaultValue(false);
            entity.Property(session => session.ReceptionCoordinationAcknowledgedAtUtc).HasColumnType("datetime2");
            entity.Property(session => session.IdempotencyKey).HasMaxLength(200);
            entity.Property(session => session.RequestHash).HasMaxLength(128);
            entity.Property(session => session.RowVersion).IsRowVersion();
            entity.HasIndex(session => session.SessionCode).IsUnique();
            entity.HasIndex(session => session.ClientId);
            entity.HasIndex(session => session.GuestId);
            entity.HasIndex(session => session.PropertyId);
            entity.HasIndex(session => new { session.ClientId, session.IdempotencyKey })
                .IsUnique()
                .HasFilter("[IdempotencyKey] IS NOT NULL AND [IdempotencyKey] <> ''");
            entity.HasOne(session => session.Client)
                .WithMany(user => user.BookingSessions)
                .HasForeignKey(session => session.ClientId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(session => session.Guest)
                .WithMany(guest => guest.BookingSessions)
                .HasForeignKey(session => session.GuestId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(session => session.Property)
                .WithMany(property => property.BookingSessions)
                .HasForeignKey(session => session.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<PropertyReservationFollowUpRecipient>(entity =>
        {
            entity.Property(recipient => recipient.IsActive).HasDefaultValue(true);
            entity.HasIndex(recipient => new { recipient.PropertyId, recipient.UserId }).IsUnique();
            entity.HasIndex(recipient => new { recipient.PropertyId, recipient.IsActive });
            entity.HasOne(recipient => recipient.Property)
                .WithMany(property => property.ReservationFollowUpRecipients)
                .HasForeignKey(recipient => recipient.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(recipient => recipient.User)
                .WithMany(user => user.ReservationFollowUpAssignments)
                .HasForeignKey(recipient => recipient.UserId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureReservations(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Reservation>(entity =>
        {
            entity.Property(item => item.TravelerSnapshotKind).HasColumnType("tinyint");
            entity.Property(item => item.TravelerFirstNameSnapshot).HasMaxLength(100);
            entity.Property(item => item.TravelerLastNameSnapshot).HasMaxLength(100);
            entity.Property(item => item.TravelerMobileSnapshot).HasMaxLength(30);
            entity.Property(item => item.TravelerEmailSnapshot).HasMaxLength(320);
            entity.Property(item => item.TravelerNationalCodeSnapshot).HasMaxLength(20);
            entity.Property(item => item.TravelerSnapshotCapturedAtUtc).HasColumnType("datetime2(7)");
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_Reservations_TravelerSnapshot",
                "([TravelerSnapshotKind] IS NULL AND [TravelerFirstNameSnapshot] IS NULL AND [TravelerLastNameSnapshot] IS NULL AND [TravelerMobileSnapshot] IS NULL AND [TravelerEmailSnapshot] IS NULL AND [TravelerNationalCodeSnapshot] IS NULL AND [TravelerSnapshotCapturedAtUtc] IS NULL) OR ([TravelerSnapshotKind] IS NOT NULL AND [TravelerSnapshotKind] IN (1, 2) AND [TravelerSnapshotCapturedAtUtc] IS NOT NULL AND [TravelerFirstNameSnapshot] IS NOT NULL AND LEN(LTRIM(RTRIM([TravelerFirstNameSnapshot]))) > 0 AND [TravelerLastNameSnapshot] IS NOT NULL AND LEN(LTRIM(RTRIM([TravelerLastNameSnapshot]))) > 0)"));
            entity.Property(reservation => reservation.RatePlanNameSnapshot).HasMaxLength(150);
            entity.Property(reservation => reservation.OccupancyOverrideSnapshotJson).HasMaxLength(4000);
            entity.Property(r => r.CancellationPolicyNameSnapshot).HasMaxLength(150);
            entity.Property(r => r.CancellationPolicyDescriptionSnapshot).HasMaxLength(3000);
            entity.Property(r => r.CancellationPenaltyPercentageSnapshot).HasPrecision(5, 2);
            entity.Property(reservation => reservation.MealPlanNameSnapshot).HasMaxLength(150);
            entity.Property(reservation => reservation.MealPlanSlugSnapshot).HasMaxLength(170);
            entity.Property(reservation => reservation.RatePlanPriceModifierValueSnapshot).HasPrecision(18, 2);
            entity.Property(reservation => reservation.TotalPrice).HasPrecision(18, 2);
            entity.Property(reservation => reservation.BaseAmount).HasPrecision(18, 2);
            entity.Property(reservation => reservation.DiscountAmount).HasPrecision(18, 2);
            entity.Property(reservation => reservation.ExtraGuestAmount).HasPrecision(18, 2);
            entity.Property(reservation => reservation.ServiceFeeAmount).HasPrecision(18, 2);
            entity.Property(reservation => reservation.ManualAdjustment).HasPrecision(18, 2);
            entity.Property(reservation => reservation.FinalAmount).HasPrecision(18, 2);
            entity.Property(reservation => reservation.Currency).HasMaxLength(3).IsRequired();
            entity.Property(reservation => reservation.CommissionType).HasDefaultValue(CommissionType.Direct);
            entity.Property(reservation => reservation.ReservationNumber).HasMaxLength(32);
            entity.Property(reservation => reservation.GuestNote).HasMaxLength(2000);
            entity.Property(reservation => reservation.CancellationNote).HasMaxLength(2000);
            entity.Property(reservation => reservation.CancellationIdempotencyKey).HasMaxLength(200);
            entity.Property(reservation => reservation.CancellationRequestFingerprint).HasMaxLength(64);
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_Reservations_CancellationIdempotencyPair",
                "([CancellationIdempotencyKey] IS NULL AND [CancellationRequestFingerprint] IS NULL) OR ([CancellationIdempotencyKey] IS NOT NULL AND [CancellationRequestFingerprint] IS NOT NULL)"));
            entity.Property(reservation => reservation.RowVersion).IsRowVersion();
            entity.HasIndex(reservation => reservation.BookingSessionId);
            entity.HasIndex(reservation => new
            {
                reservation.PropertyId,
                reservation.CheckInDate,
                reservation.CheckOutDate
            });
            entity.HasIndex(reservation => new
            {
                reservation.RoomTypeId,
                reservation.CheckInDate,
                reservation.CheckOutDate,
                reservation.Status
            });
            entity.HasIndex(reservation => reservation.ClientId);
            entity.HasIndex(reservation => reservation.GuestId);
            entity.HasIndex(reservation => reservation.ReservationNumber)
                .IsUnique()
                .HasFilter("[ReservationNumber] IS NOT NULL AND [ReservationNumber] <> ''");
            entity.HasIndex(reservation => reservation.CancellationIdempotencyKey)
                .IsUnique()
                .HasFilter("[CancellationIdempotencyKey] IS NOT NULL");
            entity.HasIndex(reservation => reservation.Status);
            entity.HasIndex(reservation => new { reservation.Status, reservation.HoldUntilUtc });
            entity.HasIndex(reservation => new { reservation.Status, reservation.ApprovalExpiresAtUtc });
            entity.HasIndex(reservation => new { reservation.Status, reservation.PaymentExpiresAtUtc });
            entity.HasOne(reservation => reservation.BookingSession)
                .WithMany(session => session.Reservations)
                .HasForeignKey(reservation => reservation.BookingSessionId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.Client)
                .WithMany(user => user.Reservations)
                .HasForeignKey(reservation => reservation.ClientId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.ApprovedByUser)
                .WithMany()
                .HasForeignKey(reservation => reservation.ApprovedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.CancelledByUser)
                .WithMany()
                .HasForeignKey(reservation => reservation.CancelledByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.Guest)
                .WithMany(guest => guest.Reservations)
                .HasForeignKey(reservation => reservation.GuestId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.Property)
                .WithMany(property => property.Reservations)
                .HasForeignKey(reservation => reservation.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.RoomType)
                .WithMany(roomType => roomType.Reservations)
                .HasForeignKey(reservation => reservation.RoomTypeId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.Room)
                .WithMany(room => room.Reservations)
                .HasForeignKey(reservation => reservation.RoomId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(reservation => reservation.RatePlan)
                .WithMany(ratePlan => ratePlan.Reservations)
                .HasForeignKey(reservation => reservation.RatePlanId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureGuests(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Guest>(entity =>
        {
            entity.Property(guest => guest.FirstName).HasMaxLength(100).IsRequired();
            entity.Property(guest => guest.LastName).HasMaxLength(100).IsRequired();
            entity.Property(guest => guest.Mobile).HasMaxLength(30);
            entity.Property(guest => guest.NormalizedMobile).HasMaxLength(30);
            entity.Property(guest => guest.Email).HasMaxLength(320);
            entity.Property(guest => guest.NormalizedEmail).HasMaxLength(320);
            entity.Property(guest => guest.NationalCode).HasMaxLength(20);
            entity.Property(guest => guest.PassportNumber).HasMaxLength(50);
            entity.Property(guest => guest.Nationality).HasMaxLength(100);
            entity.Property(guest => guest.Gender).HasMaxLength(50);
            entity.Property(guest => guest.Address).HasMaxLength(1000);
            entity.Property(guest => guest.Notes).HasMaxLength(2000);
            entity.HasIndex(guest => guest.UserId)
                .IsUnique()
                .HasFilter("[UserId] IS NOT NULL");
            entity.HasIndex(guest => guest.NormalizedMobile);
            entity.HasIndex(guest => guest.NormalizedEmail);
            entity.HasIndex(guest => guest.NationalCode)
                .IsUnique()
                .HasFilter("[NationalCode] IS NOT NULL");
            entity.HasIndex(guest => new { guest.Nationality, guest.PassportNumber })
                .IsUnique()
                .HasFilter("[Nationality] IS NOT NULL AND [PassportNumber] IS NOT NULL");
            entity.HasOne(guest => guest.User)
                .WithOne(user => user.Guest)
                .HasForeignKey<Guest>(guest => guest.UserId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigurePayments(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Payment>(entity =>
        {
            entity.Property(payment => payment.Channel).HasDefaultValue(PaymentChannel.Online);
            entity.Property(payment => payment.Amount).HasPrecision(18, 2);
            entity.Property(payment => payment.Currency).HasMaxLength(3).IsRequired();
            entity.Property(payment => payment.Provider).HasMaxLength(100);
            entity.Property(payment => payment.TransactionReference).HasMaxLength(200);
            entity.Property(payment => payment.IdempotencyKey).HasMaxLength(200);
            entity.Property(payment => payment.RequestHash).HasMaxLength(128);
            entity.Property(payment => payment.ProcessingError).HasMaxLength(1000);
            entity.Property(payment => payment.RowVersion).IsRowVersion();
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_Payment_ExactlyOneParent",
                "([ReservationId] IS NOT NULL AND [BookingSessionId] IS NULL) OR ([ReservationId] IS NULL AND [BookingSessionId] IS NOT NULL)"));
            entity.HasIndex(payment => payment.BookingSessionId);
            entity.HasIndex(payment => new { payment.BookingSessionId, payment.IdempotencyKey })
                .IsUnique()
                .HasFilter("[BookingSessionId] IS NOT NULL AND [IdempotencyKey] IS NOT NULL");
            entity.HasIndex(payment => new { payment.Provider, payment.TransactionReference })
                .IsUnique()
                .HasFilter("[TransactionReference] IS NOT NULL");
            entity.HasOne(payment => payment.Reservation)
                .WithMany(reservation => reservation.Payments)
                .HasForeignKey(payment => payment.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(payment => payment.BookingSession)
                .WithMany(session => session.Payments)
                .HasForeignKey(payment => payment.BookingSessionId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<ManualPaymentDetails>(entity =>
        {
            entity.Property(details => details.VerificationStatus)
                .HasDefaultValue(ManualPaymentVerificationStatus.PendingVerification);
            entity.Property(details => details.PaymentDate).HasColumnType("date");
            entity.Property(details => details.PaymentTime).HasColumnType("time");
            entity.Property(details => details.ReferenceNumber).HasMaxLength(200);
            entity.Property(details => details.DestinationBank).HasMaxLength(100);
            entity.Property(details => details.DestinationAccountReference).HasMaxLength(200);
            entity.Property(details => details.Notes).HasMaxLength(2000);
            entity.Property(details => details.EvidenceFilePath).HasMaxLength(2048);
            entity.Property(details => details.RejectionReason).HasMaxLength(1000);
            entity.HasIndex(details => details.PaymentId).IsUnique();
            entity.HasIndex(details => new { details.VerificationStatus, details.SubmittedAtUtc });
            entity.HasOne(details => details.Payment)
                .WithOne(payment => payment.ManualDetails)
                .HasForeignKey<ManualPaymentDetails>(details => details.PaymentId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(details => details.SubmittedByUser)
                .WithMany()
                .HasForeignKey(details => details.SubmittedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(details => details.VerifiedByUser)
                .WithMany()
                .HasForeignKey(details => details.VerifiedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(details => details.RejectedByUser)
                .WithMany()
                .HasForeignKey(details => details.RejectedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<PaymentItem>(entity =>
        {
            entity.Property(item => item.AllocatedAmount).HasPrecision(18, 2);
            entity.Property(item => item.Currency).HasMaxLength(3).IsRequired();
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_PaymentItem_PositiveAllocatedAmount",
                "[AllocatedAmount] > 0"));
            entity.HasIndex(item => new { item.PaymentId, item.ReservationId }).IsUnique();
            entity.HasIndex(item => item.ReservationId);
            entity.HasOne(item => item.Payment)
                .WithMany(payment => payment.Items)
                .HasForeignKey(item => item.PaymentId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(item => item.Reservation)
                .WithMany(reservation => reservation.PaymentItems)
                .HasForeignKey(item => item.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<PaymentCallbackReceipt>(entity =>
        {
            entity.Property(receipt => receipt.Provider).HasMaxLength(100).IsRequired();
            entity.Property(receipt => receipt.ProviderEventId).HasMaxLength(200).IsRequired();
            entity.Property(receipt => receipt.TransactionReference).HasMaxLength(200).IsRequired();
            entity.Property(receipt => receipt.Amount).HasPrecision(18, 2);
            entity.Property(receipt => receipt.Currency).HasMaxLength(3).IsRequired();
            entity.HasIndex(receipt => new { receipt.Provider, receipt.ProviderEventId }).IsUnique();
            entity.HasIndex(receipt => receipt.PaymentId);
            entity.HasOne(receipt => receipt.Payment)
                .WithMany(payment => payment.CallbackReceipts)
                .HasForeignKey(receipt => receipt.PaymentId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureWeatherForecastCache(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WeatherForecastCache>(entity =>
        {
            entity.Property(cache => cache.LocationKey).HasMaxLength(200).IsRequired();
            entity.Property(cache => cache.NormalizedForecastJson).HasColumnType("nvarchar(max)");
            entity.Property(cache => cache.LeaseOwner).HasMaxLength(200);
            entity.Property(cache => cache.RowVersion).IsRowVersion();
            entity.HasIndex(cache => cache.LocationKey).IsUnique();
        });
    }

    private static void ConfigurePropertyVisits(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertyVisit>(entity =>
        {
            entity.Property(visit => visit.SessionHash).HasMaxLength(64).IsUnicode(false).IsRequired();
            entity.Property(visit => visit.OccurredAtUtc).IsRequired();
            entity.HasIndex(visit => new { visit.PropertyId, visit.BusinessDate, visit.SessionHash }).IsUnique();
            entity.HasOne(visit => visit.Property).WithMany()
                .HasForeignKey(visit => visit.PropertyId).OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureReservationActivities(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ReservationActivity>(entity =>
        {
            entity.Property(row => row.ActorDisplayName).HasMaxLength(200).IsRequired();
            entity.Property(row => row.ActivityType).HasMaxLength(100).IsRequired();
            entity.Property(row => row.Title).HasMaxLength(250).IsRequired();
            entity.Property(row => row.Details).HasMaxLength(4000);
            entity.Property(row => row.RelatedEntityType).HasMaxLength(100);
            entity.HasIndex(row => new { row.ReservationId, row.OccurredAtUtc, row.Id });
            entity.HasOne(row => row.Reservation).WithMany(reservation => reservation.Activities)
                .HasForeignKey(row => row.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.ActorUser).WithMany()
                .HasForeignKey(row => row.ActorUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_ReservationActivities_Visibility", "[Visibility] IN (0, 1)");
                table.HasCheckConstraint("CK_ReservationActivities_RelatedEntityPair",
                    "([RelatedEntityType] IS NULL AND [RelatedEntityId] IS NULL) OR ([RelatedEntityType] IS NOT NULL AND [RelatedEntityId] > 0)");
                table.HasCheckConstraint("CK_ReservationActivities_NotDeleted",
                    "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ConfigureAdminAnnouncements(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AdminAnnouncement>(entity =>
        {
            entity.Property(row => row.Title).HasMaxLength(200).IsRequired();
            entity.Property(row => row.Body).HasMaxLength(4000).IsRequired();
            entity.Property(row => row.IdempotencyKey).HasMaxLength(200).IsRequired();
            entity.Property(row => row.RequestFingerprint).HasMaxLength(64).IsRequired();
            entity.HasIndex(row => row.IdempotencyKey).IsUnique();
            entity.HasIndex(row => new { row.SentAtUtc, row.Id }).IsDescending();
            entity.HasOne(row => row.SenderUser).WithMany()
                .HasForeignKey(row => row.SenderUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_AdminAnnouncements_Target", "[Target] IN (0, 1, 2, 3)");
                table.HasCheckConstraint("CK_AdminAnnouncements_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
        modelBuilder.Entity<AdminAnnouncementRecipient>(entity =>
        {
            entity.HasIndex(row => new { row.AnnouncementId, row.UserId }).IsUnique();
            entity.HasOne(row => row.Announcement).WithMany(announcement => announcement.Recipients)
                .HasForeignKey(row => row.AnnouncementId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.User).WithMany()
                .HasForeignKey(row => row.UserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table => table.HasCheckConstraint("CK_AdminAnnouncementRecipients_NotDeleted",
                "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL"));
        });
    }

    private static void ConfigureAdminTasks(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AdminTask>(entity =>
        {
            entity.Property(row => row.Title).HasMaxLength(250).IsRequired();
            entity.Property(row => row.CreatedByUserId).IsRequired();
            entity.Property(row => row.Description).HasMaxLength(4000);
            entity.Property(row => row.ResolutionNote).HasMaxLength(4000);
            entity.HasIndex(row => new { row.AssignedToUserId, row.Status, row.DueAtUtc });
            entity.HasIndex(row => row.ReservationId);
            entity.HasOne(row => row.CreatedByUser).WithMany()
                .HasForeignKey(row => row.CreatedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.AssignedToUser).WithMany()
                .HasForeignKey(row => row.AssignedToUserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.Reservation).WithMany()
                .HasForeignKey(row => row.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_AdminTasks_Priority", "[Priority] IN (0, 1, 2)");
                table.HasCheckConstraint("CK_AdminTasks_Status", "[Status] IN (0, 1, 2, 3)");
                table.HasCheckConstraint("CK_AdminTasks_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });

        modelBuilder.Entity<AdminTaskChange>(entity =>
        {
            entity.Property(row => row.ActorDisplayName).HasMaxLength(200).IsRequired();
            entity.Property(row => row.ResolutionNote).HasMaxLength(4000);
            entity.HasIndex(row => new { row.AdminTaskId, row.OccurredAtUtc, row.Id });
            entity.HasOne(row => row.AdminTask).WithMany(task => task.Changes)
                .HasForeignKey(row => row.AdminTaskId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.ActorUser).WithMany()
                .HasForeignKey(row => row.ActorUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_AdminTaskChanges_Type", "[ChangeType] IN (0, 1, 2)");
                table.HasCheckConstraint("CK_AdminTaskChanges_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ConfigureFinancialFoundation(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<CancellationFinancialResolution>(entity =>
        {
            entity.Property(r => r.GrossPaidAmount).HasPrecision(18, 2);
            entity.Property(r => r.GuestRefundAmount).HasPrecision(18, 2);
            entity.Property(r => r.GuestWalletRestoreAmount).HasPrecision(18, 2);
            entity.Property(r => r.ForfeitedAmount).HasPrecision(18, 2);
            entity.Property(r => r.FinalPropertyShare).HasPrecision(18, 2);
            entity.Property(r => r.FinalKoochShare).HasPrecision(18, 2);
            entity.Property(r => r.Currency).HasMaxLength(3).IsRequired();
            entity.Property(r => r.Mode).HasConversion<int>();
            entity.Property(r => r.Reason).HasMaxLength(1000).IsRequired();
            entity.Property(r => r.Note).HasMaxLength(2000);
            entity.Property(r => r.IdempotencyKey).HasMaxLength(200).IsRequired();
            entity.Property(r => r.RequestFingerprint).HasMaxLength(64).IsRequired();
            entity.HasIndex(r => new { r.PaymentId, r.ReservationId }).IsUnique();
            entity.HasIndex(r => r.ReservationId).IsUnique();
            entity.HasIndex(r => r.IdempotencyKey).IsUnique();
            entity.HasIndex(r => r.PaymentItemId).IsUnique().HasFilter("[PaymentItemId] IS NOT NULL");
            entity.HasIndex(r => r.OriginalPropertyPayableEntryId).IsUnique();
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_CancellationFinancialResolutions_NonnegativeAmounts",
                    "[GrossPaidAmount] >= 0 AND [GuestRefundAmount] >= 0 AND [GuestWalletRestoreAmount] >= 0 AND [ForfeitedAmount] >= 0 AND [FinalPropertyShare] >= 0 AND [FinalKoochShare] >= 0");
                table.HasCheckConstraint("CK_CancellationFinancialResolutions_AllocationSum",
                    "[GuestRefundAmount] + [GuestWalletRestoreAmount] + [ForfeitedAmount] + [FinalPropertyShare] + [FinalKoochShare] = [GrossPaidAmount]");
            });
            entity.HasOne<Reservation>().WithMany().HasForeignKey(r => r.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Payment>().WithMany().HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<PaymentItem>().WithMany().HasForeignKey(r => r.PaymentItemId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Property>().WithMany().HasForeignKey(r => r.PropertyId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<ReservationFinancialSnapshot>().WithMany().HasForeignKey(r => r.ReservationFinancialSnapshotId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<FinancialEntry>().WithMany().HasForeignKey(r => r.OriginalPropertyPayableEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<FinancialEntry>().WithMany().HasForeignKey(r => r.ReversalFinancialEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<FinancialEntry>().WithMany().HasForeignKey(r => r.ReplacementPropertyPayableEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Settlement>().WithMany().HasForeignKey(r => r.ReleasedSettlementId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(r => r.ResolvedByUserId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<CancellationSourceDisposition>(entity =>
        {
            entity.Property(r => r.FundedAmount).HasPrecision(18, 2);
            entity.Property(r => r.CashRefundAmount).HasPrecision(18, 2);
            entity.Property(r => r.WalletRestoreAmount).HasPrecision(18, 2);
            entity.Property(r => r.NotReturnedAmount).HasPrecision(18, 2);
            entity.HasIndex(r => r.ReservationWalletFundingAllocationId).IsUnique()
                .HasFilter("[ReservationWalletFundingAllocationId] IS NOT NULL");
            entity.HasIndex(r => new { r.CancellationFinancialResolutionId, r.PaymentId }).IsUnique()
                .HasFilter("[PaymentId] IS NOT NULL");
            entity.HasIndex(r => r.RestoreWalletEntryId).IsUnique().HasFilter("[RestoreWalletEntryId] IS NOT NULL");
            entity.HasOne(r => r.Resolution).WithMany().HasForeignKey(r => r.CancellationFinancialResolutionId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Payment>().WithMany().HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<PaymentItem>().WithMany().HasForeignKey(r => r.PaymentItemId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<ReservationWalletFundingAllocation>().WithMany().HasForeignKey(r => r.ReservationWalletFundingAllocationId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(r => r.RestoreWalletEntry).WithMany().HasForeignKey(r => r.RestoreWalletEntryId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(t =>
            {
                t.HasCheckConstraint("CK_CancellationSourceDispositions_Amounts", "[FundedAmount] > 0 AND [CashRefundAmount] >= 0 AND [WalletRestoreAmount] >= 0 AND [NotReturnedAmount] >= 0 AND [CashRefundAmount] + [WalletRestoreAmount] + [NotReturnedAmount] = [FundedAmount]");
                t.HasCheckConstraint("CK_CancellationSourceDispositions_Source", "([PaymentId] IS NOT NULL AND [ReservationWalletFundingAllocationId] IS NULL AND [WalletRestoreAmount] = 0) OR ([PaymentId] IS NULL AND [PaymentItemId] IS NULL AND [ReservationWalletFundingAllocationId] IS NOT NULL)");
            });
        });
        modelBuilder.Entity<CancellationCashRefundExecution>(entity =>
        {
            entity.Property(r => r.Amount).HasPrecision(18, 2);
            entity.Property(r => r.Currency).HasMaxLength(3).IsRequired();
            entity.Property(r => r.ReferenceNumber).HasMaxLength(200).IsRequired();
            entity.Property(r => r.Reason).HasMaxLength(1000).IsRequired();
            entity.Property(r => r.Note).HasMaxLength(2000);
            entity.Property(r => r.IdempotencyKey).HasMaxLength(200).IsRequired();
            entity.Property(r => r.RequestFingerprint).HasMaxLength(64).IsRequired();
            entity.HasIndex(r => r.IdempotencyKey).IsUnique();
            entity.HasIndex(r => r.CancellationFinancialResolutionId).IsUnique();
            entity.HasOne<CancellationFinancialResolution>().WithMany().HasForeignKey(r => r.CancellationFinancialResolutionId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(r => r.RecordedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(t => t.HasCheckConstraint("CK_CancellationCashRefundExecutions_Amount", "[Amount] > 0"));
        });
        modelBuilder.Entity<RefundRecord>(entity =>
        {
            entity.Property(r => r.Amount).HasPrecision(18, 2);
            entity.Property(r => r.Currency).HasMaxLength(3).IsRequired();
            entity.Property(r => r.ReferenceNumber).HasMaxLength(200).IsRequired();
            entity.Property(r => r.Reason).HasMaxLength(1000).IsRequired();
            entity.Property(r => r.Note).HasMaxLength(2000);
            entity.Property(r => r.IdempotencyKey).HasMaxLength(200).IsRequired();
            entity.Property(r => r.RequestFingerprint).HasMaxLength(64).IsRequired();
            entity.HasIndex(r => r.IdempotencyKey).IsUnique();
            entity.HasIndex(r => new { r.PaymentId, r.ReservationId }).IsUnique();
            entity.HasIndex(r => r.PaymentItemId).IsUnique().HasFilter("[PaymentItemId] IS NOT NULL");
            entity.HasIndex(r => r.OriginalPropertyPayableEntryId).IsUnique()
                .HasFilter("[OriginalPropertyPayableEntryId] IS NOT NULL");
            entity.HasIndex(r => r.CancellationFinancialResolutionId).IsUnique()
                .HasFilter("[CancellationFinancialResolutionId] IS NOT NULL");
            entity.ToTable(table => table.HasCheckConstraint("CK_RefundRecords_PositiveAmount", "[Amount] > 0"));
            entity.HasOne<Payment>().WithMany().HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<PaymentItem>().WithMany().HasForeignKey(r => r.PaymentItemId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Reservation>().WithMany().HasForeignKey(r => r.ReservationId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<Property>().WithMany().HasForeignKey(r => r.PropertyId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<ReservationFinancialSnapshot>().WithMany().HasForeignKey(r => r.ReservationFinancialSnapshotId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<FinancialEntry>().WithMany().HasForeignKey(r => r.OriginalPropertyPayableEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<User>().WithMany().HasForeignKey(r => r.RecordedByUserId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne<CancellationFinancialResolution>().WithMany()
                .HasForeignKey(r => r.CancellationFinancialResolutionId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<Settlement>(entity =>
        {
            entity.Property(settlement => settlement.SettlementNumber).HasMaxLength(8).IsRequired();
            entity.HasIndex(settlement => settlement.SettlementNumber).IsUnique();
            entity.Property(settlement => settlement.TotalAmount).HasPrecision(18, 2);
            entity.Property(settlement => settlement.Currency).HasMaxLength(3).IsRequired();
            entity.Property(settlement => settlement.PaidAtUtc).IsConcurrencyToken();
            entity.Property(settlement => settlement.CancelledAtUtc).IsConcurrencyToken();
            entity.Property(settlement => settlement.CancellationReason).HasMaxLength(2000);
            entity.HasOne(settlement => settlement.Property).WithMany()
                .HasForeignKey(settlement => settlement.PropertyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<SettlementItem>(entity =>
        {
            entity.Property(item => item.ReservationNumberSnapshot).HasMaxLength(32);
            entity.HasIndex(item => item.FinancialEntryId).IsUnique().HasFilter("[ReleasedAtUtc] IS NULL");
            entity.HasOne(item => item.Settlement).WithMany(settlement => settlement.Items)
                .HasForeignKey(item => item.SettlementId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(item => item.FinancialEntry).WithMany()
                .HasForeignKey(item => item.FinancialEntryId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<SettlementPaymentRecord>(entity =>
        {
            entity.Property(record => record.PropertyNameSnapshot).HasMaxLength(200);
            entity.Property(record => record.PaymentMethod).HasConversion<int>();
            entity.Property(record => record.ReferenceNumber).HasMaxLength(200).IsRequired();
            entity.Property(record => record.Note).HasMaxLength(2000);
            entity.Property(record => record.PaidAtUtc).IsRequired();
            entity.Property(record => record.RecordedAtUtc).IsRequired();
            entity.HasIndex(record => record.SettlementId).IsUnique();
            entity.HasOne(record => record.Settlement).WithOne(settlement => settlement.PaymentRecord)
                .HasForeignKey<SettlementPaymentRecord>(record => record.SettlementId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(record => record.RecordedByUser).WithMany()
                .HasForeignKey(record => record.RecordedByUserId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<PropertyCommissionRate>(entity =>
        {
            entity.Property(rate => rate.Rate).HasPrecision(5, 2);
            entity.Property(rate => rate.IsEnabled).HasDefaultValue(true);
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_PropertyCommissionRate_Rate",
                "[Rate] >= 0 AND [Rate] <= 100"));
            entity.HasIndex(rate => new { rate.PropertyId, rate.CommissionType }).IsUnique();
            entity.HasOne(rate => rate.Property)
                .WithMany(property => property.CommissionRates)
                .HasForeignKey(rate => rate.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<ReservationFinancialSnapshot>(entity =>
        {
            entity.Property(snapshot => snapshot.GrossAmount).HasPrecision(18, 2);
            entity.Property(snapshot => snapshot.WalletFundingAmount).HasPrecision(18, 2).HasDefaultValue(0m);
            entity.Property(snapshot => snapshot.ExternalPaymentAmount).HasPrecision(18, 2)
                .HasComputedColumnSql("CAST([GrossAmount] - [WalletFundingAmount] AS decimal(18,2))", stored: true);
            entity.HasOne<BookingFundingAttempt>().WithMany().HasForeignKey(s => s.BookingFundingAttemptId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasIndex(s => s.ReservationId).IsUnique().HasFilter("[PaymentId] IS NULL");
            entity.ToTable("ReservationFinancialSnapshots", table => table.HasCheckConstraint(
                "CK_ReservationFinancialSnapshots_Funding",
                "CAST([WalletFundingAmount] AS decimal(18,2)) >= 0 AND CAST([GrossAmount] AS decimal(18,2)) >= CAST([WalletFundingAmount] AS decimal(18,2)) AND " +
                "(CAST([WalletFundingAmount] AS decimal(18,2)) = 0 OR [BookingFundingAttemptId] IS NOT NULL) AND " +
                "([PaymentId] IS NOT NULL OR (CAST([WalletFundingAmount] AS decimal(18,2)) = CAST([GrossAmount] AS decimal(18,2)) AND CAST([WalletFundingAmount] AS decimal(18,2)) > 0 AND [PaymentItemId] IS NULL))"));
            entity.Property(snapshot => snapshot.Currency).HasMaxLength(3).IsRequired();
            entity.Property(snapshot => snapshot.CommissionRate).HasPrecision(5, 2);
            entity.Property(snapshot => snapshot.CommissionBase).HasPrecision(18, 2);
            entity.Property(snapshot => snapshot.CommissionAmount).HasPrecision(18, 2);
            entity.Property(snapshot => snapshot.PropertyPayableAmount).HasPrecision(18, 2);
            entity.Property(snapshot => snapshot.CommissionPolicySource).HasMaxLength(100);
            entity.Property(snapshot => snapshot.CommissionPolicyVersion).HasMaxLength(100);
            entity.HasIndex(snapshot => new { snapshot.PaymentId, snapshot.ReservationId }).IsUnique();
            entity.HasIndex(snapshot => snapshot.PaymentItemId)
                .IsUnique()
                .HasFilter("[PaymentItemId] IS NOT NULL");
            entity.HasIndex(snapshot => new { snapshot.PropertyId, snapshot.CalculatedAtUtc });
            entity.HasOne(snapshot => snapshot.Reservation)
                .WithMany()
                .HasForeignKey(snapshot => snapshot.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(snapshot => snapshot.Property)
                .WithMany()
                .HasForeignKey(snapshot => snapshot.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(snapshot => snapshot.Payment)
                .WithMany()
                .HasForeignKey(snapshot => snapshot.PaymentId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(snapshot => snapshot.PaymentItem)
                .WithMany()
                .HasForeignKey(snapshot => snapshot.PaymentItemId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<FinancialEntry>(entity =>
        {
            entity.Property(entry => entry.Amount).HasPrecision(18, 2);
            entity.Property(entry => entry.Currency).HasMaxLength(3).IsRequired();
            entity.Property(entry => entry.CorrelationKey).HasMaxLength(200).IsRequired();
            entity.Property(entry => entry.Reason).HasMaxLength(1000);
            entity.HasIndex(entry => new { entry.EntryType, entry.CorrelationKey }).IsUnique();
            entity.HasIndex(entry => new { entry.PropertyId, entry.EffectiveAtUtc });
            entity.HasIndex(entry => entry.ReservationId);
            entity.HasIndex(entry => entry.PaymentId);
            entity.HasIndex(entry => entry.PaymentItemId);
            entity.HasIndex(entry => entry.ReversesEntryId).IsUnique()
                .HasFilter("[EntryType] = 5 AND [ReversesEntryId] IS NOT NULL");
            entity.HasOne(entry => entry.Property)
                .WithMany()
                .HasForeignKey(entry => entry.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(entry => entry.Reservation)
                .WithMany()
                .HasForeignKey(entry => entry.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(entry => entry.Payment)
                .WithMany()
                .HasForeignKey(entry => entry.PaymentId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(entry => entry.PaymentItem)
                .WithMany()
                .HasForeignKey(entry => entry.PaymentItemId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(entry => entry.ReversesEntry)
                .WithMany(entry => entry.ReversalEntries)
                .HasForeignKey(entry => entry.ReversesEntryId)
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<ReservationVoucher>(entity =>
        {
            entity.Property(voucher => voucher.VoucherNumber).HasMaxLength(64).IsRequired();
            entity.Property(voucher => voucher.ReservationNumberSnapshot).HasMaxLength(32).IsRequired();
            entity.Property(voucher => voucher.PropertyNameSnapshot).HasMaxLength(200).IsRequired();
            entity.Property(voucher => voucher.GuestNameSnapshot).HasMaxLength(201).IsRequired();
            entity.Property(voucher => voucher.GuestMobileSnapshot).HasMaxLength(30);
            entity.Property(voucher => voucher.GuestEmailSnapshot).HasMaxLength(320);
            entity.Property(voucher => voucher.RoomTypeNameSnapshot).HasMaxLength(150).IsRequired();
            entity.Property(voucher => voucher.RoomNameSnapshot).HasMaxLength(100);
            entity.Property(voucher => voucher.CheckInSnapshot).HasColumnType("date");
            entity.Property(voucher => voucher.CheckOutSnapshot).HasColumnType("date");
            entity.Property(voucher => voucher.GrossAmount).HasPrecision(18, 2);
            entity.Property(voucher => voucher.Currency).HasMaxLength(3).IsRequired();
            entity.Property(voucher => voucher.CommissionRate).HasPrecision(5, 2);
            entity.Property(voucher => voucher.CommissionAmount).HasPrecision(18, 2);
            entity.Property(voucher => voucher.PropertyPayableAmount).HasPrecision(18, 2);
            entity.HasIndex(voucher => voucher.ReservationId).IsUnique();
            entity.HasIndex(voucher => voucher.VoucherNumber).IsUnique();
            entity.HasOne(voucher => voucher.Reservation)
                .WithMany()
                .HasForeignKey(voucher => voucher.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(voucher => voucher.ReservationFinancialSnapshot)
                .WithMany()
                .HasForeignKey(voucher => voucher.ReservationFinancialSnapshotId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(voucher => voucher.Property)
                .WithMany()
                .HasForeignKey(voucher => voucher.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureReservationPaymentLinkTokens(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ReservationPaymentLinkToken>(entity =>
        {
            entity.Property(token => token.TokenHash).HasMaxLength(128).IsRequired();
            entity.HasIndex(token => token.TokenHash).IsUnique();
            entity.HasIndex(token => new { token.ReservationId, token.UsedAtUtc, token.ExpiresAtUtc });
            entity.HasOne(token => token.Reservation)
                .WithMany(reservation => reservation.PaymentLinkTokens)
                .HasForeignKey(token => token.ReservationId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigureReviews(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Review>(entity =>
        {
            entity.Property(review => review.Revision).IsConcurrencyToken();
            entity.Property(review => review.RejectionReason).HasMaxLength(1000);
            entity.Property(review => review.UnpublicationReason).HasMaxLength(1000);
            entity.HasOne<User>().WithMany().HasForeignKey(review => review.ModeratedByUserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasIndex(review => review.ReservationId).IsUnique().HasFilter("[ReservationId] IS NOT NULL");
            entity.Property(review => review.Title).HasMaxLength(200);
            entity.Property(review => review.Comment).HasMaxLength(4000).IsRequired();
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_Review_DetailedRatings",
                "([CleanlinessRating] IS NULL OR [CleanlinessRating] BETWEEN 1 AND 10) AND ([LocationRating] IS NULL OR [LocationRating] BETWEEN 1 AND 10) AND ([StaffRating] IS NULL OR [StaffRating] BETWEEN 1 AND 10) AND ([ValueRating] IS NULL OR [ValueRating] BETWEEN 1 AND 10)"));
            entity.ToTable(table => table.HasCheckConstraint("CK_Review_VerifiedScores",
                "([RatingSum] IS NULL AND [ModerationStatus] IS NULL AND [ComfortRating] IS NULL AND [FacilitiesRating] IS NULL) OR " +
                "([RatingSum] IS NOT NULL AND [ReservationId] IS NOT NULL AND [ModerationStatus] IS NOT NULL AND [ModerationStatus] IN (0, 1, 2) AND [Revision] >= 1 AND " +
                "[CleanlinessRating] IS NOT NULL AND [StaffRating] IS NOT NULL AND [ComfortRating] IS NOT NULL AND [FacilitiesRating] IS NOT NULL AND [LocationRating] IS NOT NULL AND [ValueRating] IS NOT NULL AND " +
                "[CleanlinessRating] BETWEEN 1 AND 10 AND [StaffRating] BETWEEN 1 AND 10 AND [ComfortRating] BETWEEN 1 AND 10 AND [FacilitiesRating] BETWEEN 1 AND 10 AND [LocationRating] BETWEEN 1 AND 10 AND [ValueRating] BETWEEN 1 AND 10 AND " +
                "[RatingSum] = [CleanlinessRating] + [StaffRating] + [ComfortRating] + [FacilitiesRating] + [LocationRating] + [ValueRating] AND ([IsPublished] = 0 OR [ModerationStatus] = 1))"));
            entity.HasOne(review => review.Property)
                .WithMany(property => property.Reviews)
                .HasForeignKey(review => review.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(review => review.Client)
                .WithMany(user => user.Reviews)
                .HasForeignKey(review => review.ClientId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(review => review.Reservation)
                .WithMany(reservation => reservation.Reviews)
                .HasForeignKey(review => review.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
        });
    }

    private static void ConfigureAmenities(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AmenityCategory>(entity =>
        {
            entity.Property(category => category.Name).HasMaxLength(150).IsRequired();
            entity.Property(category => category.Slug).HasMaxLength(170).IsRequired();
            entity.Property(category => category.Icon).HasMaxLength(100);
            entity.Property(category => category.IsActive).HasDefaultValue(true);
            entity.HasIndex(category => category.Slug).IsUnique();
        });

        modelBuilder.Entity<Amenity>(entity =>
        {
            entity.Property(amenity => amenity.Name).HasMaxLength(150).IsRequired();
            entity.Property(amenity => amenity.Slug).HasMaxLength(170).IsRequired();
            entity.Property(amenity => amenity.Description).HasMaxLength(1000);
            entity.Property(amenity => amenity.Icon).HasMaxLength(100);
            entity.HasIndex(amenity => amenity.Slug).IsUnique();
            entity.HasIndex(amenity => new { amenity.AmenityCategoryId, amenity.SortOrder });
            entity.HasOne(amenity => amenity.AmenityCategory)
                .WithMany(category => category.Amenities)
                .HasForeignKey(amenity => amenity.AmenityCategoryId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<PropertyAmenity>(entity =>
        {
            entity.HasIndex(join => new { join.PropertyId, join.AmenityId }).IsUnique();
            entity.HasOne(join => join.Property).WithMany(property => property.PropertyAmenities)
                .HasForeignKey(join => join.PropertyId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(join => join.Amenity).WithMany(amenity => amenity.PropertyAmenities)
                .HasForeignKey(join => join.AmenityId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<RoomTypeAmenity>(entity =>
        {
            entity.HasIndex(join => new { join.RoomTypeId, join.AmenityId }).IsUnique();
            entity.HasOne(join => join.RoomType).WithMany(roomType => roomType.RoomTypeAmenities)
                .HasForeignKey(join => join.RoomTypeId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(join => join.Amenity).WithMany(amenity => amenity.RoomTypeAmenities)
                .HasForeignKey(join => join.AmenityId).OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureImages(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PropertyImage>(entity =>
        {
            entity.Property(image => image.Url).HasMaxLength(2000).IsRequired();
            entity.Property(image => image.AltText).HasMaxLength(300);
            entity.Property(image => image.Caption).HasMaxLength(500);
            entity.Property(image => image.Tag).HasMaxLength(100);
            entity.Property(image => image.IsGallery).HasDefaultValue(true);
            entity.HasIndex(image => new { image.PropertyId, image.Tag });
            entity.HasIndex(image => image.RoomTypeId);
            entity.HasIndex(image => image.RoomId);
            entity.HasOne(image => image.Property).WithMany(property => property.Images)
                .HasForeignKey(image => image.PropertyId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(image => image.RoomType).WithMany(roomType => roomType.PropertyImages)
                .HasForeignKey(image => image.RoomTypeId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(image => image.Room).WithMany(room => room.PropertyImages)
                .HasForeignKey(image => image.RoomId).OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<RoomTypeImage>(entity =>
        {
            entity.Property(image => image.Url).HasMaxLength(2000).IsRequired();
            entity.Property(image => image.AltText).HasMaxLength(300);
            entity.HasOne(image => image.RoomType).WithMany(roomType => roomType.Images)
                .HasForeignKey(image => image.RoomTypeId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigureTravelPurposes(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TravelPurpose>(entity =>
        {
            entity.Property(purpose => purpose.Name).HasMaxLength(150).IsRequired();
            entity.Property(purpose => purpose.Slug).HasMaxLength(170).IsRequired();
            entity.Property(purpose => purpose.Description).HasMaxLength(1000);
            entity.HasIndex(purpose => purpose.Slug).IsUnique();
        });

        modelBuilder.Entity<PropertyTravelPurpose>(entity =>
        {
            entity.Property(join => join.Note).HasMaxLength(1000);
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_PropertyTravelPurpose_Score", "[Score] IS NULL OR [Score] BETWEEN 0 AND 100"));
            entity.HasIndex(join => new { join.PropertyId, join.TravelPurposeId }).IsUnique();
            entity.HasOne(join => join.Property).WithMany(property => property.PropertyTravelPurposes)
                .HasForeignKey(join => join.PropertyId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(join => join.TravelPurpose).WithMany(purpose => purpose.PropertyTravelPurposes)
                .HasForeignKey(join => join.TravelPurposeId).OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigurePoliciesAndPricing(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Property>().HasOne(p => p.DefaultCancellationPolicy).WithMany()
            .HasForeignKey(p => p.DefaultCancellationPolicyId).OnDelete(DeleteBehavior.NoAction);
        modelBuilder.Entity<CancellationPolicy>(entity =>
        {
            entity.Property(policy => policy.Name).HasMaxLength(150).IsRequired();
            entity.Property(policy => policy.Description).HasMaxLength(3000).IsRequired();
            entity.Property(policy => policy.PenaltyPercentage).HasPrecision(5, 2);
            entity.HasOne(policy => policy.Property).WithMany(property => property.CancellationPolicies)
                .HasForeignKey(policy => policy.PropertyId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<StayRule>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint(
                "CK_StayRule_Scope", "([PropertyId] IS NULL AND [RoomTypeId] IS NOT NULL) OR ([PropertyId] IS NOT NULL AND [RoomTypeId] IS NULL)"));
            entity.HasOne(rule => rule.Property).WithMany(property => property.StayRules)
                .HasForeignKey(rule => rule.PropertyId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(rule => rule.RoomType).WithMany(roomType => roomType.StayRules)
                .HasForeignKey(rule => rule.RoomTypeId).OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<Promotion>(entity =>
        {
            entity.Property(promotion => promotion.Title).HasMaxLength(150).IsRequired();
            entity.Property(promotion => promotion.InternalDescription).HasMaxLength(1000);
            entity.Property(promotion => promotion.PublicDescription).HasMaxLength(1000);
            entity.Property(promotion => promotion.OptionalIcon).HasMaxLength(20);
            entity.Property(promotion => promotion.BadgeColor).HasMaxLength(40);
            entity.Property(promotion => promotion.Percentage).HasPrecision(5, 2);
            entity.Property(promotion => promotion.Amount).HasPrecision(18, 2);
            entity.HasIndex(promotion => new { promotion.PropertyId, promotion.SortOrder });
            entity.HasIndex(promotion => new { promotion.SourcePromotionId, promotion.PropertyId });
            entity.HasOne(promotion => promotion.Property).WithMany(property => property.Promotions)
                .HasForeignKey(promotion => promotion.PropertyId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(promotion => promotion.SourcePromotion).WithMany(promotion => promotion.OwnerActivations)
                .HasForeignKey(promotion => promotion.SourcePromotionId).OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<PromotionRoomType>(entity =>
        {
            entity.HasKey(item => new { item.PromotionId, item.RoomTypeId });
            entity.HasQueryFilter(item => !item.Promotion.IsDeleted);
            entity.HasOne(item => item.Promotion).WithMany(promotion => promotion.PromotionRoomTypes)
                .HasForeignKey(item => item.PromotionId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(item => item.RoomType).WithMany(roomType => roomType.PromotionRoomTypes)
                .HasForeignKey(item => item.RoomTypeId).OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<RatePlan>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint("CK_RatePlans_CancellationPolicySelection",
                "[CancellationPolicySelection] IS NULL OR " +
                "([CancellationPolicySelection] = 1 AND [CancellationPolicyId] IS NULL) OR " +
                "([CancellationPolicySelection] = 2 AND [CancellationPolicyId] IS NOT NULL)"));
            entity.Property(plan => plan.Name).HasMaxLength(150).IsRequired();
            entity.Property(plan => plan.PriceModifierValue).HasPrecision(18, 2);
            entity.HasOne(plan => plan.RoomType).WithMany(roomType => roomType.RatePlans)
                .HasForeignKey(plan => plan.RoomTypeId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(plan => plan.CancellationPolicy).WithMany(policy => policy.RatePlans)
                .HasForeignKey(plan => plan.CancellationPolicyId).OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(plan => plan.MealPlan).WithMany(mealPlan => mealPlan.RatePlans)
                .HasForeignKey(plan => plan.MealPlanId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<MealPlan>(entity =>
        {
            entity.Property(mealPlan => mealPlan.Name).HasMaxLength(150).IsRequired();
            entity.Property(mealPlan => mealPlan.Slug).HasMaxLength(170).IsRequired();
            entity.Property(mealPlan => mealPlan.Description).HasMaxLength(1000);
            entity.HasIndex(mealPlan => mealPlan.Slug).IsUnique();
        });
    }

    private static void ConfigureSiteSettings(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<SiteSetting>(entity =>
        {
            entity.Property(setting => setting.Key).HasMaxLength(200).IsRequired();
            entity.Property(setting => setting.Value).HasMaxLength(4000);
            entity.Property(setting => setting.Group).HasMaxLength(100).IsRequired();
            entity.Property(setting => setting.Label).HasMaxLength(200).IsRequired();
            entity.Property(setting => setting.Description).HasMaxLength(1000);
            entity.Property(setting => setting.IsActive).HasDefaultValue(true);
            entity.HasIndex(setting => setting.Key).IsUnique();
            entity.HasIndex(setting => new { setting.Group, setting.SortOrder });
        });
    }

    private static void ConfigureWelcomeGiftCampaigns(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WelcomeGiftCampaign>(entity =>
        {
            entity.Property(campaign => campaign.Title).HasMaxLength(150).IsRequired();
            entity.Property(campaign => campaign.Amount).HasPrecision(18, 2);
            entity.Property(campaign => campaign.GrantedCount).HasDefaultValue(0).IsConcurrencyToken();
            entity.HasIndex(campaign => new { campaign.IsActive, campaign.StartDate, campaign.EndDate });
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_WelcomeGiftCampaigns_Amount", "[Amount] > 0");
                table.HasCheckConstraint("CK_WelcomeGiftCampaigns_Quota", "[MaxRecipients] > 0 AND [GrantedCount] >= 0 AND [GrantedCount] <= [MaxRecipients]");
                table.HasCheckConstraint("CK_WelcomeGiftCampaigns_ValidityDays", "[ValidityDays] >= 1");
                table.HasCheckConstraint("CK_WelcomeGiftCampaigns_DateRange", "[StartDate] <= [EndDate]");
            });
        });
    }

    private static void ConfigureWelcomeGiftGrants(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WelcomeGiftGrant>(entity =>
        {
            entity.Property(grant => grant.NationalCodeSnapshot).HasMaxLength(10).IsRequired();
            entity.Property(grant => grant.AmountSnapshot).HasPrecision(18, 2);
            entity.HasIndex(grant => new { grant.CampaignId, grant.UserId }).IsUnique();
            entity.HasIndex(grant => new { grant.CampaignId, grant.NationalCodeSnapshot }).IsUnique();
            entity.HasIndex(grant => grant.UserId);
            entity.HasIndex(grant => grant.UserId, "IX_WelcomeGiftGrants_UserId_Lifetime").IsUnique();
            entity.HasIndex(grant => grant.NationalCodeSnapshot, "IX_WelcomeGiftGrants_NationalCodeSnapshot_Lifetime").IsUnique();
            entity.HasIndex(grant => grant.WalletLotId).IsUnique();
            entity.HasIndex(grant => grant.WalletEntryId).IsUnique();
            entity.HasOne(grant => grant.Campaign).WithMany().HasForeignKey(grant => grant.CampaignId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(grant => grant.User).WithMany().HasForeignKey(grant => grant.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(grant => grant.WalletLot).WithMany().HasForeignKey(grant => grant.WalletLotId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(grant => grant.WalletEntry).WithMany().HasForeignKey(grant => grant.WalletEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_WelcomeGiftGrants_Amount", "[AmountSnapshot] > 0");
                table.HasCheckConstraint("CK_WelcomeGiftGrants_ValidityDays", "[ValidityDaysSnapshot] >= 1");
                table.HasCheckConstraint("CK_WelcomeGiftGrants_Expiry", "[ExpiresAtUtc] > [GrantedAtUtc]");
                table.HasCheckConstraint("CK_WelcomeGiftGrants_NotDeleted", "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private void EnsureWelcomeGiftGrantHistory()
    {
        if (ChangeTracker.Entries<WelcomeGiftGrant>().Any(entry =>
                entry.State is EntityState.Modified or EntityState.Deleted ||
                entry.State == EntityState.Added && (entry.Entity.IsDeleted || entry.Entity.DeletedAtUtc.HasValue)))
            throw new InvalidOperationException("Welcome Gift grants are immutable.");
        if (ChangeTracker.Entries<WelcomeGiftCampaign>().Any(entry =>
                entry.State == EntityState.Deleted && entry.Entity.GrantedCount > 0))
            throw new InvalidOperationException("A campaign with grants cannot be hard-deleted.");
    }

    private static void ConfigureCashbackSettings(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<CashbackSetting>(entity =>
        {
            entity.Property(setting => setting.Currency).HasMaxLength(3).IsRequired();
            entity.Property(setting => setting.PercentageRate).HasPrecision(5, 2);
            entity.Property(setting => setting.SpendUnitAmount).HasPrecision(18, 2);
            entity.Property(setting => setting.RewardAmount).HasPrecision(18, 2);
            entity.Property(setting => setting.MaxCashbackPerReservation).HasPrecision(18, 2);
            entity.HasIndex(setting => setting.Currency).IsUnique()
                .HasFilter("[PropertyId] IS NULL AND [IsDeleted] = 0");
            entity.HasIndex(setting => new { setting.PropertyId, setting.Currency }).IsUnique()
                .HasFilter("[PropertyId] IS NOT NULL AND [IsDeleted] = 0");
            entity.HasOne(setting => setting.Property).WithMany()
                .HasForeignKey(setting => setting.PropertyId).OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_CashbackSettings_Currency", "LEN([Currency]) = 3 AND [Currency] NOT LIKE '%[^A-Z]%'");
                table.HasCheckConstraint("CK_CashbackSettings_Mode", "([Enabled] = 0 AND [CalculationMode] IS NULL AND [PercentageRate] IS NULL AND [SpendUnitAmount] IS NULL AND [RewardAmount] IS NULL AND [MaxCashbackPerReservation] IS NULL AND [ExpiryDays] IS NULL) OR ([Enabled] = 1 AND [CalculationMode] IS NOT NULL AND [MaxCashbackPerReservation] IS NOT NULL AND [MaxCashbackPerReservation] > 0 AND [ExpiryDays] IS NOT NULL AND [ExpiryDays] > 0 AND (([CalculationMode] = 0 AND [PercentageRate] IS NOT NULL AND [PercentageRate] > 0 AND [PercentageRate] <= 20 AND [SpendUnitAmount] IS NULL AND [RewardAmount] IS NULL) OR ([CalculationMode] = 1 AND [PercentageRate] IS NULL AND [SpendUnitAmount] IS NOT NULL AND [SpendUnitAmount] > 0 AND [RewardAmount] IS NOT NULL AND [RewardAmount] > 0)))");
            });
        });
    }

    private static void ConfigureReservationCashbackEntitlements(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ReservationCashbackEntitlement>(entity =>
        {
            entity.Property(row => row.Currency).HasMaxLength(3).IsRequired();
            entity.Property(row => row.Status).HasDefaultValue(CashbackEntitlementStatus.Pending);
            entity.Property(row => row.GuestPayableSnapshot).HasPrecision(18, 2);
            entity.Property(row => row.NonWithdrawableWalletFundingSnapshot).HasPrecision(18, 2);
            entity.Property(row => row.EligibleBaseSnapshot).HasPrecision(18, 2);
            entity.Property(row => row.CashbackAmount).HasPrecision(18, 2);
            entity.Property(row => row.PercentageRateSnapshot).HasPrecision(5, 2);
            entity.Property(row => row.SpendUnitAmountSnapshot).HasPrecision(18, 2);
            entity.Property(row => row.RewardAmountSnapshot).HasPrecision(18, 2);
            entity.Property(row => row.MaxCashbackPerReservationSnapshot).HasPrecision(18, 2);
            entity.HasIndex(row => row.ReservationId).IsUnique();
            entity.HasIndex(row => row.GrantedWalletLotId).IsUnique()
                .HasFilter("[GrantedWalletLotId] IS NOT NULL");
            entity.HasIndex(row => row.GrantedWalletEntryId).IsUnique()
                .HasFilter("[GrantedWalletEntryId] IS NOT NULL");
            entity.HasOne(row => row.Reservation).WithMany().HasForeignKey(row => row.ReservationId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.User).WithMany().HasForeignKey(row => row.UserId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.Property).WithMany().HasForeignKey(row => row.PropertyId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.GrantedWalletLot).WithMany().HasForeignKey(row => row.GrantedWalletLotId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasOne(row => row.GrantedWalletEntry).WithMany().HasForeignKey(row => row.GrantedWalletEntryId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_ReservationCashbackEntitlements_Currency",
                    "[Currency] LIKE '___' AND [Currency] NOT LIKE '%[^A-Z]%'");
                table.HasCheckConstraint("CK_ReservationCashbackEntitlements_Amounts",
                    "[GuestPayableSnapshot] >= 0 AND [NonWithdrawableWalletFundingSnapshot] >= 0 AND [NonWithdrawableWalletFundingSnapshot] <= [GuestPayableSnapshot] AND [EligibleBaseSnapshot] = [GuestPayableSnapshot] - [NonWithdrawableWalletFundingSnapshot] AND [CashbackAmount] > 0 AND [MaxCashbackPerReservationSnapshot] > 0 AND [CashbackAmount] <= [MaxCashbackPerReservationSnapshot] AND [ExpiryDaysSnapshot] > 0");
                table.HasCheckConstraint("CK_ReservationCashbackEntitlements_Policy",
                    "[PolicySource] IN (0, 1) AND (([CalculationMode] = 0 AND [PercentageRateSnapshot] IS NOT NULL AND [PercentageRateSnapshot] > 0 AND [PercentageRateSnapshot] <= 20 AND [SpendUnitAmountSnapshot] IS NULL AND [RewardAmountSnapshot] IS NULL) OR ([CalculationMode] = 1 AND [PercentageRateSnapshot] IS NULL AND [SpendUnitAmountSnapshot] IS NOT NULL AND [SpendUnitAmountSnapshot] > 0 AND [RewardAmountSnapshot] IS NOT NULL AND [RewardAmountSnapshot] > 0))");
                table.HasCheckConstraint("CK_ReservationCashbackEntitlements_GrantLink",
                    "([Status] IN (0, 2) AND [GrantedWalletLotId] IS NULL AND [GrantedWalletEntryId] IS NULL AND [GrantedAtUtc] IS NULL) OR ([Status] = 1 AND [GrantedWalletLotId] IS NOT NULL AND [GrantedWalletEntryId] IS NOT NULL AND [GrantedAtUtc] IS NOT NULL)");
                table.HasCheckConstraint("CK_ReservationCashbackEntitlements_NotDeleted",
                    "[IsDeleted] = 0 AND [DeletedAtUtc] IS NULL");
            });
        });
    }

    private static void ApplySoftDeleteFilters(ModelBuilder modelBuilder)
    {
        foreach (var entityType in modelBuilder.Model.GetEntityTypes()
                     .Where(type => typeof(BaseEntity).IsAssignableFrom(type.ClrType)))
        {
            var parameter = Expression.Parameter(entityType.ClrType, "entity");
            var isDeleted = Expression.Property(parameter, nameof(BaseEntity.IsDeleted));
            var filter = Expression.Lambda(Expression.Not(isDeleted), parameter);
            modelBuilder.Entity(entityType.ClrType).HasQueryFilter(filter);
        }
    }
}
