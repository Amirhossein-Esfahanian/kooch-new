import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/account/reservations/[reservationNumber]/page";
import { type AccountReservation, type GuestManualReceipt, formatDateTime, guestPaymentMessage } from "@/lib/account-reservations";
import { formatCurrency } from "@/lib/currency";
import { ApiRequestError } from "@/lib/owner-api";

const api = vi.hoisted(() => vi.fn());
const navigation = vi.hoisted(() => ({ search: "", router: { push: vi.fn(), replace: vi.fn() } }));
const session = vi.hoisted(() => ({ authenticated: true, loading: false, workspaces: ["account"] }));
const support = vi.hoisted(() => ({ phone: "02112345678" }));
vi.mock("@/lib/owner-api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/owner-api")>(), apiRequest: api,
}));
vi.mock("@/lib/site-settings", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/site-settings")>(),
  fetchPublicSiteSettings: async () => ({ "site.bookingSupportPhone": support.phone }),
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ reservationNumber: "R-1" }),
  useRouter: () => navigation.router,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  resolveSessionDestination: () => "/",
  useAuthSession: () => session,
}));
vi.mock("@/lib/currency", async () => ({
  ...await vi.importActual<typeof import("@/lib/currency")>("@/lib/currency"),
  useSiteCurrencyLabel: () => "عنوان فعلی",
}));

const base = (): AccountReservation => ({
  reservationId: 1, reservationNumber: "R-1", propertyName: "اقامتگاه آزمایش", roomTypeName: "دبل",
  checkInDate: "2030-10-01", checkOutDate: "2030-10-02", nightsCount: 1, adults: 1, children: 0, roomCount: 1,
  finalAmount: 1000, totalPrice: 1000, paidAmount: 1000, remainingAmount: 0,
  currency: "IRR", currencyLabel: "عنوان زمان رزرو", status: "Confirmed", isPaymentEligible: false,
  guestPaymentSummary: { confirmedPaidAmount: 1000, pendingReviewAmount: 0, unpaidAmount: 0, collectibleAmount: 0,
    usesOrderPayment: false, canPayOrder: false, manualReceipts: [] },
});
const receipt = (status: GuestManualReceipt["verificationStatus"] = "PendingVerification"): GuestManualReceipt => ({
  amount: 700, currencyLabel: "عنوان زمان رزرو", method: "BankTransfer", reference: "…1234",
  registeredAtUtc: "2026-11-20T08:00:00Z", verificationStatus: status,
  hasActiveReviewProtection: false, reviewProtectionExpiresAtUtc: null,
});
function respond(data: AccountReservation) {
  api.mockImplementation(async (path: string) => {
    if (path.endsWith("/cashback")) return { cashback: null };
    if (path.endsWith("/cancellation-request")) return null;
    if (path.endsWith("/voucher")) return { voucherNumber: "V-1", reservationNumber: data.reservationNumber };
    return data;
  });
}
beforeEach(() => { api.mockReset(); navigation.search = ""; support.phone = "02112345678"; });

