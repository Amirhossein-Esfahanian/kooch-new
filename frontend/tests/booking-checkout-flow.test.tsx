import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  step: "information",
}));
const auth = vi.hoisted(() => ({
  authenticated: false,
  loading: false,
  refreshSession: vi.fn(),
  registerInlineSessionRecovery: vi.fn(),
  user: null as null | {
    userId: number;
    firstName: string;
    lastName: string;
    guestId: number | null;
    fullName: string;
    email: string;
    phoneNumber: string | null;
    linkedGuest?: {
      firstName: string;
      lastName: string;
      mobile: string | null;
      email: string | null;
      nationalCode: string | null;
    } | null;
    isActive: boolean;
  },
}));
const checkout = vi.hoisted(() => ({
  create: vi.fn(),
  revalidate: vi.fn(),
}));
const authApi = vi.hoisted(() => ({
  request: vi.fn(),
  setToken: vi.fn(),
}));
const currency = vi.hoisted(() => ({ label: "تومان" }));
const propertyApi = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigation.push }),
  useSearchParams: () => new URLSearchParams({ step: navigation.step }),
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => auth,
}));
vi.mock("@/components/booking/booking-checkout", async (original) => ({
  ...await original<typeof import("@/components/booking/booking-checkout")>(),
  createBookingSessionFromCart: checkout.create,
  revalidateBookingCart: checkout.revalidate,
}));
vi.mock("@/lib/owner-api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/owner-api")>();
  return {
    ...original,
    apiRequest: authApi.request,
    setToken: authApi.setToken,
  };
});
vi.mock("@/lib/currency", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/currency")>();
  return { ...actual, useSiteCurrencyLabel: () => currency.label };
});
vi.mock("@/lib/public-properties", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/public-properties")>();
  return { ...actual, fetchPublicApi: propertyApi.fetch };
});

import {
  BookingCheckoutFlow,
  buildPropertyReturnHref,
} from "@/components/booking/BookingCheckoutFlow";
import {
  bookingCartStorageKey,
  expandBookingCartSelection,
  lastBookingSessionCodeKey,
  type BookingCartItem,
  BookingCartProvider,
} from "@/components/booking/BookingCartProvider";
import { PropertyDirectCheckoutDialog } from "@/components/booking/PropertyDirectCheckoutDialog";
import * as bookingCart from "@/components/booking/BookingCartProvider";
import {
  checkoutStayDetailsStorageKey,
  emptyCheckoutStayDetailsDraft,
  restoreCheckoutStayDetailsDraft,
  toBookingCheckoutStayDetails,
  validateCheckoutStayDetailsDraft,
} from "@/components/booking/CheckoutStayDetails";
import { ApiRequestError } from "@/lib/owner-api";
import { readBookingContext, type BookingPropertyEntry } from "@/lib/booking-context";

function bookingItems(): BookingCartItem[] {
  return [
    ...expandBookingCartSelection({
      propertyId: 1,
      propertyName: "خانه کاشان",
      propertySlug: "kashan-house",
      bookingMode: "Instant",
      roomTypeId: 10,
      roomTypeName: "اتاق شاه‌نشین",
      checkIn: "2026-08-10",
      checkOut: "2026-08-12",
      adults: 2,
      children: 1,
      childAges: [7],
      notes: null,
      displayAmount: 2_000_000,
      currency: "IRR",
      quantity: 2,
    }),
    ...expandBookingCartSelection({
      propertyId: 1,
      propertyName: "خانه کاشان",
      propertySlug: "kashan-house",
      bookingMode: "Instant",
      roomTypeId: 20,
      roomTypeName: "اتاق نیلوفر",
      checkIn: "2026-08-10",
      checkOut: "2026-08-12",
      adults: 2,
      children: 1,
      childAges: [7],
      notes: null,
      displayAmount: 3_000_000,
      currency: "IRR",
      quantity: 1,
    }),
  ];
}

function onRequestBookingItems(): BookingCartItem[] {
  return bookingItems().map((item) => ({
    ...item,
    bookingMode: "OnRequest",
  }));
}

function persistCart(items = bookingItems(), propertyEntry?: BookingPropertyEntry) {
  sessionStorage.setItem(bookingCartStorageKey, JSON.stringify({
    propertyId: items[0].propertyId,
    propertyName: items[0].propertyName,
    propertySlug: items[0].propertySlug,
    bookingMode: items[0].bookingMode,
    idempotencyKey: "checkout-stable-key",
    checkoutRequested: false,
    propertyEntry,
    items,
  }));
}

function signIn(overrides: Partial<NonNullable<typeof auth.user>> = {}) {
  auth.authenticated = true;
  auth.user = {
    userId: 7,
    firstName: "سارا",
    lastName: "احمدی",
    guestId: 12,
    fullName: "سارا احمدی",
    email: "sara@example.test",
    phoneNumber: "09121234567",
    linkedGuest: {
      firstName: "سارا",
      lastName: "احمدی",
      mobile: "09121234567",
      email: "sara@example.test",
      nationalCode: "0012345678",
    },
    isActive: true,
    ...overrides,
  };
}

function DirectDialogHarness({ initiallyOpen = true }: { initiallyOpen?: boolean } = {}) {
  const [open, setOpen] = useState(initiallyOpen);
  return <BookingCartProvider><PropertyDirectCheckoutDialog propertyId={1} propertySlug="kashan-house" open={open} onOpenChange={setOpen} /></BookingCartProvider>;
}

