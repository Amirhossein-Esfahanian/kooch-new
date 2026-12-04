using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class AdminReservationFinancialActionTests
{
    [Theory]
    [InlineData(PaymentChannel.Online)]
    [InlineData(PaymentChannel.Manual)]
    public async Task PaidReceipt_RemovesCollectibleBalance(PaymentChannel channel)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.ApprovedAwaitingPayment, paymentExpiresAtUtc: DateTime.UtcNow.AddHours(1));
        h.DbContext.Payments.Add(new Payment { ReservationId = row.Id, Amount = 100, Currency = "IRR",
            Channel = channel, Status = PaymentStatus.Successful,
            ManualDetails = channel == PaymentChannel.Manual ? new ManualPaymentDetails {
                VerificationStatus = ManualPaymentVerificationStatus.Approved, Method = ManualPaymentMethod.BankTransfer } : null });
        await h.DbContext.SaveChangesAsync();
        var detail = await h.Service.GetByIdAsync(row.Id);
        Assert.Equal(100, detail.PaidAmount);
        Assert.Equal(0, detail.RemainingAmount);
        Assert.Equal(0, detail.PayableAmount);
        Assert.False(detail.IsPaymentEligible);
    }

    [Fact]
    public async Task OrderAllocation_IsNotCountedTwice_AndSiblingBalanceStaysIndependent()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var paid = await h.AddReservationAsync(ReservationStatus.Confirmed);
        var unpaid = await h.AddReservationAsync(ReservationStatus.ApprovedAwaitingPayment, paymentExpiresAtUtc: DateTime.UtcNow.AddHours(1));
        var order = new BookingSession { SessionCode = "O-FINANCIAL", PropertyId = 10, ClientId = 3, Currency = "IRR" };
        order.Reservations.Add(paid); order.Reservations.Add(unpaid);
        h.DbContext.BookingSessions.Add(order);
        await h.DbContext.SaveChangesAsync();
        var receipt = new Payment { BookingSessionId = order.Id, ReservationId = paid.Id, Amount = 100,
            Currency = "IRR", Status = PaymentStatus.Successful };
        receipt.Items.Add(new PaymentItem { ReservationId = paid.Id, AllocatedAmount = 100 });
        h.DbContext.Payments.Add(receipt);
        await h.DbContext.SaveChangesAsync();
        Assert.Equal(100, (await h.Service.GetByIdAsync(paid.Id)).PaidAmount);
        Assert.Equal(100, (await h.Service.GetByIdAsync(unpaid.Id)).RemainingAmount);
    }

    [Fact]
    public async Task PendingReceipt_DoesNotCountAsPaid_AndBlocksNewCollection()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.ApprovedAwaitingPayment, paymentExpiresAtUtc: DateTime.UtcNow.AddHours(1));
        h.DbContext.Payments.Add(new Payment { ReservationId = row.Id, Amount = 100, Currency = "IRR",
            CreatedAtUtc = DateTime.UtcNow, Channel = PaymentChannel.Manual, Status = PaymentStatus.Pending,
            ManualDetails = new ManualPaymentDetails { VerificationStatus = ManualPaymentVerificationStatus.PendingVerification,
                Method = ManualPaymentMethod.BankTransfer } });
        await h.DbContext.SaveChangesAsync();
        var detail = await h.Service.GetByIdAsync(row.Id);
        Assert.Equal(0, detail.PaidAmount); Assert.Equal(100, detail.RemainingAmount);
        Assert.False(detail.IsPaymentEligible);
    }

    [Theory]
    [InlineData(ReservationCancellationRequestStatus.Pending)]
    [InlineData(ReservationCancellationRequestStatus.Rejected)]
    [InlineData(ReservationCancellationRequestStatus.Resolved)]
    public async Task Completion_RequiresCancellationRequestToBeResolved(ReservationCancellationRequestStatus status)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        h.DbContext.ReservationCancellationRequests.Add(new ReservationCancellationRequestRecord {
            ReservationId = row.Id, RequestedByUserId = 3, Status = status, RequestedAtUtc = DateTime.UtcNow,
            Reason = ReservationCancellationReason.GuestRequest });
        await h.DbContext.SaveChangesAsync();
        var detail = await h.Service.GetByIdAsync(row.Id);
        if (status == ReservationCancellationRequestStatus.Pending)
        {
            Assert.DoesNotContain(ReservationStatus.Completed, detail.AllowedStatusTransitions);
            var error = await Assert.ThrowsAsync<InvalidOperationException>(() => h.Service.UpdateStatusAsync(row.Id,
                new ReservationStatusUpdateRequest { Status = ReservationStatus.Completed }, h.SuperAdmin));
            Assert.Contains("درخواست لغو", error.Message);
            Assert.Equal(ReservationStatus.Confirmed, (await h.DbContext.Reservations.SingleAsync()).Status);
        }
        else
        {
            Assert.Contains(ReservationStatus.Completed, detail.AllowedStatusTransitions);
            Assert.Equal(ReservationStatus.Completed, (await h.Service.UpdateStatusAsync(row.Id,
                new ReservationStatusUpdateRequest { Status = ReservationStatus.Completed }, h.SuperAdmin)).Status);
        }
    }
}