describe("Guest property imagery and cancellation terms", () => {
  it("shows actual coordinated occupancy without internal approval details", async () => {
    respond({ ...base(), occupancyOverride: { adults: 3, children: 1 } }); render(<Page />);
    const stay = await screen.findByRole("region", { name: "اقامت" });
    expect(within(stay).getByText("تعداد واقعی مهمانان: ۳ بزرگسال، ۱ کودک")).toBeTruthy();
    expect(within(stay).getByText(/ظرفیت این اقامت با هماهنگی/)).toBeTruthy();
    expect(within(stay).queryByText("جزئیات تأیید و قیمت مرجع")).toBeNull();
  });
  it.each([false, true])("displays saved cancellation terms or explicit no policy without fetching current terms: %s", async selected => {
    const data = base();
    data.cancellationPolicySnapshot = { capturedAtUtc: "2030-01-01T10:00:00Z", policy: selected ? {
      name: "شرایط زمان رزرو", description: "توافق ثبت‌شده", freeCancellationDays: 0, penaltyPercentage: null,
    } : null };
    respond(data); render(<Page />);
    await screen.findByRole("region", { name: "اقامت" });
    fireEvent.click(screen.getByText("شرایط و درخواست لغو"));
    expect(screen.getByText(selected ? "توافق ثبت‌شده" : "برای این رزرو شرایط لغو اختصاصی تعیین نشده است.")).toBeTruthy();
    expect(api.mock.calls.some(([path]) => String(path).includes("cancellation-policies"))).toBe(false);
  });
  it("shows the real compact cover alongside the name and existing public property link", async () => {
    const data = { ...base(), propertyCoverImageUrl: "/uploads/property-cover.jpg", propertySlug: "test-property" };
    respond(data); render(<Page />);
    const stay = await screen.findByRole("region", { name: "اقامت" });
    const photo = within(stay).getByRole("img", { name: data.propertyName });
    expect(photo.tagName).toBe("IMG");
    expect(decodeURIComponent(photo.getAttribute("src")!)).toContain(data.propertyCoverImageUrl);
    expect(photo.getAttribute("sizes")).toBe("80px");
    expect(within(stay).getByRole("link", { name: data.propertyName }).getAttribute("href")).toBe("/properties/test-property");
  });

  it.each([undefined, null, ""])("uses the shared neutral fallback for unavailable image %s", async image => {
    respond({ ...base(), propertyCoverImageUrl: image }); render(<Page />);
    const stay = await screen.findByRole("region", { name: "اقامت" });
    expect(within(stay).getByText("تصویر در دسترس نیست")).toBeTruthy();
    expect(within(stay).getByRole("img", { name: base().propertyName }).tagName).toBe("DIV");
    expect(within(stay).queryByRole("link", { name: base().propertyName })).toBeNull();
  });

  it("uses the existing fallback when loading the saved cover URL fails", async () => {
    respond({ ...base(), propertyCoverImageUrl: "/uploads/broken.jpg" }); render(<Page />);
    const stay = await screen.findByRole("region", { name: "اقامت" });
    fireEvent.error(within(stay).getByRole("img", { name: base().propertyName }));
    expect(within(stay).getByText("تصویر در دسترس نیست")).toBeTruthy();
  });

  it("keeps cancellation secondary and explicitly unavailable instead of substituting current property terms", async () => {
    respond(base()); render(<Page />);
    await screen.findByRole("region", { name: "اقامت" });
    const disclosure = screen.getByText("شرایط و درخواست لغو").closest("details")!;
    expect(disclosure.open).toBe(false);
    fireEvent.click(within(disclosure).getByText("شرایط و درخواست لغو"));
    expect(disclosure.open).toBe(true);
    expect(within(disclosure).getByText("شرایط لغو زمان ثبت این رزرو در دسترس نیست.")).toBeTruthy();
    expect(api.mock.calls.some(([path]) => String(path).startsWith("/properties/"))).toBe(false);
  });
});