describe("multi-step booking checkout skeleton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authApi.request.mockReset();
    sessionStorage.clear();
    auth.authenticated = false;
    auth.loading = false;
    auth.user = null;
    currency.label = "تومان";
    navigation.step = "information";
    checkout.revalidate.mockImplementation(async (items: BookingCartItem[]) => ({
      items,
      priceChanged: false,
    }));
    checkout.create.mockResolvedValue({ sessionCode: "BS-100" });
    auth.refreshSession.mockResolvedValue(null);
    auth.registerInlineSessionRecovery.mockReset().mockReturnValue(() => {});
    propertyApi.fetch.mockResolvedValue({
      id: 1,
      regularReceptionFrom: null,
      regularReceptionUntil: null,
    });
  });

  it("restores Step 2 from the persisted cart and shows its read-only summary", async () => {
    persistCart();
    render(<BookingCheckoutFlow />);

    expect(await screen.findByRole("heading", { name: "تکمیل رزرو", level: 1 })).toBeTruthy();
    const stepper = screen.getByTestId("booking-checkout-stepper");
    expect(within(stepper).getByText("انتخاب اقامت")).toBeTruthy();
    expect(within(stepper).getByText("اطلاعات").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(within(stepper).getByText("نهایی‌سازی")).toBeTruthy();
    expect(screen.queryByText("مرحله ۲ از ۳")).toBeNull();
    expect(screen.getByTestId("booking-checkout-page").className).toContain("overflow-x-clip");
    const timeline = screen.getByTestId("checkout-sticky-timeline");
    expect(timeline.className).toContain("sticky");
    expect(timeline.className).toContain("top-[var(--header-height)]");
    expect(timeline.className).toContain("z-40");
    expect(timeline.className).toContain("bg-[var(--property-search-background)]");
    expect(timeline.className).toContain("min-h-[var(--checkout-timeline-height)]");
    expect(stepper.querySelector("ol")?.getAttribute("dir")).toBe("rtl");
    expect(within(stepper).getAllByRole("listitem").map(item => item.dataset.state))
      .toEqual(["completed", "active", "upcoming"]);
    expect(Array.from(stepper.querySelectorAll("[data-step-connector]")).map(connector => connector.getAttribute("data-step-connector")))
      .toEqual(["completed", "upcoming"]);
    expect(stepper.querySelector("svg")).toBeNull();
    expect(screen.getByRole("heading", { name: "اطلاعات رزروکننده" })).toBeTruthy();
    expect(screen.getByLabelText(/شماره موبایل/)).toBeTruthy();
    expect(screen.getByText("اتاق شاه‌نشین")).toBeTruthy();
    expect(screen.getByText("اتاق نیلوفر")).toBeTruthy();
    expect(screen.getByText("۷٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /حذف .* از سبد رزرو/ })).toBeNull();
    const mobileActions = screen.getByTestId("checkout-mobile-actions");
    expect(mobileActions.className).toContain("flex-col");
    expect(mobileActions.className).not.toContain("flex-col-reverse");
  });

  it("returns to the Property stay without clearing the cart", async () => {
    const items = bookingItems();
    persistCart(items);
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("button", { name: "بازگشت به انتخاب اقامت" }));

    expect(navigation.push).toHaveBeenCalledWith(buildPropertyReturnHref(items));
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it.each(["book", "properties"] as const)("restores the %s origin through cart remount and returns with all guest context", async (kind) => {
    const items = bookingItems().map((item) => ({ ...item, children: 2, childAges: [4, 9] }));
    const entry = { kind, propertyId: items[0].propertyId, propertySlug: items[0].propertySlug, rooms: 1 };
    persistCart(items, entry);
    const first = render(<BookingCheckoutFlow />);
    await screen.findByRole("button", { name: "بازگشت به انتخاب اقامت" });
    first.unmount();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "بازگشت به انتخاب اقامت" }));
    const href = navigation.push.mock.calls.at(-1)![0] as string;
    expect(href.startsWith(`/${kind}/${items[0].propertySlug}?`)).toBe(true);
    expect(readBookingContext(new URLSearchParams(href.split("?")[1]))).toEqual({
      dates: { startDate: items[0].checkIn, endDate: items[0].checkOut },
      guests: { rooms: 1, adults: 2, children: 2, childAges: [4, 9] },
    });
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).toBe("checkout-stable-key");
  });

  it("does not trust arbitrary return URLs, unknown routes or cross-Property entries", () => {
    const items = bookingItems();
    const valid = { kind: "book", propertyId: items[0].propertyId, propertySlug: items[0].propertySlug };
    for (const entry of ["https://evil.test", { ...valid, kind: "//evil.test" },
      { ...valid, propertyId: 999 }, { ...valid, propertySlug: "foreign-property" }]) {
      expect(buildPropertyReturnHref(items, entry as BookingPropertyEntry)).toBe(buildPropertyReturnHref(items));
    }
    expect(buildPropertyReturnHref([{ ...items[0], propertySlug: ".." }])).toBe("/properties");
    expect(buildPropertyReturnHref([{ ...items[0], propertySlug: "//evil.test/path?x=1" }])).toMatch(/^\/properties\/%2F%2Fevil/);
    const multiRoom = items.map((item) => ({ ...item, stayRooms: 2 }));
    expect(new URLSearchParams(buildPropertyReturnHref(multiRoom).split("?")[1]).get("rooms")).toBe("2");
  });

  it("ignores cross-Property origin metadata restored from sessionStorage", async () => {
    const items = bookingItems();
    persistCart(items, { kind: "book", propertyId: 999, propertySlug: "foreign" });
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "بازگشت به انتخاب اقامت" }));
    expect(navigation.push).toHaveBeenCalledWith(buildPropertyReturnHref(items));
  });

  it("navigates from Step 2 to the Step 3 review skeleton and back", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=review");

    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    expect(await screen.findByRole("heading", { name: "مرور و نهایی‌سازی", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "تکمیل رزرو" })).toBeNull();
    expect(screen.getByText("سارا احمدی")).toBeTruthy();
    expect(screen.getByText("۰۹۱۲۱۲۳۴۵۶۷")).toBeTruthy();
    expect(screen.queryByText("sara@example.test")).toBeNull();
    expect(screen.getAllByText("رزرو آنی").length).toBeGreaterThan(0);
    expect(screen.getByText("مهلت پرداخت پس از ثبت رزرو آغاز می‌شود.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "بازگشت به اطلاعات" }));
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=information");
  });

  it("recovers after a full remount and keeps the same idempotency key", async () => {
    persistCart();
    const first = render(<BookingCheckoutFlow />);
    expect(await screen.findByText("اتاق شاه‌نشین")).toBeTruthy();
    first.unmount();

    render(<BookingCheckoutFlow />);
    expect(await screen.findByText("اتاق نیلوفر")).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey)
      .toBe("checkout-stable-key");
  });

  it("fails safely when the cart is empty", async () => {
    render(<BookingCheckoutFlow />);

    expect(await screen.findByText("انتخاب رزروی پیدا نشد")).toBeTruthy();
    expect(screen.queryByTestId("booking-checkout-stepper")).toBeNull();
    expect(screen.queryByRole("button", { name: "ادامه به نهایی‌سازی" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بازگشت به اقامتگاه‌ها" }));
    expect(navigation.push).toHaveBeenCalledWith("/properties");
  });

  it.each(["saved", "missing", "invalid"])("waits for cart initialization before resolving a %s selection", async (selection) => {
    if (selection === "saved") persistCart();
    if (selection === "invalid") sessionStorage.setItem(bookingCartStorageKey, "{invalid");
    const useCart = bookingCart.useBookingCart;
    const delayedInitialization = vi.spyOn(bookingCart, "useBookingCart")
      .mockImplementation(() => ({ ...useCart(), hydrated: false }));
    try {
      const view = render(<BookingCheckoutFlow />);
      expect(screen.getByRole("status").textContent).toContain("در حال بازیابی انتخاب‌های رزرو شما");
      expect(screen.queryByText("انتخاب رزروی پیدا نشد")).toBeNull();
      expect(checkout.create).not.toHaveBeenCalled();
      expect(navigation.push).not.toHaveBeenCalled();

      delayedInitialization.mockRestore();
      view.rerender(<BookingCheckoutFlow />);
      if (selection === "saved") {
        expect(await screen.findByText("اتاق شاه‌نشین")).toBeTruthy();
        expect(screen.queryByText("انتخاب رزروی پیدا نشد")).toBeNull();
        expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).toBe("checkout-stable-key");
      } else {
        expect(await screen.findByText("انتخاب رزروی پیدا نشد")).toBeTruthy();
        expect(screen.queryByRole("status")).toBeNull();
        expect(screen.getByText(/سبد رزرو خالی یا منقضی شده است/)).toBeTruthy();
      }
    } finally {
      delayedInitialization.mockRestore();
    }
  });

  it("keeps a loading state after successful creation while navigation has not mounted the destination", async () => {
    persistCart();
    signIn();
    navigation.step = "review";
    let resolveCreation!: (value: { sessionCode: string }) => void;
    checkout.create.mockImplementationOnce(() => new Promise(resolve => { resolveCreation = resolve; }));
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(checkout.create).toHaveBeenCalledOnce());
    expect(screen.queryByText("انتخاب رزروی پیدا نشد")).toBeNull();
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();

    await act(async () => resolveCreation({ sessionCode: "BS-100" }));
    expect(navigation.push).toHaveBeenCalledWith("/account/booking-sessions/BS-100");
    expect(sessionStorage.getItem(lastBookingSessionCodeKey)).toBe("BS-100");
    expect(sessionStorage.getItem(bookingCartStorageKey)).toBeNull();
    expect(screen.queryByText("انتخاب رزروی پیدا نشد")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("در حال انتقال به جزئیات رزرو");
    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
    expect(checkout.create).toHaveBeenCalledOnce();
    expect(checkout.revalidate).toHaveBeenCalledOnce();
    expect(navigation.push).toHaveBeenCalledOnce();
  });

  it("does not call a booking API merely by entering Steps 2 and 3", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    await waitFor(() => expect(screen.getByText("مهلت پرداخت پس از ثبت رزرو آغاز می‌شود.")).toBeTruthy());
    expect(checkout.revalidate).not.toHaveBeenCalled();
    expect(checkout.create).not.toHaveBeenCalled();
  });

  it("uses the OnRequest explanation and submit action without implying payment or confirmation", async () => {
    persistCart(onRequestBookingItems());
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    expect((await screen.findAllByText("نیازمند تأیید اقامتگاه")).length).toBeGreaterThan(0);
    expect(screen.getByText("درخواست رزرو پس از تأیید اقامتگاه آماده پرداخت می‌شود.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ارسال درخواست رزرو" })).toBeTruthy();
    expect(screen.getByText("مهلت پرداخت پس از ثبت رزرو آغاز می‌شود.")).toBeTruthy();
    expect(screen.queryByText(/رزرو شما تأیید شد/)).toBeNull();
  });

  it("shows the complete read-only review and the same Instant CTA in the mobile action region", async () => {
    currency.label = "ریال آزمایشی";
    persistCart();
    sessionStorage.setItem(checkoutStayDetailsStorageKey, JSON.stringify({
      version: 1,
      bookingForSelf: true,
      primaryGuest: { firstName: "", lastName: "", mobile: "", email: "" },
      expectedArrivalTime: "14:00:00",
      specialRequest: "تخت کودک لطفاً",
    }));
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    expect(await screen.findByRole("heading", { name: "اطلاعات مهمان" })).toBeTruthy();
    expect(screen.getByTestId("checkout-date-summary")).toBeTruthy();
    expect(screen.getByTestId("checkout-property-summary")).toBeTruthy();
    expect(screen.getByTestId("checkout-price-summary")).toBeTruthy();
    expect(screen.getByText("خانه کاشان")).toBeTruthy();
    expect(screen.getByText("۲ شب")).toBeTruthy();
    expect(screen.getByText("۲ اتاق")).toBeTruthy();
    expect(screen.getByText("۴٬۰۰۰٬۰۰۰ ریال آزمایشی")).toBeTruthy();
    expect(screen.getByText("۳٬۰۰۰٬۰۰۰ ریال آزمایشی")).toBeTruthy();
    expect(screen.getByText("سارا احمدی")).toBeTruthy();
    expect(within(screen.getByTestId("checkout-date-summary")).queryByText(/تومان/)).toBeNull();
    expect(screen.queryByText("۱۴:۳۰")).toBeNull();
    expect(screen.getByText("تخت کودک لطفاً")).toBeTruthy();
    expect(screen.getAllByText("۷٬۰۰۰٬۰۰۰ ریال آزمایشی").length).toBeGreaterThan(0);
    expect(screen.getAllByText("رزرو آنی").length).toBeGreaterThanOrEqual(2);

    expect(within(screen.getByTestId("checkout-mobile-actions")).getByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeTruthy();
    expect(screen.getByText("مهلت پرداخت پس از ثبت رزرو آغاز می‌شود.")).toBeTruthy();
    expect(screen.queryByText(/رزرو شما قطعی شد/)).toBeNull();
  });

  it("blocks Step 3 for an anonymous user and retains traditional login as a fallback", async () => {
    persistCart();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    expect(await screen.findByText(/نشست شما در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeNull();
    expect(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }).hasAttribute("disabled"))
      .toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ورود به حساب از مسیر دیگر" }));

    expect(navigation.push).toHaveBeenCalledWith(
      `/login?returnTo=${encodeURIComponent("/booking/checkout?step=information")}`,
    );
    expect(checkout.revalidate).not.toHaveBeenCalled();
    expect(checkout.create).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it("revalidates and creates the BookingSession only after authenticated final submit", async () => {
    const items = bookingItems();
    persistCart(items);
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));

    await waitFor(() => expect(checkout.create).toHaveBeenCalledWith(
      items,
      "checkout-stable-key",
      {
        bookingForSelf: true,
        expectedArrivalTime: null,
        expectedArrivalDayOffset: null,
        primaryGuest: {
          firstName: "سارا",
          lastName: "احمدی",
          mobile: "09121234567",
          email: "sara@example.test",
          nationalCode: "0012345678",
        },
        specialRequest: null,
      },
    ));
    expect(checkout.revalidate).toHaveBeenCalledWith(items);
    expect(sessionStorage.getItem(lastBookingSessionCodeKey)).toBe("BS-100");
    expect(sessionStorage.getItem(bookingCartStorageKey)).toBeNull();
    expect(navigation.push).toHaveBeenCalledWith("/account/booking-sessions/BS-100");
  });

  function persistDirect(items = bookingItems()) {
    persistCart(items, { kind: "book", propertyId: 1, propertySlug: "kashan-house", rooms: 3 });
  }

  function setupDirectApi() {
    authApi.request.mockImplementation(async (path: string) => {
      if (path === "/account/property-direct-booking-contexts") return {
        propertyId: 1, token: "protected-direct-context", expiresAtUtc: new Date(Date.now() + 1_200_000).toISOString(),
      };
      if (path === "/account/booking-sessions") return { sessionCode: "O-DIRECT", propertyId: 1 };
      throw new Error("Unexpected API request");
    });
  }

  it.each(["Instant", "OnRequest"] as const)("hosts shared guest details, review, revalidation and trusted %s creation inside the Direct dialog", async (bookingMode) => {
    const items = bookingItems().map((item) => ({ ...item, bookingMode, ratePlanId: 55 }));
    persistDirect(items);
    signIn(); setupDirectApi();
    render(<DirectDialogHarness />);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("dir") ?? dialog.parentElement?.getAttribute("dir")).toBe("rtl");
    expect(dialog.className).toContain("max-sm:!h-[100dvh]");
    expect(within(dialog).queryByText("ورود به حساب از مسیر دیگر")).toBeNull();
    expect(within(dialog).queryByText(/کیف پول/)).toBeNull();
    expect(within(dialog).getAllByText(/۷ سال/).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("۲ شب").length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    const submit = await within(dialog).findByRole("button", { name: bookingMode === "OnRequest" ? "ارسال درخواست رزرو" : "ثبت رزرو و ادامه به پرداخت" });
    expect(document.activeElement).toBe(within(dialog).getByRole("heading", { name: "مرور و نهایی‌سازی" }));
    expect(navigation.push).not.toHaveBeenCalled();
    checkout.revalidate.mockResolvedValueOnce({ items, priceChanged: true });
    fireEvent.click(submit);
    expect(await within(dialog).findByText(/قیمت به‌روز شده است/)).toBeTruthy();
    expect(authApi.request).not.toHaveBeenCalled();
    fireEvent.click(submit); fireEvent.click(submit);
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/book/kashan-house/reservations/O-DIRECT"));
    expect(authApi.request).toHaveBeenCalledTimes(2);
    const body = JSON.parse(authApi.request.mock.calls[1][1].body);
    expect(body.propertyDirectContext).toEqual({ propertyId: 1, token: "protected-direct-context" });
    expect(body.items).toHaveLength(3);
    expect(body.items.map((item: { ratePlanId: number }) => item.ratePlanId)).toEqual([55, 55, 55]);
    expect(checkout.create).not.toHaveBeenCalled();
    expect(JSON.stringify(sessionStorage)).not.toContain("protected-direct-context");
  });

  it.each([false, true])("keeps inline OTP/registration in the Direct dialog (new user: %s)", async (newUser) => {
    persistDirect();
    const first = { sent: !newUser, requiresRegistration: newUser, expiresAtUtc: null };
    authApi.request.mockResolvedValueOnce(first);
    if (newUser) authApi.request.mockResolvedValueOnce({ sent: true, requiresRegistration: false, expiresAtUtc: null });
    authApi.request.mockResolvedValueOnce({ token: "fixture-only" });
    auth.refreshSession.mockImplementation(async () => { signIn(); return { user: auth.user }; });
    render(<DirectDialogHarness />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/شماره موبایل/), { target: { value: "09129876543" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ارسال کد تأیید" }));
    if (newUser) {
      await within(dialog).findByText("تکمیل اطلاعات حساب");
      fireEvent.change(within(dialog).getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: "مینا" } });
      fireEvent.change(within(dialog).getByLabelText(/نام خانوادگی/), { target: { value: "کریمی" } });
      fireEvent.change(within(dialog).getByLabelText(/کد ملی/), { target: { value: "1234567891" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "ساخت حساب و ارسال کد" }));
    }
    fireEvent.change(await within(dialog).findByLabelText(/کد تأیید/), { target: { value: "654321" } });
    expect(JSON.stringify(sessionStorage)).not.toContain("654321");
    expect(JSON.stringify(sessionStorage)).not.toContain("1234567891");
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید و ادامه" }));
    await within(dialog).findByLabelText("زمان تقریبی ورود", { selector: "select" });
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).propertyEntry.kind).toBe("book");
  });

  it("blocks dismissal during an OTP request and closes without losing the cart afterward", async () => {
    persistDirect();
    let resolveOtp!: (value: unknown) => void;
    authApi.request.mockImplementationOnce(() => new Promise((resolve) => { resolveOtp = resolve; }));
    render(<DirectDialogHarness />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/شماره موبایل/), { target: { value: "09129876543" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ارسال کد تأیید" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "بستن" }).hasAttribute("disabled")).toBe(true));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => resolveOtp({ sent: true, requiresRegistration: false, expiresAtUtc: null }));
    fireEvent.click(within(dialog).getByRole("button", { name: "بستن" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it("restores a requested Direct dialog after refresh and restarts unpersisted auth safely", async () => {
    persistDirect();
    const stored = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!);
    sessionStorage.setItem(bookingCartStorageKey, JSON.stringify({ ...stored, checkoutRequested: true }));
    const view = render(<DirectDialogHarness />);
    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), { target: { value: "09129876543" } });
    view.unmount();
    render(<DirectDialogHarness initiallyOpen={false} />);
    expect((await screen.findByLabelText(/شماره موبایل/) as HTMLInputElement).value).toBe("");
    expect(sessionStorage.getItem(bookingCartStorageKey)).toContain("checkout-stable-key");
  });

  it("does not recover a cart into a different Property dialog", async () => {
    persistCart(bookingItems(), { kind: "book", propertyId: 1, propertySlug: "different-property", rooms: 3 });
    render(<DirectDialogHarness />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(authApi.request).not.toHaveBeenCalled();
    expect(checkout.create).not.toHaveBeenCalled();
  });

  it("returns revoked auth to the dialog identity step without navigating or losing selection", async () => {
    persistDirect(); signIn();
    render(<DirectDialogHarness />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    await within(dialog).findByRole("heading", { name: "مرور و نهایی‌سازی" });
    act(() => {
      auth.authenticated = false; auth.user = null;
      auth.registerInlineSessionRecovery.mock.calls[0][0]();
    });
    expect(await within(dialog).findByLabelText(/شماره موبایل/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeNull();
    expect(within(dialog).queryByText("ورود به حساب از مسیر دیگر")).toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it("retains the original key after private draft loss and edits instead of duplicating an ambiguous creation", async () => {
    persistDirect(); signIn();
    const stored = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!);
    sessionStorage.setItem(bookingCartStorageKey, JSON.stringify({ ...stored,
      checkoutRequested: true, directCreationAttempt: { userId: 7, idempotencyKey: "checkout-stable-key" } }));
    authApi.request.mockRejectedValue(new ApiRequestError("payload conflict", 409));
    render(<DirectDialogHarness initiallyOpen={false} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("زمان تقریبی ورود", { selector: "select" }), { target: { value: "16:00:00" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    expect(await within(dialog).findByRole("button", { name: "بررسی سفارش‌های من" })).toBeTruthy();
    expect(authApi.request).toHaveBeenCalledOnce();
    expect(authApi.request.mock.calls[0][0]).toBe("/account/booking-sessions");
    expect(JSON.parse(authApi.request.mock.calls[0][1].body).idempotencyKey).toBe("checkout-stable-key");
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).directCreationAttempt.idempotencyKey).toBe("checkout-stable-key");
    expect(checkout.create).not.toHaveBeenCalled();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it.each(["expired", "forged"])("fails closed in the Direct dialog for %s context", async (failure) => {
    persistDirect(onRequestBookingItems()); signIn();
    authApi.request.mockRejectedValue(new ApiRequestError(failure, 400));
    render(<DirectDialogHarness />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "ارسال درخواست رزرو" }));
    await within(dialog).findByText("ثبت سفارش انجام نشد");
    expect(checkout.create).not.toHaveBeenCalled();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
  });

  it("issues Direct context only on authenticated final submission and preserves quantities/rate plans", async () => {
    const items = bookingItems().map((item) => ({ ...item, ratePlanId: 55 }));
    persistDirect(items);
    setupDirectApi();
    const view = render(<BookingCheckoutFlow />);
    await screen.findByRole("heading", { name: "تکمیل رزرو", level: 1 });
    expect(authApi.request).not.toHaveBeenCalled();
    signIn();
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    expect(authApi.request).not.toHaveBeenCalled();
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/book/kashan-house/reservations/O-DIRECT"));
    expect(authApi.request).toHaveBeenCalledTimes(2);
    expect(authApi.request.mock.calls[0]).toEqual(["/account/property-direct-booking-contexts", {
      method: "POST", body: JSON.stringify({ propertySlug: "kashan-house", idempotencyKey: "checkout-stable-key" }),
    }]);
    const payload = JSON.parse(authApi.request.mock.calls[1][1].body);
    expect(payload.idempotencyKey).toBe("checkout-stable-key");
    expect(payload.propertyDirectContext).toEqual({ propertyId: 1, token: "protected-direct-context" });
    expect(payload.items.map((item: { roomTypeId: number; ratePlanId: number }) => [item.roomTypeId, item.ratePlanId])).toEqual([[10, 55], [10, 55], [20, 55]]);
    expect(checkout.create).not.toHaveBeenCalled();
    expect(JSON.stringify(sessionStorage)).not.toContain("protected-direct-context");
    expect(JSON.stringify(localStorage)).not.toContain("protected-direct-context");
    expect(window.location.href).not.toContain("protected-direct-context");
  });

  it("does not issue Direct context until a changed quote has been reviewed", async () => {
    persistDirect(); signIn(); navigation.step = "review"; setupDirectApi();
    checkout.revalidate.mockResolvedValueOnce({ items: bookingItems(), priceChanged: true });
    render(<BookingCheckoutFlow />);
    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    fireEvent.click(submit);
    expect(await screen.findByText(/قیمت به‌روز شده است/)).toBeTruthy();
    expect(authApi.request).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(authApi.request).toHaveBeenCalledTimes(2));
  });

  it("does not create a booking when checkout unmounts during context issuance", async () => {
    persistDirect(); signIn(); navigation.step = "review";
    let resolveContext!: (value: unknown) => void;
    authApi.request.mockImplementationOnce(() => new Promise((resolve) => { resolveContext = resolve; }));
    const view = render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(authApi.request).toHaveBeenCalledOnce());
    view.unmount();
    await act(async () => { resolveContext({ propertyId: 1, token: "unused-protected-token", expiresAtUtc: new Date(Date.now() + 1_200_000).toISOString() }); });
    expect(authApi.request).toHaveBeenCalledOnce();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toContain("unused-protected-token");
  });

  it("keeps Direct intent through authentication remount and obtains no token during hydration", async () => {
    persistDirect(); setupDirectApi();
    const beforeLogin = render(<BookingCheckoutFlow />);
    await screen.findByLabelText(/شماره موبایل/);
    expect(authApi.request).not.toHaveBeenCalled();
    beforeLogin.unmount();
    signIn(); navigation.step = "review";
    render(<BookingCheckoutFlow />);
    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    expect(authApi.request).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).propertyEntry.kind).toBe("book");
    fireEvent.click(submit);
    await waitFor(() => expect(authApi.request).toHaveBeenCalledTimes(2));
    expect(JSON.parse(authApi.request.mock.calls[1][1].body).propertyDirectContext.token).toBe("protected-direct-context");
  });

  it("replays a lost Direct creation response after refresh with the original key, no token or revalidation", async () => {
    persistDirect(); signIn(); navigation.step = "review"; setupDirectApi();
    authApi.request.mockImplementation(async (path: string) => {
      if (path.endsWith("property-direct-booking-contexts")) return {
        propertyId: 1, token: "protected-direct-context", expiresAtUtc: new Date(Date.now() + 1_200_000).toISOString(),
      };
      throw new TypeError("Lost response");
    });
    const first = render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    expect(await screen.findByText(/با همان انتخاب‌ها دوباره تلاش کنید/)).toBeTruthy();
    const originalPayload = JSON.parse(authApi.request.mock.calls[1][1].body);
    const persisted = sessionStorage.getItem(bookingCartStorageKey)!;
    expect(persisted).not.toContain("protected-direct-context");
    expect(JSON.parse(persisted).directCreationAttempt).toEqual({ userId: 7, idempotencyKey: "checkout-stable-key" });
    first.unmount();
    authApi.request.mockClear(); checkout.revalidate.mockClear();
    authApi.request.mockResolvedValue({ sessionCode: "O-REPLAY", propertyId: 1 });
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/book/kashan-house/reservations/O-REPLAY"));
    expect(checkout.revalidate).not.toHaveBeenCalled();
    expect(authApi.request).toHaveBeenCalledExactlyOnceWith("/account/booking-sessions", {
      method: "POST", body: JSON.stringify({ ...originalPayload, propertyDirectContext: { propertyId: 1, token: null } }),
    });
  });

  it("revalidates and issues afresh with the same key only after the exact tokenless-new rejection", async () => {
    persistDirect(); signIn(); navigation.step = "review"; setupDirectApi();
    const stored = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!);
    stored.directCreationAttempt = { userId: 7, idempotencyKey: stored.idempotencyKey };
    sessionStorage.setItem(bookingCartStorageKey, JSON.stringify(stored));
    authApi.request.mockRejectedValueOnce(new ApiRequestError("A matching Property Direct booking context token is required for creation.", 400));
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/book/kashan-house/reservations/O-DIRECT"));
    expect(authApi.request).toHaveBeenCalledTimes(3);
    expect(checkout.revalidate).toHaveBeenCalledOnce();
    expect(authApi.request.mock.calls.map(([, init]) => JSON.parse(init.body).idempotencyKey)).toEqual([
      "checkout-stable-key", "checkout-stable-key", "checkout-stable-key",
    ]);
  });

  it.each([403, 404, 429, 503, "network"])("preserves Direct intent and cart after issuance %s, with no fallback or retry loop", async (status) => {
    persistDirect(); signIn(); navigation.step = "review";
    authApi.request.mockRejectedValue(status === "network" ? new TypeError("offline") : new ApiRequestError("raw backend data", Number(status)));
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    expect(await screen.findByText("ثبت سفارش انجام نشد")).toBeTruthy();
    expect(screen.queryByText("raw backend data")).toBeNull();
    expect(authApi.request).toHaveBeenCalledOnce();
    expect(checkout.create).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).propertyEntry.kind).toBe("book");
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).toBe("checkout-stable-key");
  });

  it("recovers Direct issuance 401 through existing session refresh and the information step", async () => {
    persistDirect(); signIn(); navigation.step = "review";
    authApi.request.mockRejectedValue(new ApiRequestError("unauthorized", 401));
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(auth.refreshSession).toHaveBeenCalledWith({ redirectOnUnauthorized: false }));
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=information");
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
    expect(checkout.create).not.toHaveBeenCalled();
  });

  it("keeps Direct multi-room stayGuests and OnRequest creation semantics", async () => {
    const items = onRequestBookingItems().slice(0, 2).map((item) => ({ ...item,
      stayRooms: 2, adults: 4, allocatedAdults: 2, allocatedChildAges: [],
    }));
    persistDirect(items); signIn(); navigation.step = "review"; setupDirectApi();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ارسال درخواست رزرو" }));
    await waitFor(() => expect(authApi.request).toHaveBeenCalledTimes(2));
    const payload = JSON.parse(authApi.request.mock.calls[1][1].body);
    expect(payload.stayGuests).toEqual({ adults: 4, childAges: [7] });
    expect(payload.items).toHaveLength(2);
    expect(payload.propertyDirectContext.propertyId).toBe(1);
    expect(navigation.push).not.toHaveBeenCalledWith(expect.stringMatching(/payment/));
  });

  it("clears the non-secret Direct attempt marker when stay details explicitly renew the key", async () => {
    persistDirect(); signIn();
    const stored = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!);
    stored.directCreationAttempt = { userId: 7, idempotencyKey: "checkout-stable-key" };
    sessionStorage.setItem(bookingCartStorageKey, JSON.stringify(stored));
    render(<BookingCheckoutFlow />);
    fireEvent.change(await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" }), { target: { value: "16:00:00" } });
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).not.toBe("checkout-stable-key"));
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).directCreationAttempt).toBeUndefined();
    expect(authApi.request).not.toHaveBeenCalled();
  });

  it("does not create again if browser storage fails AFTER the server confirmed the Session", async () => {
    persistDirect(); signIn(); navigation.step = "review"; setupDirectApi();
    const set = Storage.prototype.setItem;
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === lastBookingSessionCodeKey) throw new DOMException("Storage unavailable", "QuotaExceededError");
      return set.call(this, key, value);
    });
    try {
      render(<BookingCheckoutFlow />);
      const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
      fireEvent.click(submit);
      await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/book/kashan-house/reservations/O-DIRECT"));
      expect(authApi.request).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("ثبت سفارش انجام نشد")).toBeNull();
    } finally { storage.mockRestore(); }
  });

  it("Marketplace with an explicit properties origin never calls the Direct APIs", async () => {
    const items = bookingItems();
    persistCart(items, { kind: "properties", propertyId: 1, propertySlug: "kashan-house" });
    signIn(); navigation.step = "review";
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(checkout.create).toHaveBeenCalledOnce());
    expect(authApi.request).not.toHaveBeenCalled();
  });

  it("requires price-change confirmation before submitting a multi-room quote", async () => {
    const items = bookingItems().slice(0, 2).map((item, index) => ({
      ...item, adults: 4, children: 1, childAges: [7], stayRooms: 2,
      allocatedAdults: 2, allocatedChildAges: index === 0 ? [7] : [],
    }));
    const updated = items.map((item, index) => ({
      ...item, displayAmount: item.displayAmount + (index === 0 ? 500_000 : 0),
    }));
    checkout.revalidate.mockResolvedValueOnce({ items: updated, priceChanged: true });
    persistCart(items);
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);
    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    fireEvent.click(submit);
    expect(await screen.findByText(/قیمت به‌روز شده است/)).toBeTruthy();
    expect(checkout.create).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(checkout.create).toHaveBeenCalledOnce());
    expect(checkout.create).toHaveBeenCalledWith(updated, "checkout-stable-key", expect.anything());
  });

  it("requires a fresh explicit review when cancellation terms change before submission", async () => {
    const items = bookingItems();
    const updated = items.map(item => ({ ...item, ratePlanId: 12, cancellationPolicyReviewHash: "updated-terms",
      cancellationPolicy: { name: "شرایط به‌روز", description: "متن جدید", freeCancellationDays: 0, penaltyPercentage: null } }));
    checkout.revalidate.mockResolvedValueOnce({ items: updated, priceChanged: false, policyChanged: true });
    persistCart(items); signIn(); navigation.step = "review";
    render(<BookingCheckoutFlow />);
    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    fireEvent.click(submit);
    expect(await screen.findByText(/شرایط لغو به‌روز شده است/)).toBeTruthy();
    expect(checkout.create).not.toHaveBeenCalled();
    const terms = screen.getAllByText("شرایط لغو")[0];
    fireEvent.click(terms);
    expect(screen.getAllByText("متن جدید").length).toBeGreaterThan(0);
    fireEvent.click(submit);
    await waitFor(() => expect(checkout.create).toHaveBeenCalledOnce());
    expect(checkout.create).toHaveBeenCalledWith(updated, "checkout-stable-key", expect.anything());
  });

  it("creates an OnRequest session and routes to canonical detail without initiating payment", async () => {
    const items = onRequestBookingItems();
    persistCart(items);
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("button", { name: "ارسال درخواست رزرو" }));

    await waitFor(() => expect(checkout.create).toHaveBeenCalledTimes(1));
    expect(checkout.create).toHaveBeenCalledWith(
      items,
      "checkout-stable-key",
      expect.objectContaining({ bookingForSelf: true }),
    );
    expect(navigation.push).toHaveBeenCalledWith("/account/booking-sessions/BS-100");
    expect(navigation.push).not.toHaveBeenCalledWith(expect.stringMatching(/payment|payments/));
  });

  it("accepts only one final submission while revalidation is in flight", async () => {
    const items = bookingItems();
    let resolveRevalidation!: (value: { items: BookingCartItem[]; priceChanged: boolean }) => void;
    checkout.revalidate.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRevalidation = resolve; }),
    );
    persistCart(items);
    signIn();
    navigation.step = "review";
    render(<BookingCheckoutFlow />);

    const submit = await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(checkout.revalidate).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).not.toBeNull();
    resolveRevalidation({ items, priceChanged: false });
    await waitFor(() => expect(checkout.create).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem(bookingCartStorageKey)).toBeNull();
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).toBeNull();
  });

  it("prefills an authenticated identity without asking for OTP", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);

    await waitFor(() => expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا"));
    expect(screen.queryByText("وارد حساب خود هستید")).toBeNull();
    expect((screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }) as HTMLInputElement).value).toBe("احمدی");
    expect((screen.getByLabelText(/شماره موبایل/, { selector: "input" }) as HTMLInputElement).value).toBe("09121234567");
    expect((screen.getByLabelText("ایمیل", { selector: "input" }) as HTMLInputElement).value).toBe("sara@example.test");
    expect(screen.getByLabelText("کد ملی", { selector: "input" })).toHaveProperty("value", "0012345678");
    expect(screen.getByLabelText("کد ملی", { selector: "input" })).toHaveProperty("readOnly", true);
    expect(screen.queryByRole("button", { name: "ارسال کد تأیید" })).toBeNull();
    expect(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }).hasAttribute("disabled"))
      .toBe(false);
  });

  it("uses the account national ID over a restored draft and preserves a separate editable other traveler", async () => {
    persistCart();
    signIn({ linkedGuest: { firstName: "سارا", lastName: "احمدی", mobile: "09121234567", email: null, nationalCode: "۰۰۱۲۳۴۵۶۷۹" } });
    sessionStorage.setItem(checkoutStayDetailsStorageKey, JSON.stringify({
      version: 3, ...emptyCheckoutStayDetailsDraft,
      primaryGuest: { ...emptyCheckoutStayDetailsDraft.primaryGuest, firstName: "سارا", lastName: "احمدی", mobile: "09121234567", nationalCode: "" },
    }));
    const view = render(<BookingCheckoutFlow />);
    const nationalCode = await screen.findByLabelText("کد ملی", { selector: "input" });
    expect(nationalCode).toHaveProperty("value", "0012345679");
    expect(nationalCode).toHaveProperty("readOnly", true);
    // A programmatic change must not override the account identity in the request draft either.
    fireEvent.change(nationalCode, { target: { value: "1234567891" } });
    expect(nationalCode).toHaveProperty("value", "0012345679");
    fireEvent.click(screen.getByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    const otherCode = screen.getByLabelText("کد ملی (اختیاری)", { selector: "input" });
    expect(otherCode).toHaveProperty("readOnly", false);
    expect(otherCode).toHaveProperty("value", "");
    fireEvent.change(otherCode, { target: { value: "1234567891" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    expect(screen.getByLabelText("کد ملی", { selector: "input" })).toHaveProperty("value", "0012345679");
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(checkout.create).toHaveBeenCalled());
    expect(checkout.create.mock.calls[0][2].primaryGuest.nationalCode).toBe("0012345679");
  });

  it("allows a complete authenticated identity to continue without email", async () => {
    persistCart();
    signIn({
      email: "",
      linkedGuest: {
        firstName: "سارا",
        lastName: "احمدی",
        mobile: "09121234567",
        email: null,
        nationalCode: null,
      },
    });
    render(<BookingCheckoutFlow />);

    expect((await screen.findByLabelText("ایمیل", { selector: "input" }) as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("وارد حساب خود هستید")).toBeNull();
    expect(screen.queryByRole("heading", { name: "تکمیل اطلاعات حساب" })).toBeNull();
    expect(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }).hasAttribute("disabled"))
      .toBe(false);
  });

  it.each([
    ["lastName", { lastName: "", fullName: "سارا" }],
    ["firstName", { firstName: "", fullName: "احمدی" }],
  ])("shows canonical profile completion when authenticated %s is missing", async (_, overrides) => {
    persistCart();
    signIn(overrides);
    render(<BookingCheckoutFlow />);

    const completion = await screen.findByRole("heading", { name: "تکمیل اطلاعات حساب" });
    const section = completion.closest("section")!;
    expect(within(section).getByLabelText(/^نام\s*\*/, { selector: "input" })).toBeTruthy();
    expect(within(section).getByLabelText(/^نام خانوادگی/, { selector: "input" })).toBeTruthy();
    expect(within(section).queryByLabelText("شماره موبایل", { selector: "input" })).toBeNull();
    expect(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }).hasAttribute("disabled"))
      .toBe(true);
    expect(screen.queryByText("این رزرو برای چه کسی است؟", { selector: "legend" })).toBeNull();
  });

  it("refreshes the authoritative session after profile completion and reveals stay details without losing checkout state", async () => {
    const items = bookingItems();
    persistCart(items);
    sessionStorage.setItem(checkoutStayDetailsStorageKey, JSON.stringify({
      version: 1,
      bookingForSelf: true,
      primaryGuest: { firstName: "", lastName: "", mobile: "", email: "" },
      expectedArrivalTime: "14:00:00",
      specialRequest: "اتاق آرام",
    }));
    signIn({ lastName: "", fullName: "سارا" });
    authApi.request.mockResolvedValueOnce({});
    auth.refreshSession.mockImplementationOnce(async () => {
      signIn({ lastName: "احمدی", fullName: "سارا احمدی" });
      return { user: auth.user };
    });
    const view = render(<BookingCheckoutFlow />);

    const completion = (await screen.findByRole("heading", { name: "تکمیل اطلاعات حساب" })).closest("section")!;
    fireEvent.change(within(completion).getByLabelText(/^نام خانوادگی/, { selector: "input" }), {
      target: { value: "  احمدی  " },
    });
    fireEvent.click(within(completion).getByRole("button", { name: "ذخیره و ادامه" }));

    await waitFor(() => expect(auth.refreshSession).toHaveBeenCalledTimes(1));
    expect(authApi.request).toHaveBeenCalledWith("/auth/me/profile", {
      method: "PATCH",
      body: JSON.stringify({ firstName: "سارا", lastName: "  احمدی  " }),
    });
    view.rerender(<BookingCheckoutFlow />);

    expect(screen.queryByRole("heading", { name: "تکمیل اطلاعات حساب" })).toBeNull();
    expect(await screen.findByRole("heading", { name: "اطلاعات مهمان" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("زمان تقریبی ورود", { selector: "select" }) as HTMLSelectElement).value).toBe("14:00:00");
    expect((screen.getByLabelText("درخواست ویژه", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe("اتاق آرام");
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).not.toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("preserves entered identity and checkout state when profile completion fails", async () => {
    persistCart();
    sessionStorage.setItem(checkoutStayDetailsStorageKey, JSON.stringify({
      version: 1,
      bookingForSelf: true,
      primaryGuest: { firstName: "", lastName: "", mobile: "", email: "" },
      expectedArrivalTime: "",
      specialRequest: "بدون پله",
    }));
    signIn({ lastName: "", fullName: "سارا" });
    authApi.request.mockRejectedValueOnce(new ApiRequestError("Internal error", 500));
    render(<BookingCheckoutFlow />);

    const completion = (await screen.findByRole("heading", { name: "تکمیل اطلاعات حساب" })).closest("section")!;
    const lastNameInput = within(completion).getByLabelText(/^نام خانوادگی/, { selector: "input" }) as HTMLInputElement;
    fireEvent.change(lastNameInput, { target: { value: "احمدی" } });
    fireEvent.click(within(completion).getByRole("button", { name: "ذخیره و ادامه" }));

    expect(await screen.findByText(/ذخیره اطلاعات حساب موقتاً ممکن نیست/)).toBeTruthy();
    expect(lastNameInput.value).toBe("احمدی");
    expect(auth.refreshSession).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }).hasAttribute("disabled"))
      .toBe(true);
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).not.toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("defaults an authenticated user to booking for self without duplicate traveler fields", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);

    expect((await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا");
    expect((screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }) as HTMLInputElement).value).toBe("احمدی");
    expect(screen.queryByText(/رزرو برای سارا احمدی ثبت خواهد شد/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "مهمان اصلی" })).toBeNull();
  });

  it("shows primary guest fields when booking for another person", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    expect(screen.getByRole("heading", { name: "اطلاعات مهمان" })).toBeTruthy();
    expect(screen.getByLabelText(/^نام\s*\*/, { selector: "input" })).toBeTruthy();
    expect(screen.getByLabelText(/^نام خانوادگی\s*\*/, { selector: "input" })).toBeTruthy();
    expect(screen.queryByText(/کد تأیید.*مهمان/)).toBeNull();
  });

  it("restores both self and other guest drafts when the mode changes", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), {
      target: { value: "مریم" },
    });
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), {
      target: { value: "کریمی" },
    });
    fireEvent.change(screen.getByLabelText("شماره موبایل", { selector: "input" }), {
      target: { value: "09121234567" },
    });
    const toggle = screen.getByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" });
    fireEvent.click(toggle);
    expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا");
    fireEvent.click(toggle);
    expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value)
      .toBe("مریم");
    expect((screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }) as HTMLInputElement).value)
      .toBe("کریمی");
  });

  it("keeps the guest form visible and exposes validation when continuing with an empty other guest", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));

    expect(screen.getByText("نام مهمان اصلی را وارد کنید.")).toBeTruthy();
    expect(screen.getByText("نام خانوادگی مهمان اصلی را وارد کنید.")).toBeTruthy();
    expect(screen.getByTestId("checkout-primary-guest-panel").className).toContain("items-start");
  });

  it("requires the other guest first name", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), { target: { value: "احمدی" } });
    fireEvent.change(screen.getByLabelText("ایمیل", { selector: "input" }), { target: { value: "guest@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(screen.getByText("نام مهمان اصلی را وارد کنید.")).toBeTruthy();
    expect(navigation.push).not.toHaveBeenCalledWith("/booking/checkout?step=review");
  });

  it("requires the other guest last name", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: "مریم" } });
    fireEvent.change(screen.getByLabelText("ایمیل", { selector: "input" }), { target: { value: "guest@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(screen.getByText("نام خانوادگی مهمان اصلی را وارد کنید.")).toBeTruthy();
  });

  it("blocks another-person checkout without either mobile or email", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: "مریم" } });
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), { target: { value: "احمدی" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(screen.getAllByText("حداقل شماره موبایل یا ایمیل مهمان اصلی را وارد کنید.").length).toBeGreaterThan(0);
  });

  it("validates provided traveler contact formats and the special-request limit", () => {
    const errors = validateCheckoutStayDetailsDraft({
      ...emptyCheckoutStayDetailsDraft,
      bookingForSelf: false,
      primaryGuest: {
        firstName: "مریم",
        lastName: "احمدی",
        mobile: "123",
        email: "invalid-email",
        nationalCode: "",
      },
      specialRequest: "x".repeat(2001),
    });
    expect(errors.mobile).toBe("فرمت شماره موبایل معتبر نیست.");
    expect(errors.email).toBe("فرمت ایمیل معتبر نیست.");
    expect(errors.specialRequest).toBe("درخواست ویژه نمی‌تواند بیشتر از ۲۰۰۰ نویسه باشد.");
  });

  it("keeps NationalCode optional and enforces only its contract length", () => {
    const valid = validateCheckoutStayDetailsDraft({
      ...emptyCheckoutStayDetailsDraft,
      primaryGuest: {
        firstName: "سارا",
        lastName: "احمدی",
        mobile: "09121234567",
        email: "",
        nationalCode: "",
      },
    });
    expect(valid.nationalCode).toBeUndefined();

    const tooLong = validateCheckoutStayDetailsDraft({
      ...emptyCheckoutStayDetailsDraft,
      primaryGuest: {
        firstName: "سارا",
        lastName: "احمدی",
        mobile: "09121234567",
        email: "",
        nationalCode: "1".repeat(21),
      },
    });
    expect(tooLong.nationalCode).toBe("کد ملی نمی‌تواند بیشتر از ۲۰ نویسه باشد.");
  });

  it.each([
    ["mobile", "09121234567"],
    ["email", "guest@example.test"],
  ])("accepts another guest with %s only", async (field, value) => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: "مریم" } });
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), { target: { value: "احمدی" } });
    fireEvent.change(screen.getByLabelText(field === "mobile" ? "شماره موبایل" : "ایمیل", { selector: "input" }), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=review");
  });

  it("stops requiring other-guest fields after switching back to self", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    const otherGuest = await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" });
    fireEvent.click(otherGuest);
    fireEvent.click(otherGuest);
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا");
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=review");
  });

  it("keeps optional arrival time in the draft and shows it in Step 3", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    const arrival = await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" });
    fireEvent.change(arrival, { target: { value: "14:00:00" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    expect(screen.getByText("۱۴:۰۰")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "بازگشت به اطلاعات" }));
    navigation.step = "information";
    view.rerender(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" }) as HTMLSelectElement).value).toBe("14:00:00");
    view.unmount();
    const restored = render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" }) as HTMLSelectElement).value).toBe("14:00:00");
    restored.unmount();
  });

  it("preserves a bounded special request and rejects restored oversized drafts", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    const request = await screen.findByLabelText("درخواست ویژه", { selector: "textarea" });
    fireEvent.change(request, { target: { value: "اتاق آرام لطفاً" } });
    expect(JSON.parse(sessionStorage.getItem(checkoutStayDetailsStorageKey)!).specialRequest).toBe("اتاق آرام لطفاً");
    view.unmount();
    const restored = render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText("درخواست ویژه", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe("اتاق آرام لطفاً");

    sessionStorage.setItem(checkoutStayDetailsStorageKey, JSON.stringify({
      version: 1,
      bookingForSelf: true,
      primaryGuest: { firstName: "", lastName: "", mobile: "", email: "" },
      expectedArrivalTime: "",
      specialRequest: "x".repeat(2001),
    }));
    restored.unmount();
    render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText("درخواست ویژه", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("shows child ages read-only without asking for them again", async () => {
    persistCart();
    signIn();
    render(<BookingCheckoutFlow />);
    expect(await screen.findByText(/۱ کودک \(۷ سال\)/)).toBeTruthy();
    expect(screen.queryByLabelText(/سن کودک/)).toBeNull();
  });

  it("reviews the selected primary guest without duplicating booking-owner identity", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: "مریم" } });
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), { target: { value: "کریمی" } });
    fireEvent.change(screen.getByLabelText("ایمیل", { selector: "input" }), { target: { value: "guest@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    expect(await screen.findByRole("heading", { name: "اطلاعات مهمان" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "اطلاعات رزروکننده" })).toBeNull();
    expect(screen.getByText("مریم کریمی")).toBeTruthy();
  });

  it("submits other guest, arrival, and special request once without identity IDs", async () => {
    const items = bookingItems();
    persistCart(items);
    signIn();
    const view = render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "مهمان اصلی شخص دیگری است" }));
    fireEvent.change(screen.getByLabelText(/^نام\s*\*/, { selector: "input" }), { target: { value: " مریم " } });
    fireEvent.change(screen.getByLabelText(/^نام خانوادگی/, { selector: "input" }), { target: { value: " کریمی " } });
    fireEvent.change(screen.getByLabelText("شماره موبایل", { selector: "input" }), { target: { value: "۰۹۱۲۱۲۳۴۵۶۷" } });
    fireEvent.change(screen.getByLabelText("زمان تقریبی ورود", { selector: "select" }), { target: { value: "15:00:00" } });
    fireEvent.change(screen.getByLabelText("درخواست ویژه", { selector: "textarea" }), { target: { value: "  تخت کودک  " } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));

    await waitFor(() => expect(checkout.create).toHaveBeenCalled());
    const details = checkout.create.mock.calls[0][2];
    expect(details).toEqual({
      bookingForSelf: false,
      primaryGuest: {
        firstName: "مریم",
        lastName: "کریمی",
        mobile: "09121234567",
        email: null,
        nationalCode: null,
      },
      expectedArrivalTime: "15:00:00",
      expectedArrivalDayOffset: 0,
      specialRequest: "تخت کودک",
    });
    expect(details).not.toHaveProperty("userId");
    expect(details).not.toHaveProperty("guestId");
    expect(items.every((item) => item.notes === null)).toBe(true);
  });

  it("loads public reception hours and keeps outside-hours guidance non-blocking", async () => {
    propertyApi.fetch.mockResolvedValue({
      id: 1,
      regularReceptionFrom: "14:00:00",
      regularReceptionUntil: "23:00:00",
    });
    const items = bookingItems();
    persistCart(items);
    signIn();
    const view = render(<BookingCheckoutFlow />);

    expect(await screen.findByText(/۱۴:۰۰ تا ۲۳:۰۰/)).toBeTruthy();
    expect(propertyApi.fetch).toHaveBeenCalledWith("/properties/kashan-house");
    fireEvent.change(screen.getByLabelText("زمان تقریبی ورود", { selector: "select" }), {
      target: { value: "23:59:00" },
    });
    expect(screen.getByRole("alert").textContent).toContain("پشتیبانی کوچ");
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=review");
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    expect(screen.getByText("۲۳:۵۹")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("پشتیبانی کوچ");

    fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    await waitFor(() => expect(checkout.create).toHaveBeenCalledWith(
      items,
      expect.any(String),
      expect.objectContaining({ expectedArrivalTime: "23:59:00", expectedArrivalDayOffset: 0 }),
    ));
  });

  it("requires a guest-supplied next-day time and restores the structured arrival", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    const arrival = await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" });
    fireEvent.change(arrival, { target: { value: "next-day" } });

    expect((screen.getByLabelText(/ساعت تقریبی ورود در بامداد روز بعد/, { selector: "input" }) as HTMLInputElement).value).toBe("");
    expect(validateCheckoutStayDetailsDraft({
      ...emptyCheckoutStayDetailsDraft,
      expectedArrivalTime: "",
      expectedArrivalDayOffset: 1,
    }).expectedArrivalTime).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    expect(navigation.push).not.toHaveBeenCalledWith("/booking/checkout?step=review");

    fireEvent.change(screen.getByLabelText(/ساعت تقریبی ورود در بامداد روز بعد/, { selector: "input" }), {
      target: { value: "01:30" },
    });
    expect(JSON.parse(sessionStorage.getItem(checkoutStayDetailsStorageKey)!).expectedArrivalDayOffset).toBe(1);
    expect(JSON.parse(sessionStorage.getItem(checkoutStayDetailsStorageKey)!).expectedArrivalTime).toBe("01:30");
    view.unmount();
    render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText(/ساعت تقریبی ورود در بامداد روز بعد/, { selector: "input" }) as HTMLInputElement).value).toBe("01:30");
    expect((screen.getByLabelText("زمان تقریبی ورود", { selector: "select" }) as HTMLSelectElement).value).toBe("next-day");
    const restored = restoreCheckoutStayDetailsDraft(sessionStorage.getItem(checkoutStayDetailsStorageKey));
    expect(toBookingCheckoutStayDetails(restored)).toMatchObject({
      expectedArrivalTime: "01:30:00",
      expectedArrivalDayOffset: 1,
    });
  });

  it("discards a legacy after-midnight sentinel rather than submitting it", () => {
    const restored = restoreCheckoutStayDetailsDraft(JSON.stringify({
      version: 2,
      bookingForSelf: true,
      primaryGuest: { firstName: "", lastName: "", mobile: "", email: "", nationalCode: "" },
      expectedArrivalTime: "later midnight",
      specialRequest: "",
    }));
    expect(restored.expectedArrivalTime).toBe("");
    expect(restored.expectedArrivalDayOffset).toBeNull();
  });

  it("keeps cart and stay draft when final creation fails", async () => {
    persistCart();
    signIn();
    navigation.step = "review";
    checkout.create.mockRejectedValueOnce(new Error("ثبت سفارش موقتاً ممکن نیست."));
    render(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" }));
    expect(await screen.findByText("ثبت سفارش موقتاً ممکن نیست.")).toBeTruthy();
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
    expect(sessionStorage.getItem(checkoutStayDetailsStorageKey)).not.toBeNull();
  });

  it("renews idempotency only for material stay-detail edits", async () => {
    persistCart();
    signIn();
    const view = render(<BookingCheckoutFlow />);
    const initialKey = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey;
    fireEvent.change(await screen.findByLabelText("زمان تقریبی ورود", { selector: "select" }), { target: { value: "16:00:00" } });
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).not.toBe(initialKey));
    const editedKey = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey;
    fireEvent.click(screen.getByRole("button", { name: "ادامه به نهایی‌سازی" }));
    navigation.step = "review";
    view.rerender(<BookingCheckoutFlow />);
    fireEvent.click(await screen.findByRole("button", { name: "بازگشت به اطلاعات" }));
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey).toBe(editedKey);
  });

  it("sends OTP for an existing user, reflects cooldown, and stays in checkout after verification", async () => {
    persistCart();
    authApi.request
      .mockResolvedValueOnce({
        sent: true,
        requiresRegistration: false,
        expiresAtUtc: "2026-08-18T10:03:00Z",
        devOtpCode: null,
      })
      .mockResolvedValueOnce({ token: "checkout-token" });
    auth.refreshSession.mockImplementation(async () => {
      signIn();
      return { user: auth.user };
    });
    render(<BookingCheckoutFlow />);

    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), {
      target: { value: "۰۹۱۲۱۲۳۴۵۶۷" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ارسال کد تأیید" }));

    expect(await screen.findByLabelText(/کد تأیید/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "ارسال مجدد تا ۶۰ ثانیه" }).hasAttribute("disabled"))
      .toBe(true);
    expect(authApi.request).toHaveBeenNthCalledWith(1, "/auth/request-otp", expect.objectContaining({
      method: "POST",
    }));
    expect(JSON.parse((authApi.request.mock.calls[0][1] as RequestInit).body as string).nationalCode).toBeNull();

    fireEvent.change(screen.getByLabelText(/کد تأیید/), {
      target: { value: "۱۲۳۴۵۶" },
    });
    fireEvent.click(screen.getByRole("button", { name: "تأیید و ادامه" }));

    await waitFor(() => expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا"));
    expect(authApi.setToken).toHaveBeenCalledWith("checkout-token");
    expect(navigation.push).not.toHaveBeenCalledWith(expect.stringMatching(/^\/login/));
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it("creates a new User through the existing OTP endpoint and preserves the cart", async () => {
    persistCart();
    authApi.request
      .mockResolvedValueOnce({
        sent: false,
        requiresRegistration: true,
        expiresAtUtc: null,
      })
      .mockResolvedValueOnce({
        sent: true,
        requiresRegistration: false,
        expiresAtUtc: "2026-08-18T10:03:00Z",
        devOtpCode: null,
      })
      .mockResolvedValueOnce({ token: "new-user-token" });
    auth.refreshSession.mockImplementation(async () => {
      signIn();
      return { user: auth.user };
    });
    render(<BookingCheckoutFlow />);

    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), {
      target: { value: "09129876543" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ارسال کد تأیید" }));

    expect(await screen.findByText("تکمیل اطلاعات حساب")).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText(/نام/)[0], { target: { value: "مینا" } });
    fireEvent.change(screen.getByLabelText(/نام خانوادگی/), { target: { value: "کریمی" } });
    fireEvent.change(screen.getByLabelText(/کد ملی/), { target: { value: "۱۲۳۴۵۶۷۸۹۱" } });
    fireEvent.change(screen.getByLabelText("ایمیل"), { target: { value: "mina@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "ساخت حساب و ارسال کد" }));

    expect(await screen.findByLabelText(/کد تأیید/)).toBeTruthy();
    const registrationPayload = JSON.parse(
      (authApi.request.mock.calls[1][1] as RequestInit).body as string,
    );
    expect(registrationPayload).toEqual(expect.objectContaining({
      allowRegistration: true,
      email: "mina@example.test",
      firstName: "مینا",
      lastName: "کریمی",
      nationalCode: "1234567891",
      mobile: "09129876543",
    }));

    fireEvent.change(screen.getByLabelText(/کد تأیید/), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "تأیید و ادامه" }));
    await waitFor(() => expect((screen.getByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا"));
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
  });

  it("blocks checkout registration with an invalid NationalId before requesting another OTP", async () => {
    persistCart();
    authApi.request.mockResolvedValueOnce({
      sent: false,
      requiresRegistration: true,
      expiresAtUtc: null,
    });
    render(<BookingCheckoutFlow />);

    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), {
      target: { value: "09129876543" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ارسال کد تأیید" }));
    await screen.findByText("تکمیل اطلاعات حساب");
    fireEvent.change(screen.getAllByLabelText(/نام/)[0], { target: { value: "مینا" } });
    fireEvent.change(screen.getByLabelText(/نام خانوادگی/), { target: { value: "کریمی" } });
    fireEvent.change(screen.getByLabelText(/کد ملی/), { target: { value: "1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: "ساخت حساب و ارسال کد" }));

    expect(screen.getByText("کد ملی معتبر نیست.")).toBeTruthy();
    expect(screen.getByLabelText(/کد ملی/).getAttribute("aria-invalid")).toBe("true");
    expect(authApi.request).toHaveBeenCalledTimes(1);
  });

  it("shows a safe invalid OTP error and does not allow progression", async () => {
    persistCart();
    authApi.request
      .mockResolvedValueOnce({
        sent: true,
        requiresRegistration: false,
        expiresAtUtc: "2026-08-18T10:03:00Z",
        devOtpCode: null,
      })
      .mockRejectedValueOnce(new ApiRequestError("Invalid or expired OTP code.", 401));
    render(<BookingCheckoutFlow />);

    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), {
      target: { value: "09121234567" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ارسال کد تأیید" }));
    fireEvent.change(await screen.findByLabelText(/کد تأیید/), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "تأیید و ادامه" }));

    expect(await screen.findByText(/کد تأیید نامعتبر یا منقضی شده است/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeNull();
    expect(checkout.create).not.toHaveBeenCalled();
  });

  it("allows changing the mobile before OTP verification", async () => {
    persistCart();
    authApi.request.mockResolvedValueOnce({
      sent: true,
      requiresRegistration: false,
      expiresAtUtc: "2026-08-18T10:03:00Z",
      devOtpCode: null,
    });
    render(<BookingCheckoutFlow />);

    fireEvent.change(await screen.findByLabelText(/شماره موبایل/), {
      target: { value: "09121234567" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ارسال کد تأیید" }));
    fireEvent.click(await screen.findByRole("button", { name: "تغییر شماره موبایل" }));

    const mobileInput = screen.getByLabelText(/شماره موبایل/) as HTMLInputElement;
    expect(mobileInput.value).toBe("09121234567");
    fireEvent.change(mobileInput, { target: { value: "09129876543" } });
    expect(mobileInput.value).toBe("09129876543");
    expect(screen.queryByLabelText(/کد تأیید/)).toBeNull();
  });

  it("restores the authenticated checkout and cart after a refresh", async () => {
    persistCart();
    signIn();
    const first = render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا");
    first.unmount();

    render(<BookingCheckoutFlow />);
    expect((await screen.findByLabelText(/^نام\s*\*/, { selector: "input" }) as HTMLInputElement).value).toBe("سارا");
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(3);
  });

  it("returns to identity resolution if the session disappears before final submission", async () => {
    persistCart();
    signIn();
    navigation.step = "review";
    const view = render(<BookingCheckoutFlow />);
    expect(await screen.findByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeTruthy();

    auth.authenticated = false;
    auth.user = null;
    view.rerender(<BookingCheckoutFlow />);

    expect(await screen.findByText(/نشست شما در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ثبت رزرو و ادامه به پرداخت" })).toBeNull();
    expect(checkout.create).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(bookingCartStorageKey)).not.toBeNull();
  });

});