describe("Guest reservation financial read model presentation", () => {
  it("uses the same factual timeline labels as Admin, including neutral legacy approval", async () => {
    const data = base();
    data.timeline = [
      { type: "GuestRequested", timestampUtc: "2030-01-01T08:00:00Z" },
      { type: "AdminCreated", timestampUtc: "2030-01-01T08:30:00Z" },
      { type: "PaymentPrepared", timestampUtc: "2030-01-01T09:00:00Z" },
      { type: "RequestApproved", timestampUtc: "2030-01-01T09:00:00Z" },
      { type: "ManualReceiptSubmitted", timestampUtc: "2030-01-01T10:00:00Z" },
      { type: "PaymentRejected", timestampUtc: "2030-01-01T11:00:00Z" },
      { type: "PaymentApproved", timestampUtc: "2030-01-01T12:00:00Z" },
      { type: "Confirmed", timestampUtc: "2030-01-01T12:00:00Z" },
      { type: "PaymentExpired", timestampUtc: "2030-01-01T13:00:00Z" },
      { type: "Approved", timestampUtc: "2030-01-01T14:00:00Z" },
    ];
    respond(data); render(<Page />);
    await screen.findByRole("heading", { name: "خلاصه مالی" });
    fireEvent.click(screen.getByText("فعالیت‌ها و یادداشت‌ها"));
    for (const label of ["ثبت درخواست رزرو مهمان", "ثبت رزرو توسط مدیر", "آماده‌سازی برای پرداخت", "تأیید درخواست رزرو",
      "ثبت رسید پرداخت", "رد رسید پرداخت", "تأیید رسید پرداخت", "تأیید نهایی رزرو", "پایان مهلت پرداخت", "ثبت مرحلهٔ پیش از پرداخت"])
      expect(screen.getByText(label)).toBeTruthy();
  });

  it("shows confirmed paid, pending review, unpaid and collectible as separate server values with the saved title", async () => {
    const data = base();
    data.status = "ApprovedAwaitingPayment";
    data.paymentExpiresAtUtc = "2030-10-01T12:00:00Z";
    data.paidAmount = 300;
    data.remainingAmount = 700;
    data.guestPaymentSummary = { confirmedPaidAmount: 300, pendingReviewAmount: 700, unpaidAmount: 700, collectibleAmount: 700,
      usesOrderPayment: false, canPayOrder: false, manualReceipts: [receipt()] };
    respond(data);
    render(<Page />);
    const financial = await screen.findByRole("region", { name: "خلاصه مالی" });
    const paid = within(financial).getByText("پرداخت تأییدشده").parentElement!;
    expect(paid.textContent).toContain(formatCurrency(300, { currencyLabel: data.currencyLabel! }));
    for (const label of ["رسید در انتظار بررسی (تأییدنشده)", "مانده پرداخت‌نشده", "مبلغ قابل پرداخت در حال حاضر"])
      expect(within(financial).getByText(label).parentElement!.textContent).toContain(formatCurrency(700, { currencyLabel: data.currencyLabel! }));
    expect(screen.queryByText(/پرداخت لازم نیست/)).toBeNull();
    expect(screen.queryByText("عنوان فعلی")).toBeNull();
    const history = screen.getByText("سوابق پرداخت و رسیدها");
    expect(history.closest("details")?.open).toBe(false);
    fireEvent.click(history);
    expect(history.closest("details")?.open).toBe(true);
    const receipts = screen.getByRole("region", { name: "رسیدهای پرداخت" });
    expect(within(receipts).getByText("در انتظار بررسی رسید")).toBeTruthy();
    expect(within(receipts).getByText("واریز بانکی")).toBeTruthy();
    expect(within(receipts).getByText("…1234")).toBeTruthy();
    expect(within(receipts).getByText(formatDateTime(receipt().registeredAtUtc))).toBeTruthy();
  });

  it("warns about financial follow-up, not automatic recovery, for an expired reservation with a pending receipt", async () => {
    const data = base(); data.status = "PaymentExpired"; data.paidAmount = 0; data.remainingAmount = 1000;
    data.guestPaymentSummary = { ...data.guestPaymentSummary!, confirmedPaidAmount: 0, unpaidAmount: 1000, pendingReviewAmount: 700, manualReceipts: [receipt()] };
    respond(data); render(<Page />);
    await screen.findByRole("heading", { name: "خلاصه مالی" });
    expect(screen.getAllByText(/پیگیری مالی لازم است؛ بررسی رسید، رزرو را خودکار بازنمی‌گرداند/).length).toBeGreaterThan(0);
    expect(screen.getByText("مانده تاریخی (غیرقابل پرداخت)")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ادامه پرداخت" })).toBeNull();
    fireEvent.click(screen.getByText("شرایط و درخواست لغو"));
    expect(screen.queryByRole("button", { name: "درخواست لغو رزرو" })).toBeNull();
    expect((await screen.findByRole("link", { name: /تماس با پشتیبانی کوچ/ })).getAttribute("href"))
      .toBe("tel:02112345678");
  });

  it("shows the server's active review expiry without extending the displayed payment deadline", async () => {
    const data = base(); data.status = "ApprovedAwaitingPayment"; data.paymentExpiresAtUtc = "2030-10-01T12:00:00Z";
    const protectedReceipt = { ...receipt(), hasActiveReviewProtection: true, reviewProtectionExpiresAtUtc: "2030-10-02T12:00:00Z" };
    data.guestPaymentSummary!.manualReceipts = [protectedReceipt];
    respond(data); render(<Page />);
    await screen.findByText(/حفاظت موقت رزرو در زمان بررسی رسید تا/);
    expect(screen.getByText(/مهلت اصلی پرداخت تغییر نکرده است/).textContent).toContain(formatDateTime(protectedReceipt.reviewProtectionExpiresAtUtc));
    expect(screen.getByText(formatDateTime(data.paymentExpiresAtUtc))).toBeTruthy();
  });

  it("keeps authorized order members separate and never treats an incomplete list as a complete order", async () => {
    const data = base();
    data.guestOrder = { orderCode: "O-100", includesAllReservations: false, reservations: [
      { reservationNumber: "R-1", roomTypeName: "دبل", status: "Confirmed" },
      { reservationNumber: "R-2", roomTypeName: "تویین", status: "PendingApproval" },
    ] };
    respond(data); render(<Page />);
    await screen.findByRole("heading", { name: "سفارش O-100" });
    expect(screen.getByText(/این فهرست تمام اعضای سفارش نیست/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "R-2" }).getAttribute("href")).toBe("/account/reservations/R-2");
    expect(screen.queryByRole("link", { name: "بررسی پرداخت سفارش" })).toBeNull();
  });

  it("prioritizes the stay, shows one main status, and links only to a server-issued voucher", async () => {
    const data = base(); respond(data); render(<Page />);
    const stay = await screen.findByRole("region", { name: "اقامت" });
    expect(within(stay).getByRole("heading", { name: data.propertyName })).toBeTruthy();
    expect(within(stay).getByText("ورود").nextElementSibling?.querySelector("time")?.getAttribute("dateTime"))
      .toBe(data.checkInDate);
    expect(within(stay).getByText("خروج").nextElementSibling?.querySelector("time")?.getAttribute("dateTime"))
      .toBe(data.checkOutDate);
    expect(screen.getAllByText("تایید شده")).toHaveLength(1);
    expect(within(screen.getByRole("banner")).getByText("R-1")).toBeTruthy();
    expect(screen.getByRole("link", { name: "بازگشت به رزروها" }).getAttribute("href")).toBe("/account/reservations");
    expect((await screen.findByRole("link", { name: "مشاهده ووچر" })).getAttribute("href"))
      .toBe("/account/reservations/R-1/voucher");
    expect(screen.queryByRole("link", { name: "ادامه پرداخت" })).toBeNull();
    expect(api.mock.calls.some(([path]) => path.endsWith("/voucher"))).toBe(true);
    expect(screen.getByRole("img", { name: data.propertyName }).tagName).toBe("DIV");
    expect(screen.getByText("تصویر در دسترس نیست")).toBeTruthy();
  });

  it("does not offer a voucher on an authorized 404 and can retry a failed voucher read", async () => {
    const data = base(); let attempts = 0;
    respond(data);
    const fallback = api.getMockImplementation()!;
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.endsWith("/voucher")) {
        attempts++;
        if (attempts === 1) throw new ApiRequestError("Unavailable", 503);
        throw new ApiRequestError("Not found", 404);
      }
      return fallback(path, init);
    });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: "تلاش دوباره برای ووچر" }));
    await screen.findByText("برای این رزرو هنوز ووچری صادر نشده است.");
    expect(screen.queryByRole("link", { name: "مشاهده ووچر" })).toBeNull();
    expect(attempts).toBe(2);
  });

  it("preserves the eligible payment URL and original deadline without generating a link", async () => {
    const data = base(); data.status = "ApprovedAwaitingPayment"; data.isPaymentEligible = true;
    data.paymentExpiresAtUtc = "2030-10-01T12:00:00Z";
    data.guestPaymentSummary = { ...data.guestPaymentSummary!, confirmedPaidAmount: 0, unpaidAmount: 1000, collectibleAmount: 1000 };
    navigation.search = "token=existing-token";
    respond(data); render(<Page />);
    expect((await screen.findByRole("link", { name: "ادامه پرداخت" })).getAttribute("href"))
      .toBe("/account/reservations/R-1/payment?token=existing-token");
    expect(screen.getByText(formatDateTime(data.paymentExpiresAtUtc))).toBeTruthy();
    expect(api.mock.calls.some(([path]) => path.endsWith("/voucher"))).toBe(false);
    expect(api.mock.calls.some(([, init]) => init?.method && init.method !== "GET")).toBe(false);
  });

  it("offers explicit account payment without requiring an incoming payment token", async () => {
    const data = { ...base(), status: "ApprovedAwaitingPayment", isPaymentEligible: true,
      paidAmount: 0, remainingAmount: 1000, paymentExpiresAtUtc: "2030-10-01T12:00:00Z" };
    respond(data); render(<Page />);
    expect(await screen.findByRole("button", { name: "ادامه پرداخت" })).toBeTruthy();
    expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    api.mockResolvedValueOnce({ paymentLink: "/account/reservations/R-1/payment?token=account-token" });
    fireEvent.click(screen.getByRole("button", { name: "ادامه پرداخت" }));
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith("/account/reservations/R-1/payment?token=account-token"));
  });

  it("keeps guest, room, note and actual timeline data in secondary disclosures", async () => {
    const data = { ...base(), guestFullName: "مهمان آزمایشی", guestMobile: "09120000000",
      guestEmail: "guest@example.test", ratePlanName: "طرح اقامت آزمایشی", mealPlanName: "صبحانه",
      notes: "یادداشت مهمان", timeline: [{ type: "Created", timestampUtc: "2026-11-20T08:00:00Z" }] };
    respond(data); render(<Page />);
    await screen.findByRole("region", { name: "اقامت" });
    const guests = screen.getByText("مهمان و اتاق");
    expect(guests.closest("details")?.open).toBe(false);
    fireEvent.click(guests);
    expect(guests.closest("details")?.open).toBe(true);
    const guestSection = within(guests.closest("details")!);
    expect(guestSection.getByText(data.guestFullName)).toBeTruthy();
    expect(guestSection.getByText(data.guestEmail)).toBeTruthy();
    expect(guestSection.getByText(data.ratePlanName)).toBeTruthy();
    fireEvent.click(screen.getByText("فعالیت‌ها و یادداشت‌ها"));
    expect(screen.getByText(data.notes)).toBeTruthy();
    expect(screen.getByText("ثبت رزرو")).toBeTruthy();
    expect(screen.getByText(formatDateTime(data.timeline[0].timestampUtc)).getAttribute("dateTime"))
      .toBe(data.timeline[0].timestampUtc);
  });

  it("does not present an unknown pending or collectible amount as zero", async () => {
    const data = base(); data.guestPaymentSummary = null;
    respond(data); render(<Page />);
    const financial = await screen.findByRole("region", { name: "خلاصه مالی" });
    for (const label of ["رسید در انتظار بررسی (تأییدنشده)", "مبلغ قابل پرداخت در حال حاضر"])
      expect(within(financial).getByText(label).parentElement?.textContent).toContain("نامشخص");
  });

  it("keeps an expired reservation without unresolved receipts non-payable, without a fabricated support action", async () => {
    const data = base(); data.status = "PaymentExpired"; data.remainingAmount = 1000; data.paidAmount = 0;
    data.guestPaymentSummary = { ...data.guestPaymentSummary!, confirmedPaidAmount: 0, unpaidAmount: 1000 };
    respond(data); render(<Page />);
    await screen.findByRole("heading", { name: "خلاصه مالی" });
    expect(screen.getByText("مانده تاریخی (غیرقابل پرداخت)")).toBeTruthy();
    expect(screen.getByText(/رزرو منقضی شده است و امکان پرداخت برای این رزرو فعال نیست/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ادامه پرداخت" })).toBeNull();
    expect(screen.queryByRole("link", { name: /تماس با پشتیبانی کوچ/ })).toBeNull();
  });

  it("shows unavailable support honestly for an expired unresolved receipt", async () => {
    support.phone = "";
    const data = base(); data.status = "PaymentExpired";
    data.guestPaymentSummary!.manualReceipts = [receipt()];
    respond(data); render(<Page />);
    await screen.findByText("شماره تماس پشتیبانی کوچ فعلاً در دسترس نیست.");
    expect(screen.queryByRole("link", { name: /تماس با پشتیبانی کوچ/ })).toBeNull();
    expect(api.mock.calls.some(([, init]) => init?.method && init.method !== "GET")).toBe(false);
  });

  it("identifies a rejected receipt without counting it as paid or changing the reservation status", async () => {
    const data = base(); data.status = "ApprovedAwaitingPayment";
    data.guestPaymentSummary = { ...data.guestPaymentSummary!, confirmedPaidAmount: 0, unpaidAmount: 1000,
      manualReceipts: [receipt("Rejected")] };
    respond(data); render(<Page />);
    const next = await screen.findByRole("region", { name: "گام بعدی" });
    expect(within(next).getByText(/رسید پرداخت رد شده است/)).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText("در انتظار پرداخت")).toBeTruthy();
    fireEvent.click(screen.getByText("سوابق پرداخت و رسیدها"));
    expect(screen.getByText("رسید ردشده")).toBeTruthy();
    const financial = screen.getByRole("region", { name: "خلاصه مالی" });
    expect(within(financial).getByText("پرداخت تأییدشده").parentElement?.textContent)
      .toContain(formatCurrency(0, { currencyLabel: data.currencyLabel! }));
  });

  it("keeps a single order reference without inventing order membership from room quantity", async () => {
    const data = base(); data.roomCount = 8;
    data.guestOrder = { orderCode: "O-single", includesAllReservations: true,
      reservations: [{ reservationNumber: "R-1", roomTypeName: "دبل", status: "Confirmed" }] };
    respond(data); render(<Page />);
    expect(await within(screen.getByRole("banner")).findByText("O-single")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "رزروهای مرتبط" })).toBeNull();
  });

  it.each([
    ["Confirmed", "Approved", "به‌طور کامل پرداخت شده"],
    ["ApprovedAwaitingPayment", null, "در انتظار پرداخت"],
    ["PendingApproval", null, "در انتظار تأیید اقامتگاه"],
    ["Pending", null, "در انتظار بررسی و آماده‌سازی"],
    ["Expired", null, "رزرو منقضی شده"],
    ["Cancelled", null, "رزرو لغو شده"],
    ["ApprovedAwaitingPayment", "Rejected", "رسید پرداخت رد شده"],
  ] as const)("describes %s / %s without the generic no-payment fallback", (status, verification, text) => {
    const data = base(); data.status = status;
    if (verification) data.guestPaymentSummary!.manualReceipts = [receipt(verification)];
    expect(guestPaymentMessage(data)).toContain(text);
    expect(guestPaymentMessage(data)).not.toContain("پرداخت لازم نیست");
  });
});
