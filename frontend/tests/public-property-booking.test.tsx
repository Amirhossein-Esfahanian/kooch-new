import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  currencyLabel: "تومان",
  fetchProperty: vi.fn(),
  fetchOptions: vi.fn(),
  fetchCandidates: vi.fn(),
  fetchQuote: vi.fn(),
  fetchCalendar: vi.fn(),
}));
const navigation = vi.hoisted(() => ({
  slug: "kashan-house",
  push: vi.fn(),
  replace: vi.fn(),
  scrollIntoView: vi.fn(),
}));
const visitAuth = vi.hoisted(() => ({
  authenticated: false,
  loading: false,
  platformRole: null as "SuperAdmin" | "AdminAssistant" | "Client" | null,
  propertyMemberships: [] as { propertyId: number; isActive: boolean; membershipStatus: "Active" }[],
}));

let searchParams = new URLSearchParams({
  checkIn: "2030-08-10",
  checkOut: "2030-08-12",
  adults: "2",
  rooms: "1",
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: navigation.slug }),
  usePathname: () => "/properties/kashan-house",
  useRouter: () => navigation,
  useSearchParams: () => searchParams,
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => visitAuth,
}));
vi.mock("@/lib/currency", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/currency")>();
  return { ...actual, useSiteCurrencyLabel: () => api.currencyLabel };
});
vi.mock("@/components/KoochCompactDateRangePicker", () => ({
  KoochCompactDateRangePicker: ({
    calendarType,
    daySpacing,
    disablePastDates,
    fieldSize,
    independentEndpoints,
    allowSameDay,
    minRangeLength,
    rangeDurationMode,
    onChange,
    value,
  }: {
    calendarType: string;
    daySpacing: string;
    disablePastDates: boolean;
    fieldSize: string;
    independentEndpoints?: boolean;
    allowSameDay?: boolean;
    minRangeLength?: number;
    rangeDurationMode?: string;
    onChange: (value: {
      startDate: string | null;
      endDate: string | null;
    }) => void;
    value: { startDate: string | null; endDate: string | null };
  }) => (
    <div
      data-calendar-type={calendarType}
      data-day-spacing={daySpacing}
      data-disable-past-dates={String(disablePastDates)}
      data-field-size={fieldSize}
      data-stay-rules={JSON.stringify({ independentEndpoints, allowSameDay, minRangeLength, rangeDurationMode })}
      data-testid="booking-date-picker"
    >
      انتخاب تاریخ اقامت
      <output data-testid="booking-date-value">
        {value.startDate ?? ""}|{value.endDate ?? ""}
      </output>
      <button
        type="button"
        onClick={() => onChange({ startDate: "2030-08-20", endDate: null })}
      >
        انتخاب فقط ورود آزمایشی
      </button>
      <button
        type="button"
        onClick={() =>
          onChange({ startDate: "2030-08-20", endDate: "2030-08-22" })
        }
      >
        تغییر تاریخ آزمایشی
      </button>
      <button
        type="button"
        onClick={() =>
          onChange({ startDate: "2030-08-10", endDate: "2030-08-12" })
        }
      >
        بازگشت به تاریخ اولیه
      </button>
    </div>
  ),
}));
vi.mock("@/components/GuestSelector", () => ({
  GuestSelector: ({
    className,
    controlClassName,
    onChange,
  }: {
    className?: string;
    controlClassName?: string;
    onChange: (value: {
      adults: number;
      children: number;
      childAges: number[];
      rooms: number;
    }) => void;
  }) => (
    <div
      className={className}
      data-control-class={controlClassName}
      data-testid="booking-guest-selector"
    >
      انتخاب مهمان و تعداد اتاق
      <button
        type="button"
        onClick={() =>
          onChange({ adults: 3, children: 0, childAges: [], rooms: 1 })
        }
      >
        تغییر مهمانان آزمایشی
      </button>
      <button
        type="button"
        onClick={() =>
          onChange({ adults: 2, children: 1, childAges: [7], rooms: 1 })
        }
      >
        افزودن کودک آزمایشی
      </button>
      <button
        type="button"
        onClick={() =>
          onChange({ adults: 2, children: 0, childAges: [], rooms: 2 })
        }
      >
        تغییر تعداد اتاق آزمایشی
      </button>
      <button type="button" onClick={() => onChange({ adults: 4, children: 0, childAges: [], rooms: 2 })}>
        چهار بزرگسال و دو اتاق آزمایشی
      </button>
    </div>
  ),
}));
vi.mock("@/lib/public-properties", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/public-properties")>();
  return {
    ...actual,
    fetchPublicApi: api.fetchProperty,
    fetchPublicRoomTypeCalendar: api.fetchCalendar,
  };
});
vi.mock("@/lib/booking-sessions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/booking-sessions")>();
  return { ...actual, fetchBookingOptions: api.fetchOptions,
    fetchBookingCandidates: api.fetchCandidates, fetchBookingQuote: api.fetchQuote };
});
vi.mock("@/components/property/PropertyLocationMap", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/property/PropertyLocationMap")>();
  return {
    ...actual,
    PropertyLocationMap: ({
      latitude,
      longitude,
      propertyName,
    }: {
      latitude: number | null;
      longitude: number | null;
      propertyName?: string;
    }) =>
      actual.getValidPublicLocation(latitude, longitude) ? (
        <div
          data-latitude={latitude}
          data-longitude={longitude}
          data-property-name={propertyName}
          data-testid="public-property-location-map"
        >
          موقعیت اقامتگاه
        </div>
      ) : null,
  };
});

import PublicPropertyPage from "@/app/properties/[slug]/page";
import { PropertyBookingLanding } from "@/components/booking/PropertyBookingLanding";
import { formatBookingDateRange } from "@/components/booking/booking-display";
import {
  bookingCartStorageKey,
  expandBookingCartSelection,
} from "@/components/booking/BookingCartProvider";

const property = {
  id: 1,
  name: "خانه کاشان",
  englishName: "Kashan House",
  slug: "kashan-house",
  seoTitle: null,
  seoDescription: null,
  city: "کاشان",
  country: "IR",
  address: "خیابان علوی",
  description: "اقامتگاهی سنتی",
  shortDescription: "خانه سنتی",
  coverImageUrl: null,
  status: "Approved" as const,
  propertyType: "TraditionalHouse",
  inventoryMode: "TypeBasedInventory" as const,
  checkInTime: "14:00:00",
  checkOutTime: "12:00:00",
  latitude: null,
  longitude: null,
  hasElevator: false,
  isWheelchairAccessible: null,
  hasGroundFloorRoom: null,
  hasAccessibleBathroom: null,
  isInstantBooking: true,
  startingPrice: 2_000_000,
  matchingRoomTypesCount: 1,
  matchingRoomTypes: [],
  guestFitStatus: "Fits",
  availabilitySummary: "Available",
  availabilityStatusSummary: "Available" as const,
  promotions: [],
  freeChildAgeLimit: null,
  maxFreeChildren: null,
  images: [],
  descriptionSections: [],
  commonAreas: [],
  settings: [],
  amenities: [],
  nearbyPlaces: [],
  views: [],
  roomTypes: [
    {
      id: 10,
      name: "اتاق شاه‌نشین",
      englishName: null,
      description: "اتاقی رو به حیاط مرکزی",
      basePrice: 2_000_000,
      availabilityPrice: 2_000_000,
      displayPrice: 2_000_000,
      availabilityStatus: "Available" as const,
      inventoryMode: "TypeBasedInventory" as const,
      totalInventory: 3,
      activeRoomCount: 0,
      maxAdults: 2,
      maxChildren: 1,
      allowExtraGuest: false,
      maxExtraGuests: 0,
      notes: null,
      floorNumber: 1,
      stairCount: 4,
      hasWindow: true,
      hasPrivateBathroom: true,
      bedInformation: ["1 x Double Bed"],
      images: [
        {
          id: 101,
          url: "/room-1.jpg",
          altText: "نمای اتاق شاه‌نشین",
          caption: "نمای اصلی",
          tag: null,
          isCover: true,
        },
        {
          id: 102,
          url: "/room-2.jpg",
          altText: "حیاط اتاق شاه‌نشین",
          caption: null,
          tag: null,
          isCover: false,
        },
      ],
      amenities: [{ id: 1, name: "حمام اختصاصی", category: "اتاق" }],
    },
  ],
};

const availableOptions = {
  propertyId: 1,
  propertyName: property.name,
  propertySlug: property.slug,
  checkInDate: "2030-08-10",
  checkOutDate: "2030-08-12",
  adults: 2,
  children: 0,
  childAges: [],
  unavailableRoomTypes: [],
  roomTypes: [
    {
      roomTypeId: 10,
      name: "اتاق شاه‌نشین",
      englishName: null,
      inventoryMode: "TypeBasedInventory" as const,
      availableCount: 3,
      bookingMode: "Instant" as const,
      maxAdults: 2,
      maxChildren: 0,
      allowExtraGuest: false,
      maxExtraGuests: 0,
      nightsCount: 2,
      finalAmount: 4_000_000,
      currency: "IRR",
      defaultMealPlanName: null,
      defaultMealPlanSlug: null,
      rooms: [],
    },
  ],
};

const availableWithRatePlans = {
  ...availableOptions,
  roomTypes: [
    {
      ...availableOptions.roomTypes[0],
      ratePlans: [
        {
          ratePlanId: 12,
          name: "بدون صبحانه",
          mealPlanName: "Room Only",
          mealPlanSlug: "room-only",
          minimumNights: null,
          finalAmount: 2_700_000,
          currency: "IRR",
        },
        {
          ratePlanId: 13,
          name: "فول‌برد",
          mealPlanName: "سه وعده غذا",
          mealPlanSlug: "full-board",
          minimumNights: null,
          finalAmount: 4_600_000,
          currency: "IRR",
        },
      ],
    },
  ],
};

const multiCandidates = {
  propertyId: 1, checkInDate: "2030-08-10", checkOutDate: "2030-08-12",
  rooms: 2, adults: 4, childAges: [], requiresBookingQuote: true,
  roomTypes: [{
    roomTypeId: 10, name: "اتاق شاه‌نشین", roomKind: "Room", inventoryMode: "TypeBasedInventory",
    availableCount: 3, bookingMode: "Instant", maxAdults: 2, maxChildren: 1,
    allowExtraGuest: false, maxExtraGuests: 0, defaultMealPlanName: "صبحانه",
    defaultMealPlanSlug: "breakfast", rooms: [],
    ratePlans: [{ ratePlanId: 12, name: "بدون صبحانه", mealPlanName: null,
      mealPlanSlug: null, minimumNights: null }],
  }],
};

function multiQuote(selections: Array<{ roomTypeId: number; quantity: number; ratePlanId: number | null }>,
  childAges: number[] = [], amounts = [4_000_000, 4_000_000]) {
  const rooms = selections.flatMap((selection) => Array.from({ length: selection.quantity }, () => selection));
  return {
    propertyId: 1, checkInDate: "2030-08-10", checkOutDate: "2030-08-12",
    adults: 4, childAges,
    rooms: rooms.map((selection, index) => ({
      selectedRoomIndex: index, roomTypeId: selection.roomTypeId,
      ratePlanId: selection.ratePlanId, adults: 2,
      childAges: index === 0 ? childAges : [], bookingMode: "Instant",
      finalAmount: amounts[index], currency: "IRR",
    })),
    totalAmount: amounts.reduce((sum, amount) => sum + amount, 0), currency: "IRR",
  };
}

const changedStayHint =
  "این نتایج برای تاریخ یا مهمان‌های متفاوتی است. با انتخاب اتاق جدید می‌توانید انتخاب‌های فعلی را جایگزین کنید.";

async function findQuotedSummary() {
  const summary = await screen.findByTestId("booking-choices-summary");
  await waitFor(() => expect(within(summary).getByRole("button", { name: "ادامه رزرو" }).hasAttribute("disabled")).toBe(false));
  return summary;
}

function storeExistingCart({
  checkIn = "2030-08-10",
  checkOut = "2030-08-12",
  adults = 2,
  children = 0,
  childAges = [],
}: {
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  childAges?: number[];
} = {}) {
  const items = expandBookingCartSelection({
    propertyId: 1,
    propertyName: property.name,
    propertySlug: property.slug,
    bookingMode: "Instant",
    roomTypeId: 10,
    roomTypeName: property.roomTypes[0].name,
    checkIn,
    checkOut,
    adults,
    children,
    childAges,
    notes: null,
    displayAmount: 4_000_000,
    currency: "IRR",
    quantity: 1,
  });
  sessionStorage.setItem(
    bookingCartStorageKey,
    JSON.stringify({
      propertyId: 1,
      propertyName: property.name,
      propertySlug: property.slug,
      bookingMode: "Instant",
      idempotencyKey: "context-hint-test",
      checkoutRequested: false,
      items,
    }),
  );
}

describe("public property booking integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigation.slug = "kashan-house";
    visitAuth.authenticated = false;
    visitAuth.loading = false;
    visitAuth.platformRole = null;
    visitAuth.propertyMemberships = [];
    api.currencyLabel = "تومان";
    sessionStorage.clear();
    searchParams = new URLSearchParams({
      checkIn: "2030-08-10",
      checkOut: "2030-08-12",
      adults: "2",
      rooms: "1",
    });
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: navigation.scrollIntoView,
    });
    api.fetchProperty.mockResolvedValue(property);
    api.fetchOptions.mockResolvedValue(availableOptions);
    api.fetchCandidates.mockResolvedValue(multiCandidates);
    api.fetchQuote.mockImplementation((_slug, request) => Promise.resolve(multiQuote(request.selections, request.childAges)));
    api.fetchCalendar.mockResolvedValue({
      roomTypeId: 10,
      from: "2026-09-23",
      to: "2026-11-21",
      days: [],
    });
  });

  it("reuses the real single-room booking controls from the branded landing without adding the preview", async () => {
    render(<PropertyBookingLanding />);
    const card = await screen.findByTestId("room-type-card-10");
    expect(JSON.parse(screen.getByTestId("booking-date-picker").getAttribute("data-stay-rules")!)).toEqual({
      independentEndpoints: true, allowSameDay: false, minRangeLength: 1, rangeDurationMode: "exclusive",
    });
    expect(screen.queryByTestId("property-search-context")).toBeNull();
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(bookingCartStorageKey)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بازگشت به تاریخ اولیه" }));
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    const select = await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین" });
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    fireEvent.click(select);
    expect(await screen.findByTestId("booking-choices-summary")).toBeTruthy();
    expect(screen.getByTestId("room-selection-region").className).not.toContain("lg:grid-cols-");
    expect(api.fetchOptions).toHaveBeenCalledWith("kashan-house", expect.objectContaining({ adults: 2 }));
    expect(api.fetchCandidates).not.toHaveBeenCalled();
    const launcher = screen.getAllByRole("button", { name: "ادامه رزرو" })[0];
    launcher.focus();
    fireEvent.click(launcher);
    const dialog = await screen.findByRole("dialog", { name: "تکمیل رزرو خانه کاشان" });
    expect(within(dialog).getByLabelText(/شماره موبایل/)).toBeTruthy();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).propertyEntry).toEqual({
      kind: "book", propertyId: property.id, propertySlug: "kashan-house", rooms: 1,
    });
    expect(navigation.scrollIntoView.mock.contexts).toContain(document.getElementById("property-rooms"));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(launcher));
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).checkoutRequested).toBe(false);
    fireEvent.click(launcher);
    const reopened = await screen.findByRole("dialog");
    fireEvent.click(within(reopened).getByRole("button", { name: "ویرایش انتخاب اقامت" }));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("property-rooms")));
  });

  it("reuses candidates, quantity selection and authoritative quote on the branded landing", async () => {
    render(<PropertyBookingLanding />);
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(screen.getByRole("button", { name: "بازگشت به تاریخ اولیه" }));
    fireEvent.click(screen.getByRole("button", { name: "چهار بزرگسال و دو اتاق آزمایشی" }));
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    fireEvent.click(await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(api.fetchQuote).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(await findQuotedSummary()).toBeTruthy();
    expect(api.fetchCandidates).toHaveBeenCalledWith("kashan-house", expect.objectContaining({ rooms: 2, adults: 4, childAges: [] }));
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(api.fetchQuote.mock.calls[0][1]).toEqual({ checkInDate: "2030-08-10", checkOutDate: "2030-08-12", adults: 4, childAges: [], selections: [{ roomTypeId: 10, ratePlanId: null, quantity: 2 }] });
    expect(screen.getAllByText("۸٬۰۰۰٬۰۰۰ تومان").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "ادامه رزرو" })[0]);
    expect(await screen.findByRole("dialog", { name: "تکمیل رزرو خانه کاشان" })).toBeTruthy();
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it.each(["landing", "marketplace"])("reads repeated child ages on the %s and searches the actual results once", async (entry) => {
    searchParams = new URLSearchParams("checkIn=2030-08-10&checkOut=2030-08-12&adults=2&rooms=1&children=2&childAges=4&childAges=9");
    api.fetchOptions.mockResolvedValue({ ...availableOptions, children: 2, childAges: [4, 9] });
    render(entry === "landing" ? <PropertyBookingLanding /> : <PublicPropertyPage />);
    await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" });
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
    expect(api.fetchOptions).toHaveBeenCalledWith("kashan-house", expect.objectContaining({
      checkIn: "2030-08-10", checkOut: "2030-08-12", adults: 2, children: 2, childAges: [4, 9],
    }));
    expect(navigation.scrollIntoView.mock.contexts).toContain(document.getElementById("property-rooms"));
    expect(document.querySelectorAll("#property-rooms")).toHaveLength(1);
  });

  describe("visit tracking", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function renderVisitPage() {
    render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  }

  async function passVisibleVisitDelay() {
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  }

  it("records an approved visible property after two seconds and reuses its tab session on refresh", async () => {
    const post = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", post);
    vi.useFakeTimers();
    const first = render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
    expect(post).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe("/api/backend/properties/kashan-house/visits");
    const sessionId = JSON.parse(post.mock.calls[0][1].body).sessionId as string;
    expect(sessionId).toMatch(/^[A-Za-z0-9_-]{32,128}$/);
    first.unmount();
    await renderVisitPage();
    await passVisibleVisitDelay();
    expect(post).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("kooch.propertyVisit.sessionId.v1")).toBe(sessionId);
  });

  it("waits for a visible tab and restarts the two-second delay after hiding", async () => {
    const post = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", post);
    let visible = false;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible ? "visible" : "hidden");
    vi.useFakeTimers();
    await renderVisitPage();
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    visible = true;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    visible = false;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    visible = true;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await passVisibleVisitDelay();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("does not record failed loads or management previews", async () => {
    const post = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", post);
    vi.useFakeTimers();
    api.fetchProperty.mockRejectedValueOnce(new Error("unavailable"));
    const failed = render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    failed.unmount();
    api.fetchProperty.mockResolvedValueOnce({ ...property, status: "Pending" });
    const unpublished = render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    unpublished.unmount();
    visitAuth.authenticated = true;
    visitAuth.platformRole = "SuperAdmin";
    const admin = render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    admin.unmount();
    visitAuth.platformRole = "Client";
    visitAuth.propertyMemberships = [{ propertyId: property.id, isActive: true, membershipStatus: "Active" }];
    await renderVisitPage();
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
  });

  it("ignores an old Property response after the route changes", async () => {
    let resolveOld!: (value: typeof property) => void;
    api.fetchProperty.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const post = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", post);
    vi.useFakeTimers();
    const page = render(<PublicPropertyPage />);
    navigation.slug = "new-property";
    api.fetchProperty.mockResolvedValueOnce({ ...property, id: 2, slug: "new-property" });
    page.rerender(<PublicPropertyPage />);
    await act(async () => { resolveOld(property); await Promise.resolve(); await Promise.resolve(); });
    await passVisibleVisitDelay();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe("/api/backend/properties/new-property/visits");
  });

  it("keeps tracking failures silent and waits for authentication resolution", async () => {
    const post = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", post);
    visitAuth.loading = true;
    vi.useFakeTimers();
    const page = render(<PublicPropertyPage />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await passVisibleVisitDelay();
    expect(post).not.toHaveBeenCalled();
    visitAuth.loading = false;
    page.rerender(<PublicPropertyPage />);
    await passVisibleVisitDelay();
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("offline")).toBeNull();
    expect(api.fetchOptions).not.toHaveBeenCalled();
  });
  });

  it("uses candidate-only offers and an authoritative quote for four adults in two double rooms", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    render(<PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" });
    expect(api.fetchCandidates).toHaveBeenCalledWith("kashan-house", expect.objectContaining({
      rooms: 2, adults: 4, childAges: [],
    }));
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(within(card).queryByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeNull();
    expect(within(card).getAllByText("قیمت پس از انتخاب همه اتاق‌ها")).toHaveLength(2);
    fireEvent.click(within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(api.fetchQuote).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    expect(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }).hasAttribute("disabled")).toBe(true);
    expect(api.fetchQuote.mock.calls[0][1]).toEqual({
      checkInDate: "2030-08-10", checkOutDate: "2030-08-12", adults: 4,
      childAges: [], selections: [{ roomTypeId: 10, ratePlanId: null, quantity: 2 }],
    });
    expect(await findQuotedSummary()).toBeTruthy();
    expect(screen.getAllByText("۸٬۰۰۰٬۰۰۰ تومان").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "ادامه رزرو" })[0]);
    expect(navigation.push).toHaveBeenCalledWith("/booking/checkout?step=information");
  });

  it.each(["landing", "marketplace"])("keeps the %s draft visible through partial/pending quotes and distinguishes the request limit from inventory", async (entry) => {
    searchParams = new URLSearchParams("checkIn=2030-08-10&checkOut=2030-08-12&adults=4&rooms=2&children=0");
    const secondRoom = { ...property.roomTypes[0], id: 20, name: "سوئیت بزرگ" };
    api.fetchProperty.mockResolvedValue({ ...property, roomTypes: [...property.roomTypes, secondRoom] });
    api.fetchCandidates.mockResolvedValue({ ...multiCandidates, roomTypes: [multiCandidates.roomTypes[0],
      { ...multiCandidates.roomTypes[0], roomTypeId: 20, name: secondRoom.name, ratePlans: [] },
    ] });
    let resolveQuote!: (value: ReturnType<typeof multiQuote>) => void;
    api.fetchQuote.mockImplementationOnce(() => new Promise((resolve) => { resolveQuote = resolve; }));
    render(entry === "landing" ? <PropertyBookingLanding /> : <PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    const suite = await screen.findByTestId("room-type-card-20");
    const add = await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" });
    add.focus();
    fireEvent.click(add);
    const summary = screen.getByTestId("booking-choices-summary");
    expect(document.activeElement).toBe(within(card).getByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(within(summary).getByText("اتاق شاه‌نشین")).toBeTruthy();
    expect(summary.textContent).toContain("۱ از ۲ اتاق");
    expect(summary.textContent).not.toContain("تومان");
    fireEvent.click(within(summary).getByRole("button", { name: "ادامه رزرو" }));
    expect(navigation.push).not.toHaveBeenCalled();
    expect(api.fetchQuote).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    expect(summary.getAttribute("aria-busy")).toBe("true");
    expect(within(summary).getByText("در انتظار بررسی قیمت")).toBeTruthy();
    expect(summary.textContent).not.toContain("تومان");
    expect(within(summary).getByRole("button", { name: "ادامه رزرو" }).hasAttribute("disabled")).toBe(true);
    const limited = within(suite).getByRole("button", { name: "تعداد اتاق درخواستی تکمیل است سوئیت بزرگ" });
    expect(limited.hasAttribute("disabled")).toBe(true);
    expect(within(suite).getByText("۳ واحد برای این بازه")).toBeTruthy();
    expect(within(suite).queryByText("تکمیل ظرفیت")).toBeNull();
    await act(async () => resolveQuote(multiQuote([{ roomTypeId: 10, ratePlanId: null, quantity: 2 }])));
    const quoted = await findQuotedSummary();
    expect(within(quoted).getByText("۸٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(quoted).queryByText("در انتظار بررسی قیمت")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(within(suite).getByRole("button", { name: "انتخاب سوئیت بزرگ" }).hasAttribute("disabled")).toBe(false);
    expect(summary.textContent).toContain("۱ از ۲ اتاق");
    expect(summary.textContent).not.toContain("۸٬۰۰۰٬۰۰۰");
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("fails closed on quote error and restores checkout only after retry", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    api.fetchQuote.mockRejectedValueOnce(new Error("ظرفیت ترکیب انتخابی کافی نیست"));
    render(<PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    expect(await screen.findByText("ظرفیت ترکیب انتخابی کافی نیست")).toBeTruthy();
    const draftSummary = screen.getByTestId("booking-choices-summary");
    expect(within(draftSummary).getByText("در انتظار بررسی قیمت")).toBeTruthy();
    expect(within(draftSummary).getByRole("button", { name: "ادامه رزرو" }).hasAttribute("disabled")).toBe(true);
    expect(draftSummary.textContent).not.toContain("تومان");
    fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
    expect(await findQuotedSummary()).toBeTruthy();
    expect(api.fetchQuote).toHaveBeenCalledTimes(2);
  });

  it("combines different room types without a standalone candidate price", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    const secondRoom = { ...property.roomTypes[0], id: 20, name: "سوئیت بزرگ", maxAdults: 4 };
    api.fetchProperty.mockResolvedValue({ ...property, roomTypes: [...property.roomTypes, secondRoom] });
    api.fetchCandidates.mockResolvedValue({ ...multiCandidates, roomTypes: [
      multiCandidates.roomTypes[0],
      { ...multiCandidates.roomTypes[0], roomTypeId: 20, name: "سوئیت بزرگ",
        maxAdults: 4, availableCount: 1, ratePlans: [] },
    ] });
    render(<PublicPropertyPage />);
    const doubleCard = await screen.findByTestId("room-type-card-10");
    const suiteCard = await screen.findByTestId("room-type-card-20");
    fireEvent.click(await within(doubleCard).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(suiteCard).getByRole("button", { name: "انتخاب سوئیت بزرگ" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    expect(api.fetchQuote.mock.calls[0][1].selections).toEqual([
      { roomTypeId: 10, ratePlanId: null, quantity: 1 },
      { roomTypeId: 20, ratePlanId: null, quantity: 1 },
    ]);
    expect(await findQuotedSummary()).toBeTruthy();
    expect(within(suiteCard).queryByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeNull();
  });

  it("explains an incompatible booking-mode combination without requesting a quote", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    const secondRoom = { ...property.roomTypes[0], id: 20, name: "سوئیت درخواستی" };
    api.fetchProperty.mockResolvedValue({ ...property, roomTypes: [...property.roomTypes, secondRoom] });
    api.fetchCandidates.mockResolvedValue({ ...multiCandidates, roomTypes: [
      multiCandidates.roomTypes[0],
      { ...multiCandidates.roomTypes[0], roomTypeId: 20, name: "سوئیت درخواستی",
        bookingMode: "OnRequest", ratePlans: [] },
    ] });
    render(<PublicPropertyPage />);
    const doubleCard = await screen.findByTestId("room-type-card-10");
    const requestCard = await screen.findByTestId("room-type-card-20");
    fireEvent.click(await within(doubleCard).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(requestCard).getByRole("button", { name: "انتخاب سوئیت درخواستی" }));
    expect(screen.getByText("رزرو آنی و رزرو نیازمند تأیید را نمی‌توان در یک انتخاب ترکیب کرد.")).toBeTruthy();
    expect(api.fetchQuote).not.toHaveBeenCalled();
  });

  it("ignores an old quote after the selected offers change", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    let resolveOld: (value: ReturnType<typeof multiQuote>) => void = () => undefined;
    api.fetchQuote.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    render(<PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    fireEvent.click(within(card).getByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین، بدون صبحانه" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledTimes(2));
    resolveOld(multiQuote([{ roomTypeId: 10, ratePlanId: null, quantity: 2 }]));
    const summary = await findQuotedSummary();
    expect(within(summary).getByText(/بدون صبحانه/)).toBeTruthy();
    expect(within(summary).getAllByText(/تخصیص هر واحد/)).toHaveLength(2);
  });

  it("passes discounted children once as stay-level ages without computing their price", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "1");
    searchParams.set("childAges", "7");
    api.fetchCandidates.mockResolvedValue({ ...multiCandidates, childAges: [7] });
    render(<PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(await within(card).findByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" }));
    fireEvent.click(within(card).getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین، نرخ استاندارد" }));
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    expect(api.fetchQuote.mock.calls[0][1].childAges).toEqual([7]);
    const summary = await findQuotedSummary();
    expect(within(summary).getByText(/۴ بزرگسال · ۱ کودک/)).toBeTruthy();
    expect(within(summary).getAllByText(/تخصیص هر واحد/)).toHaveLength(2);
  });

  it("keeps the cart idempotency key when refreshing the same quoted selection", async () => {
    searchParams.set("adults", "4");
    searchParams.set("rooms", "2");
    searchParams.set("children", "0");
    const items = expandBookingCartSelection({
      propertyId: 1, propertyName: property.name, propertySlug: property.slug,
      bookingMode: "Instant", roomTypeId: 10, roomTypeName: "اتاق شاه‌نشین",
      ratePlanId: null, checkIn: "2030-08-10", checkOut: "2030-08-12",
      adults: 4, children: 0, childAges: [], stayRooms: 2,
      allocatedAdults: 2, allocatedChildAges: [], notes: null,
      displayAmount: 4_000_000, currency: "IRR", quantity: 2,
    });
    sessionStorage.setItem(bookingCartStorageKey, JSON.stringify({
      propertyId: 1, propertyName: property.name, propertySlug: property.slug,
      bookingMode: "Instant", idempotencyKey: "existing-multi-key",
      checkoutRequested: false, items,
    }));
    render(<PublicPropertyPage />);
    await waitFor(() => expect(api.fetchQuote).toHaveBeenCalledOnce());
    await findQuotedSummary();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).idempotencyKey)
      .toBe("existing-multi-key");
  });

  it("offers a lazy informational calendar without changing the booking search or selected offer", async () => {
    searchParams.set("children", "0");
    api.fetchOptions.mockResolvedValue(availableWithRatePlans);
    render(<PublicPropertyPage />);
    const card = await screen.findByTestId("room-type-card-10");
    expect(api.fetchCalendar).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: "مشاهده تقویم" }));
    await waitFor(() => expect(api.fetchCalendar).toHaveBeenCalledTimes(1));
    expect(api.fetchCalendar.mock.calls[0].slice(0, 2)).toEqual([
      "kashan-house",
      10,
    ]);
    expect(
      await screen.findByRole("dialog", {
        name: "تقویم قیمت و موجودی — اتاق شاه‌نشین",
      }),
    ).toBeTruthy();
    expect(within(card).getByText("بدون صبحانه")).toBeTruthy();
    expect(screen.getByTestId("booking-date-value").textContent).toBe(
      "2030-08-10|2030-08-12",
    );
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
  });

  it("checks a complete search-result context once and renders authoritative availability and rate plans", async () => {
    searchParams.set("children", "0");
    api.fetchOptions.mockResolvedValue(availableWithRatePlans);

    const view = render(<PublicPropertyPage />);

    const card = await screen.findByTestId("room-type-card-10");
    await within(card).findByText("نرخ استاندارد");
    expect(api.fetchOptions).toHaveBeenCalledExactlyOnceWith("kashan-house", {
      checkIn: "2030-08-10",
      checkOut: "2030-08-12",
      adults: 2,
      children: 0,
      childAges: [],
    });
    expect(await within(card).findByText("نرخ استاندارد")).toBeTruthy();
    expect(within(card).getByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(card).getByText("بدون صبحانه")).toBeTruthy();
    expect(within(card).getByText("۲٬۷۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(card).getByText("فول‌برد")).toBeTruthy();

    view.rerender(<PublicPropertyPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "تغییر مهمانان آزمایشی" }),
    );
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }),
    );
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "تغییر تعداد اتاق آزمایشی" }),
    );
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
  });

  it("auto-checks a complete deep link on each new Property page mount", async () => {
    searchParams.set("children", "0");
    const first = render(<PublicPropertyPage />);
    await screen.findByText("نرخ استاندارد");
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
    first.unmount();

    render(<PublicPropertyPage />);
    await screen.findByText("نرخ استاندارد");
    expect(api.fetchOptions).toHaveBeenCalledTimes(2);
  });

  it("loads search-result availability once under StrictMode effect replay", async () => {
    searchParams.set("children", "0");
    render(<StrictMode><PublicPropertyPage /></StrictMode>);
    expect(await screen.findByText("نرخ استاندارد")).toBeTruthy();
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
  });

  it("discards an automatic search response after the guest changes the stay", async () => {
    searchParams.set("children", "0");
    let resolveInitial!: (value: typeof availableOptions) => void;
    api.fetchOptions.mockImplementationOnce(() => new Promise(resolve => { resolveInitial = resolve; }));
    render(<StrictMode><PublicPropertyPage /></StrictMode>);
    await waitFor(() => expect(api.fetchOptions).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }));
    api.fetchOptions.mockResolvedValueOnce({ ...availableOptions,
      checkInDate: "2030-08-20", checkOutDate: "2030-08-22",
      roomTypes: [{ ...availableOptions.roomTypes[0], finalAmount: 5_000_000 }],
    });
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(await screen.findByText("۵٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    await act(async () => { resolveInitial(availableOptions); });
    expect(screen.queryByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeNull();
    expect(screen.getByText("۵٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(api.fetchOptions).toHaveBeenCalledTimes(2);
  });

  it("does not auto-check direct, incomplete, or invalid URL contexts", async () => {
    const cases = [
      "",
      "?checkIn=2030-08-10&checkOut=2030-08-12&adults=2&rooms=1",
      "?checkIn=2030-08-10&adults=2&rooms=1&children=0",
      "?checkIn=2030-08-12&checkOut=2030-08-10&adults=2&rooms=1&children=0",
      "?checkIn=2030-02-30&checkOut=2030-03-03&adults=2&rooms=1&children=0",
      "?checkIn=2030-08-10&checkOut=2030-08-12&adults=0&rooms=1&children=0",
      "?checkIn=2030-08-10&checkOut=2030-08-12&adults=2&rooms=1&children=1",
    ];
    for (const query of cases) {
      searchParams = new URLSearchParams(query);
      const view = render(<PublicPropertyPage />);
      await screen.findByRole("button", { name: "بررسی موجودی" });
      expect(api.fetchOptions).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("keeps the manual retry path after an automatic availability failure", async () => {
    searchParams.set("children", "0");
    api.fetchOptions.mockRejectedValueOnce(new Error("خطای بررسی موجودی"));

    render(<PublicPropertyPage />);

    expect(await screen.findByText("خطای بررسی موجودی")).toBeTruthy();
    expect(api.fetchOptions).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(await screen.findByText("نرخ استاندارد")).toBeTruthy();
    expect(api.fetchOptions).toHaveBeenCalledTimes(2);
  });

  it("blocks stale offers and checkout after a failed same-context recheck, then restores them on retry", async () => {
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    fireEvent.click(await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }));
    expect(screen.getByTestId("booking-choices-summary")).toBeTruthy();

    api.fetchOptions.mockRejectedValueOnce(new Error("بررسی موجودی ناموفق بود"));
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(screen.queryByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین" })).toBeNull();
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();
    expect(await screen.findByText("بررسی موجودی ناموفق بود")).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
    expect(await screen.findByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین" })).toBeTruthy();
    expect(screen.getByTestId("booking-choices-summary")).toBeTruthy();
    expect(screen.getByTestId("booking-mobile-action-bar")).toBeTruthy();
    expect(navigation.push).not.toHaveBeenCalledWith("/booking/checkout?step=information");
  });

  it("hides prior offers and checkout during a changed-context recheck while preserving the cart", async () => {
    let resolveChanged!: (value: typeof availableOptions) => void;
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    fireEvent.click(await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }));
    fireEvent.click(screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }));
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();

    api.fetchOptions.mockImplementationOnce(() => new Promise((resolve) => { resolveChanged = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(screen.queryByRole("button", { name: "انتخاب اتاق شاه‌نشین" })).toBeNull();
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    resolveChanged({ ...availableOptions, checkInDate: "2030-08-20", checkOutDate: "2030-08-22" });
    expect(await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" })).toBeTruthy();
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(1);
  });

  it("ignores an older availability response after a newer context succeeds", async () => {
    let resolveOld!: (value: typeof availableOptions) => void;
    let resolveNew!: (value: typeof availableOptions) => void;
    api.fetchOptions
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNew = resolve; }));
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    fireEvent.click(screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }));
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    resolveNew({
      ...availableOptions, checkInDate: "2030-08-20", checkOutDate: "2030-08-22",
      roomTypes: [{ ...availableOptions.roomTypes[0], finalAmount: 5_000_000 }],
    });
    expect(await screen.findByText("۵٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    resolveOld(availableOptions);
    await waitFor(() => {
      expect(screen.getByText("۵٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
      expect(screen.queryByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeNull();
    });
    expect(screen.getByTestId("booking-date-value").textContent).toBe("2030-08-20|2030-08-22");
  });

  it("does not present a preserved cart total as current when a fresh quote changes", async () => {
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    fireEvent.click(await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }));
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], finalAmount: 5_000_000 }],
    });
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(await screen.findByText("۵٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();
    expect(screen.getByText(/قیمت و موجودی آن‌ها برای این جست‌وجو تأیید نشده است/)).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(1);
  });

  it("uses the configured label for booked amounts without Property-wide meal text", async () => {
    api.currencyLabel = "ریال آزمایشی";

    render(<PublicPropertyPage />);

    await screen.findByRole("heading", { name: "خانه کاشان", level: 1 });
    expect(screen.queryByText(/صبحانه با هزینه/)).toBeNull();
    expect(screen.getByText("۲٬۰۰۰٬۰۰۰ ریال آزمایشی / شب")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(await screen.findByText("۴٬۰۰۰٬۰۰۰ ریال آزمایشی")).toBeTruthy();
    expect(screen.queryByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeNull();
  });

  it("renders the saved public location without exposing raw coordinates", async () => {
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      latitude: 33.986407,
      longitude: 51.447647,
    });

    render(<PublicPropertyPage />);

    const map = await screen.findByTestId("public-property-location-map");
    expect(map.getAttribute("data-latitude")).toBe("33.986407");
    expect(map.getAttribute("data-longitude")).toBe("51.447647");
    expect(map.getAttribute("data-property-name")).toBe(property.name);
    const mapLink = screen.getByRole("link", { name: "باز کردن در نقشه" });
    const mapUrl = new URL(mapLink.getAttribute("href")!);
    expect(mapUrl.origin).toBe("https://www.google.com");
    expect(mapUrl.pathname).toBe("/maps/search/");
    expect(mapUrl.searchParams.get("api")).toBe("1");
    expect(mapUrl.searchParams.get("query")).toBe("33.986407,51.447647");
    expect(mapLink.getAttribute("target")).toBe("_blank");
    expect(mapLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(
      screen.getByText(`${property.address}، ${property.city}`),
    ).toBeTruthy();
    expect(screen.queryByText("33.986407")).toBeNull();
    expect(screen.queryByText("51.447647")).toBeNull();
  });

  it("renders PropertySettings as a separate text-only section", async () => {
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      settings: [
        { id: 3, name: "بافت تاریخی", slug: "historic-district" },
        { id: 8, name: "حاشیه شهر", slug: "city-outskirts" },
      ],
      commonAreas: [
        { id: 1, name: "حیاط مرکزی", description: null, sortOrder: 1 },
      ],
      views: ["CourtyardView"],
      amenities: [{ id: 1, name: "اینترنت", category: "خدمات پایه" }],
      nearbyPlaces: [
        {
          id: 1,
          title: "بازار",
          category: "Market",
          distanceInMeters: 400,
          walkingMinutes: 5,
          drivingMinutes: 2,
          description: null,
        },
      ],
    });

    render(<PublicPropertyPage />);

    const title = await screen.findByRole("heading", {
      name: "بافت و موقعیت محیطی",
    });
    const section = title.closest("section");
    expect(section).not.toBeNull();
    expect(within(section!).getByText("بافت تاریخی")).toBeTruthy();
    expect(within(section!).getByText("حاشیه شهر")).toBeTruthy();
    expect(within(section!).queryByRole("img")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "فضاهای مشترک" }).closest("section"),
    ).not.toBe(section);
    expect(
      screen.getByRole("heading", { name: "چشم‌اندازها" }).closest("section"),
    ).not.toBe(section);
    expect(
      screen.getByRole("heading", { name: "امکانات" }).closest("section"),
    ).not.toBe(section);
    expect(
      screen
        .getByRole("heading", { name: "مکان‌های نزدیک" })
        .closest("section"),
    ).not.toBe(section);
  });

  it("hides the PropertySetting section when the public contract is empty", async () => {
    render(<PublicPropertyPage />);

    await screen.findByRole("heading", { name: property.name });
    expect(
      screen.queryByRole("heading", { name: "بافت و موقعیت محیطی" }),
    ).toBeNull();
  });

  it("omits the public map when coordinates are absent while keeping address and city", async () => {
    render(<PublicPropertyPage />);

    await screen.findByRole("heading", { name: property.name });
    expect(screen.queryByTestId("public-property-location-map")).toBeNull();
    expect(
      screen.getByText(`${property.address}، ${property.city}`),
    ).toBeTruthy();
    expect(screen.queryByText("نقشه به‌زودی اضافه می‌شود")).toBeNull();
    expect(screen.queryByRole("link", { name: "باز کردن در نقشه" })).toBeNull();
  });

  it.each([
    { latitude: 0, longitude: 51.447647, expected: "0,51.447647" },
    { latitude: 33.986407, longitude: 0, expected: "33.986407,0" },
    { latitude: 0, longitude: 0, expected: "0,0" },
  ])("offers map link for valid coordinates $expected", async ({ latitude, longitude, expected }) => {
    api.fetchProperty.mockResolvedValueOnce({ ...property, latitude, longitude });

    render(<PublicPropertyPage />);

    const mapLink = await screen.findByRole("link", { name: "باز کردن در نقشه" });
    expect(new URL(mapLink.getAttribute("href")!).searchParams.get("query")).toBe(expected);
    expect(screen.getByText(`${property.address}، ${property.city}`)).toBeTruthy();
  });

  it("renders the real booking panel and removes the obsolete placeholder", async () => {
    render(<PublicPropertyPage />);

    const roomList = await screen.findByRole("list", { name: "نوع‌های اتاق" });
    expect(screen.queryByText("رزرو در نسخه بعدی فعال می‌شود")).toBeNull();
    const datePicker = screen.getByTestId("booking-date-picker");
    const searchBar = screen.getByTestId("property-search-bar");
    const searchInner = screen.getByTestId("property-search-inner");
    const searchForm = screen.getByRole("form", {
      name: "جستجوی موجودی این اقامتگاه",
    });
    const roomSection = document.getElementById("property-rooms")!;
    expect(datePicker).toBeTruthy();
    expect(searchBar.className).toContain("sticky");
    expect(searchBar.className).toContain("top-[var(--header-height)]");
    expect(searchBar.className).not.toContain("top-16");
    expect(searchBar.className).toContain("z-40");
    expect(searchBar.className).toContain("w-full");
    expect(searchBar.className).toContain("border-b");
    expect(searchBar.className).toContain(
      "bg-[var(--property-search-background)]",
    );
    expect(searchBar.className).not.toContain("bg-background");
    expect(searchBar.className).not.toContain("rounded");
    expect(searchBar.parentElement?.firstElementChild).toBe(searchBar);
    expect(searchInner.className).toContain("mx-auto");
    expect(searchInner.className).toContain("max-w-7xl");
    expect(searchInner.className).toContain("px-5");
    expect(searchInner.className).toContain("sm:px-8");
    expect(searchInner.contains(searchForm)).toBe(true);
    expect(
      screen.getAllByRole("form", {
        name: "جستجوی موجودی این اقامتگاه",
      }),
    ).toHaveLength(1);
    expect(within(searchForm).getByText(property.name)).toBeTruthy();
    expect(screen.getByTestId("booking-guest-selector")).toBeTruthy();
    expect(screen.getByRole("button", { name: "بررسی موجودی" })).toBeTruthy();
    expect(
      datePicker.compareDocumentPosition(roomList) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(roomSection.className).toContain("scroll-mt-80");
    expect(roomSection.className).toContain("sm:scroll-mt-64");
    expect(roomSection.className).toContain("xl:scroll-mt-44");
    expect(within(roomSection).queryByTestId("booking-date-picker")).toBeNull();
    expect(
      within(roomSection).queryByTestId("booking-guest-selector"),
    ).toBeNull();
    expect(
      within(roomSection).queryByRole("button", { name: "بررسی موجودی" }),
    ).toBeNull();
    expect(within(roomList).getAllByRole("listitem")).toHaveLength(1);
    expect(
      screen.queryByRole("heading", { name: "انتخاب‌های شما" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "ادامه رزرو" })).toBeNull();
  });

  it("keeps the desktop cart summary below the measured header and search stack", async () => {
    let searchHeight = 193;
    let resizeCallback: ResizeObserverCallback = () => {
      throw new Error("ResizeObserver callback was not registered");
    };
    const disconnect = vi.fn();
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const height = this.dataset.testid === "property-search-bar" ? searchHeight : 0;
        return {
          height,
          width: 1024,
          x: 0,
          y: 0,
          top: 0,
          right: 1024,
          bottom: height,
          left: 0,
          toJSON: () => ({}),
        } as DOMRect;
      });
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallback = callback;
      }
      observe() {}
      disconnect() {
        disconnect();
      }
    });
    let rendered: ReturnType<typeof render> | null = null;

    try {
      rendered = render(<PublicPropertyPage />);
      const searchBar = await screen.findByTestId("property-search-bar");
      await waitFor(() => expect(
        document.documentElement.style.getPropertyValue("--property-booking-search-height"),
      ).toBe("193px"));
      expect(searchBar.className).toContain("top-[var(--header-height)]");

      fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
      const summary = await screen.findByTestId("booking-choices-summary");
      expect(summary.className).toContain("lg:sticky");
      expect(summary.className).toContain(
        "lg:top-[calc(var(--header-height)+var(--property-booking-search-height,0px)+1rem)]",
      );
      expect(summary.className).not.toContain("top-24");
      expect(summary.className).not.toContain("max-h-");

      searchHeight = 73;
      resizeCallback([], {} as ResizeObserver);
      expect(
        document.documentElement.style.getPropertyValue("--property-booking-search-height"),
      ).toBe("73px");

      rendered.unmount();
      rendered = null;
      expect(disconnect).toHaveBeenCalled();
      expect(
        document.documentElement.style.getPropertyValue("--property-booking-search-height"),
      ).toBe("");
    } finally {
      rendered?.unmount();
      document.documentElement.style.removeProperty("--property-booking-search-height");
      vi.unstubAllGlobals();
      rectSpy.mockRestore();
    }
  });

  it("defines a property search surface for every color theme and appearance", () => {
    const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
    const panelSource = readFileSync(
      resolve(process.cwd(), "components/booking/PropertyBookingPanel.tsx"),
      "utf8",
    );
    const expectedTokens = [
      [':root[data-theme="ocean"]', "#20274d"],
      [':root[data-theme="forest"]', "#183d2a"],
      [':root[data-theme="royal"]', "#37254f"],
      [':root[data-theme="sunset"]', "#4a2d24"],
      [':root.dark[data-theme="ocean"]', "#53608a"],
      [':root.dark[data-theme="forest"]', "#426d53"],
      [':root.dark[data-theme="royal"]', "#6e5883"],
      [':root.dark[data-theme="sunset"]', "#7b5848"],
    ] as const;

    for (const [selector, value] of expectedTokens) {
      const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(css).toMatch(
        new RegExp(
          `${escapedSelector}\\s*\\{[^}]*--property-search-background:\\s*${value};`,
          "i",
        ),
      );
    }

    expect(panelSource).not.toMatch(/theme\s*===|data-theme|kooch_theme/);
    expect(panelSource).not.toMatch(/#20274d|rgb\(32\s*,?\s*39\s*,?\s*77\)/i);
  });

  it("contains the wide nearby-places table inside its own mobile scroller", async () => {
    api.fetchProperty.mockResolvedValue({
      ...property,
      nearbyPlaces: [
        {
          id: 1,
          title: "بازار تاریخی",
          category: "Landmark",
          distanceInMeters: 500,
          walkingMinutes: 7,
          drivingMinutes: 2,
          description: null,
        },
      ],
    });

    render(<PublicPropertyPage />);

    const heading = await screen.findByRole("heading", {
      name: "مکان‌های نزدیک",
    });
    const section = heading.closest("section")!;
    const table = within(section).getByRole("table");
    expect(section.className).toContain("min-w-0");
    expect(table.parentElement?.className).toContain("overflow-x-auto");
  });

  it("uses the compact committed range without triggering availability automatically", async () => {
    render(<PublicPropertyPage />);

    const datePicker = await screen.findByTestId("booking-date-picker");
    const controls = screen.getByTestId("room-availability-controls");
    expect(datePicker.dataset.calendarType).toBe("jalali");
    expect(datePicker.dataset.daySpacing).toBe("compact");
    expect(datePicker.dataset.fieldSize).toBe("compact");
    expect(datePicker.dataset.disablePastDates).toBe("true");
    expect(controls.className).toContain("grid");
    expect(controls.className).toContain("grid-cols-2");
    expect(controls.className).toContain(
      "xl:grid-cols-[minmax(180px,0.8fr)_minmax(320px,1.5fr)_minmax(240px,1fr)_auto]",
    );
    expect(screen.getByTestId("property-search-context").className).toContain(
      "h-12",
    );
    expect(
      screen.getByTestId("booking-guest-selector").dataset.controlClass,
    ).toContain("h-12");
    expect(
      screen.getByRole("button", { name: "بررسی موجودی" }).className,
    ).toContain("h-12");
    expect(screen.queryByText("انتخاب ورود")).toBeNull();
    expect(screen.queryByText("انتخاب خروج")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب فقط ورود آزمایشی" }),
    );
    expect(screen.getByTestId("booking-date-value").textContent).toBe(
      "2030-08-10|2030-08-12",
    );
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(navigation.scrollIntoView).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }),
    );
    expect(screen.getByTestId("booking-date-value").textContent).toBe(
      "2030-08-20|2030-08-22",
    );
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(navigation.scrollIntoView).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    await waitFor(() =>
      expect(api.fetchOptions).toHaveBeenCalledWith(
        "kashan-house",
        expect.objectContaining({
          checkIn: "2030-08-20",
          checkOut: "2030-08-22",
        }),
      ),
    );
    expect(navigation.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("does not scroll when committed search inputs are invalid", async () => {
    searchParams.delete("checkIn");
    searchParams.delete("checkOut");
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );

    expect(
      await screen.findByText("تاریخ ورود و خروج را انتخاب کنید."),
    ).toBeTruthy();
    expect(api.fetchOptions).not.toHaveBeenCalled();
    expect(navigation.scrollIntoView).not.toHaveBeenCalled();
  });

  it("uses an accessible multi-unit stepper and keeps the mobile action bar", async () => {
    let resolveOptions: (value: typeof availableOptions) => void = () =>
      undefined;
    api.fetchOptions.mockReturnValue(
      new Promise((resolve) => {
        resolveOptions = resolve;
      }),
    );
    render(<PublicPropertyPage />);
    const availabilityButton = await screen.findByRole("button", {
      name: "بررسی موجودی",
    });

    fireEvent.click(availabilityButton);
    expect(availabilityButton.hasAttribute("disabled")).toBe(true);
    resolveOptions(availableOptions);

    expect(
      await screen.findByRole("list", { name: "نوع‌های اتاق" }),
    ).toBeTruthy();
    expect(screen.queryByText(changedStayHint)).toBeNull();
    expect(
      screen.getByTestId("booking-choices-summary").parentElement?.className,
    ).toContain("lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]");
    expect(screen.getByTestId("booking-choices-summary").className).toContain(
      "lg:sticky",
    );
    expect(screen.queryByRole("combobox", { name: "تعداد واحد" })).toBeNull();
    expect(screen.getByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    expect(screen.getByText("۱", { selector: "output" })).toBeTruthy();
    const increase = screen.getByRole("button", {
      name: "افزایش تعداد اتاق شاه‌نشین",
    });
    fireEvent.click(increase);
    fireEvent.click(increase);

    expect(
      await screen.findByRole("heading", { name: "انتخاب‌های شما" }),
    ).toBeTruthy();
    expect(screen.getByTestId("booking-mobile-action-bar")).toBeTruthy();
    expect(screen.getAllByText(/۳ اتاق/).length).toBeGreaterThan(0);
    expect(increase.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("۳", { selector: "output" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "ادامه رزرو" })[0]);
    expect(navigation.push).toHaveBeenCalledWith(
      "/booking/checkout?step=information",
    );
  });

  it("shows a disabled sold-out state when no unit is selectable", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 0 }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );

    const soldOut = await screen.findByRole("button", {
      name: "تکمیل ظرفیت اتاق شاه‌نشین",
    });
    expect(soldOut.hasAttribute("disabled")).toBe(true);
    expect(soldOut.textContent).toBe("تکمیل ظرفیت");
  });

  it("selects and unselects a single available unit without a quantity control", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 1 }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    expect(
      await within(screen.getByTestId("room-type-card-10")).findByText(
        "نرخ استاندارد",
      ),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );

    expect(screen.queryByRole("button", { name: /افزایش تعداد/ })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "تعداد واحد" })).toBeNull();
    const removeSelection = screen.getByRole("button", {
      name: "حذف انتخاب اتاق شاه‌نشین",
    });
    expect(removeSelection.textContent).toContain("انتخاب شد");
    fireEvent.click(removeSelection);
    expect(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    expect(screen.getByText("هنوز اتاقی انتخاب نکرده‌اید.")).toBeTruthy();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();
  });

  it("renders standard and authoritative RatePlan offers in one RoomType card", async () => {
    api.fetchOptions.mockResolvedValueOnce(availableWithRatePlans);
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    expect(screen.getAllByTestId("room-type-card-10")).toHaveLength(1);
    expect(within(card).getByText("نرخ استاندارد")).toBeTruthy();
    expect(within(card).getByText("بدون صبحانه")).toBeTruthy();
    expect(within(card).getByText("Room Only")).toBeTruthy();
    expect(within(card).getByText("فول‌برد")).toBeTruthy();
    expect(within(card).getByText("سه وعده غذا")).toBeTruthy();
    expect(within(card).getByText("۲٬۷۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(card).getByText("۴٬۶۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(card).getByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(
      within(card).getAllByText("مبلغ کل اقامت برای یک واحد · ۲ شب"),
    ).toHaveLength(3);
    expect(within(card).getByText("ظرفیت این نوع اتاق بین همه نرخ‌ها مشترک است.")).toBeTruthy();
    expect(within(card).getByText("ظرفیت باقی‌مانده: ۳ واحد")).toBeTruthy();
    expect(within(card).queryByText("۱٬۳۵۰٬۰۰۰ تومان")).toBeNull();
    expect(within(card).queryByText("۲٬۳۰۰٬۰۰۰ تومان")).toBeNull();
    expect(
      within(card).queryByText(/modifier|RatePlanId|mealPlanSlug/i),
    ).toBeNull();
  });

  it("keeps long RoomType and offer details present in the responsive card structure", async () => {
    const longRoomName = "اتاق شاه‌نشین بزرگ با نمای حیاط مرکزی اقامتگاه";
    const longPlanName = "نرخ اقامت ویژه بدون صبحانه برای بازه‌های چندشبه";
    const longMealName = "اقامت بدون وعده غذایی با خدمات پایه اتاق";
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      roomTypes: [{
        ...property.roomTypes[0],
        name: longRoomName,
        description: "اتاقی بزرگ رو به حیاط مرکزی با فضای نشیمن و امکانات کامل اقامت",
      }],
    });
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{
        ...availableWithRatePlans.roomTypes[0],
        ratePlans: [{
          ...availableWithRatePlans.roomTypes[0].ratePlans[0],
          name: longPlanName,
          mealPlanName: longMealName,
          minimumNights: 3,
          finalAmount: 1_234_567_890,
        }],
      }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    const card = await screen.findByTestId("room-type-card-10");
    const cardGrid = card.firstElementChild as HTMLElement;
    const details = cardGrid.children[1] as HTMLElement;
    const bookingArea = cardGrid.children[2] as HTMLElement;

    expect(cardGrid.className).toContain("md:grid-cols-[220px_minmax(0,1fr)]");
    expect(cardGrid.className).toContain("xl:grid-cols-[220px_minmax(0,1fr)_190px]");
    expect(bookingArea.className).toContain("md:col-span-2");
    expect(bookingArea.className).toContain("xl:col-span-1");
    expect(bookingArea.className).toContain("xl:border-t-0");
    expect(details.className).toContain("min-w-0");
    expect(within(card).getByText(longRoomName).className).toContain("break-words");
    expect(within(card).getByText(longPlanName).className).toContain("break-words");
    expect(within(card).getByText(longMealName)).toBeTruthy();
    expect(within(card).getByText("حداقل اقامت: ۳ شب")).toBeTruthy();
    expect(within(card).getByText("۱٬۲۳۴٬۵۶۷٬۸۹۰ تومان")).toBeTruthy();
    expect(within(card).getAllByText("مبلغ کل اقامت برای یک واحد · ۲ شب")).toHaveLength(2);
    expect(within(card).getByText("ظرفیت این نوع اتاق بین همه نرخ‌ها مشترک است.")).toBeTruthy();
    expect(within(card).getByRole("button", {
      name: `انتخاب ${longRoomName}، ${longPlanName}`,
    })).toBeTruthy();
  });

  it("shows a Persian minimum-stay note only on an explicit RatePlan without changing its offer behavior", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [
        {
          ...availableWithRatePlans.roomTypes[0],
          ratePlans: [
            {
              ...availableWithRatePlans.roomTypes[0].ratePlans[0],
              minimumNights: 3,
            },
          ],
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    const planLabel = await within(card).findByText("بدون صبحانه");
    const planRow = planLabel.parentElement?.parentElement;

    expect(within(planRow as HTMLElement).getByText("حداقل اقامت: ۳ شب")).toBeTruthy();
    expect(within(planRow as HTMLElement).getByText("Room Only")).toBeTruthy();
    expect(
      within(planRow as HTMLElement).getByText("۲٬۷۰۰٬۰۰۰ تومان"),
    ).toBeTruthy();
    expect(
      within(planRow as HTMLElement).getByText(
        "مبلغ کل اقامت برای یک واحد · ۲ شب",
      ),
    ).toBeTruthy();

    const standardLabel = within(card).getByText("نرخ استاندارد");
    const standardRow = standardLabel.parentElement?.parentElement;
    expect(
      within(standardRow as HTMLElement).queryByText(/حداقل اقامت/),
    ).toBeNull();

    const selectPlan = within(card).getByRole("button", {
      name: "انتخاب اتاق شاه‌نشین، بدون صبحانه",
    });
    expect(selectPlan).toBeTruthy();
    fireEvent.click(selectPlan);
    expect(
      within(screen.getByTestId("booking-choices-summary")).getByText(
        /بدون صبحانه/,
      ),
    ).toBeTruthy();
  });

  it.each([
    { minimumNights: 2, expected: "حداقل اقامت: ۲ شب" },
    { minimumNights: 1, expected: null },
    { minimumNights: 0, expected: null },
    { minimumNights: null, expected: null },
    { minimumNights: undefined, expected: null },
  ])("renders minimum-stay metadata only when it is greater than one night (%s)", async ({
    minimumNights,
    expected,
  }) => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [
        {
          ...availableWithRatePlans.roomTypes[0],
          ratePlans: [
            {
              ...availableWithRatePlans.roomTypes[0].ratePlans[0],
              minimumNights: minimumNights as number | null,
              mealPlanName: null,
            },
          ],
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");

    if (expected) {
      expect(within(card).getByText(expected)).toBeTruthy();
    } else {
      expect(within(card).queryByText(/حداقل اقامت/)).toBeNull();
    }
    expect(within(card).queryByText(/نرخ استاندارد.*حداقل اقامت/)).toBeNull();
  });

  it("shows the standard offer's backend DefaultMealPlan beside independent explicit RatePlan meals", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [
        {
          ...availableWithRatePlans.roomTypes[0],
          defaultMealPlanName: "صبحانه شامل قیمت",
          defaultMealPlanSlug: "breakfast-included",
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    expect(within(card).getByText("نرخ استاندارد")).toBeTruthy();
    expect(within(card).getByText("صبحانه شامل قیمت")).toBeTruthy();
    expect(within(card).getByText("Room Only")).toBeTruthy();
    expect(within(card).getByText("سه وعده غذا")).toBeTruthy();
    expect(within(card).queryByText("breakfast-included")).toBeNull();

    fireEvent.click(
      within(card).getByRole("button", {
        name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد",
      }),
    );
    const summary = screen.getByTestId("booking-choices-summary");
    expect(
      within(summary).getByText("نرخ استاندارد · صبحانه شامل قیمت"),
    ).toBeTruthy();
    await waitFor(() => {
      const saved = JSON.parse(
        sessionStorage.getItem(bookingCartStorageKey) ?? "{}",
      );
      expect(saved.items[0].ratePlanId).toBeNull();
      expect(saved.items[0].mealPlanName).toBe("صبحانه شامل قیمت");
    });
  });

  it("does not inherit the standard meal for an explicit RatePlan without a MealPlan", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{
        ...availableWithRatePlans.roomTypes[0],
        defaultMealPlanName: "صبحانه شامل قیمت",
        ratePlans: [
          { ...availableWithRatePlans.roomTypes[0].ratePlans[0], mealPlanName: null },
        ],
      }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(within(card).getByRole("button", {
      name: "انتخاب اتاق شاه‌نشین، بدون صبحانه",
    }));

    const summary = screen.getByTestId("booking-choices-summary");
    expect(within(summary).getByText("بدون صبحانه")).toBeTruthy();
    expect(within(summary).queryByText(/صبحانه شامل قیمت/)).toBeNull();
    await waitFor(() => {
      const saved = JSON.parse(sessionStorage.getItem(bookingCartStorageKey) ?? "{}");
      expect(saved.items[0].ratePlanId).toBe(12);
      expect(saved.items[0].mealPlanName).toBeNull();
    });
  });

  it("shows DefaultMealPlan for the standard offer without alternative RatePlans", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [
        {
          ...availableOptions.roomTypes[0],
          defaultMealPlanName: "صبحانه شامل قیمت",
          defaultMealPlanSlug: "breakfast-included",
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    expect(within(card).getByText("نرخ استاندارد")).toBeTruthy();
    expect(within(card).getByText("صبحانه شامل قیمت")).toBeTruthy();
    expect(within(card).queryByText("نرخ‌های جایگزین")).toBeNull();
    expect(within(card).queryByText("ظرفیت این نوع اتاق بین همه نرخ‌ها مشترک است.")).toBeNull();
  });

  it("shows current RoomType capacity before any offer is selected", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{ ...availableWithRatePlans.roomTypes[0], availableCount: 5 }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(await screen.findByRole("button", { name: /بررسی موجودی/ }));
    const card = await screen.findByTestId("room-type-card-10");
    expect(within(card).getByText("ظرفیت باقی‌مانده: ۵ واحد")).toBeTruthy();
  });

  it("labels standard-only dated quotes as the unchanged total stay price for one unit", async () => {
    api.fetchOptions.mockResolvedValueOnce(availableOptions);
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");

    expect(within(card).getByText("۴٬۰۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(
      within(card).getByText("مبلغ کل اقامت برای یک واحد · ۲ شب"),
    ).toBeTruthy();
    expect(within(card).queryByText("۲٬۰۰۰٬۰۰۰ تومان")).toBeNull();
  });

  it("formats a one-night dated quote with Persian digits", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [
        { ...availableWithRatePlans.roomTypes[0], nightsCount: 1 },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");

    expect(
      within(card).getAllByText("مبلغ کل اقامت برای یک واحد · ۱ شب"),
    ).toHaveLength(3);
    expect(within(card).getByText("۲٬۷۰۰٬۰۰۰ تومان")).toBeTruthy();
    expect(within(card).getByText("۴٬۶۰۰٬۰۰۰ تومان")).toBeTruthy();
  });

  it("does not infer a standard meal from legacy Property breakfast when DefaultMealPlan is absent", async () => {
    api.fetchOptions.mockResolvedValueOnce(availableOptions);
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    expect(await within(card).findByText("نرخ استاندارد")).toBeTruthy();
    expect(within(card).queryByText("صبحانه شامل قیمت")).toBeNull();
    expect(within(card).queryByText("بدون صبحانه")).toBeNull();
    expect(
      within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین" }));
    const summary = screen.getByTestId("booking-choices-summary");
    expect(within(summary).getByText("نرخ استاندارد")).toBeTruthy();
    expect(within(summary).queryByText(/صبحانه شامل قیمت/)).toBeNull();
  });

  it("keeps per-offer quantities distinct and caps all offers at shared RoomType inventory", async () => {
    api.fetchOptions.mockResolvedValueOnce(availableWithRatePlans);
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(
      within(card).getByRole("button", {
        name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد",
      }),
    );
    fireEvent.click(
      within(card).getByRole("button", {
        name: "انتخاب اتاق شاه‌نشین، بدون صبحانه",
      }),
    );
    fireEvent.click(
      within(card).getByRole("button", {
        name: "انتخاب اتاق شاه‌نشین، فول‌برد",
      }),
    );

    for (const offer of ["نرخ استاندارد", "بدون صبحانه", "فول‌برد"]) {
      const name = `اتاق شاه‌نشین، ${offer}`;
      expect(within(card).getByRole("group", { name: `تعداد انتخاب‌شده ${name}` }).querySelector("output")?.textContent).toBe("۱");
      expect((within(card).getByRole("button", { name: `افزایش تعداد ${name}` }) as HTMLButtonElement).disabled).toBe(true);
      expect((within(card).getByRole("button", { name: `کاهش تعداد ${name}` }) as HTMLButtonElement).disabled).toBe(false);
      expect(within(card).queryByRole("button", { name: `حذف انتخاب ${name}` })).toBeNull();
    }
    await waitFor(() => {
      const saved = JSON.parse(
        sessionStorage.getItem(bookingCartStorageKey) ?? "{}",
      );
      expect(
        saved.items.map(
          (entry: { ratePlanId: number | null }) => entry.ratePlanId,
        ),
      ).toEqual([null, 12, 13]);
    });

    fireEvent.click(
      within(card).getByRole("button", {
        name: "کاهش تعداد اتاق شاه‌نشین، فول‌برد",
      }),
    );
    expect(
      within(card)
        .getByRole("button", {
          name: "افزایش تعداد اتاق شاه‌نشین، بدون صبحانه",
        })
        .hasAttribute("disabled"),
    ).toBe(false);
    fireEvent.click(
      within(card).getByRole("button", {
        name: "افزایش تعداد اتاق شاه‌نشین، بدون صبحانه",
      }),
    );
    expect(
      within(card).getByRole("group", {
        name: "تعداد انتخاب‌شده اتاق شاه‌نشین، بدون صبحانه",
      }).textContent,
    ).toContain("۲");
    expect(
      within(card)
        .getByRole("button", {
          name: "افزایش تعداد اتاق شاه‌نشین، بدون صبحانه",
        })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(
      within(card)
        .getByRole("button", { name: "تکمیل ظرفیت اتاق شاه‌نشین، فول‌برد" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  it("uses binary selection only for a truly single-inventory RoomType with sibling offers", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{ ...availableWithRatePlans.roomTypes[0], availableCount: 1 }],
    });
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    const card = await screen.findByTestId("room-type-card-10");
    fireEvent.click(within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین، بدون صبحانه" }));
    expect(within(card).getByRole("button", { name: "حذف انتخاب اتاق شاه‌نشین، بدون صبحانه" })).toBeTruthy();
    expect(within(card).queryByRole("group", { name: /تعداد انتخاب‌شده/ })).toBeNull();
    expect((within(card).getByRole("button", { name: "تکمیل ظرفیت اتاق شاه‌نشین، نرخ استاندارد" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(card).getByRole("button", { name: "تکمیل ظرفیت اتاق شاه‌نشین، فول‌برد" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(card).getByRole("button", { name: "حذف انتخاب اتاق شاه‌نشین، بدون صبحانه" }));
    expect(within(card).getByRole("button", { name: "انتخاب اتاق شاه‌نشین، نرخ استاندارد" })).toBeTruthy();
  });

  it.each([
    ["نرخ استاندارد", "بدون صبحانه", null, 12],
    ["بدون صبحانه", "نرخ استاندارد", 12, null],
  ])("keeps multi-inventory steppers at 4 + 1 when %s is selected first", async (firstOffer, secondOffer, firstRatePlanId, secondRatePlanId) => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{ ...availableWithRatePlans.roomTypes[0], availableCount: 5 }],
    });
    render(<PublicPropertyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "بررسی موجودی" }));
    const card = await screen.findByTestId("room-type-card-10");
    const firstName = `اتاق شاه‌نشین، ${firstOffer}`;
    const secondName = `اتاق شاه‌نشین، ${secondOffer}`;
    fireEvent.click(within(card).getByRole("button", { name: `انتخاب ${firstName}` }));
    fireEvent.click(within(card).getByRole("button", { name: `انتخاب ${secondName}` }));
    for (let count = 2; count <= 4; count++) {
      fireEvent.click(within(card).getByRole("button", { name: `افزایش تعداد ${firstName}` }));
    }
    const quantity = (name: string) => within(card).getByRole("group", { name: `تعداد انتخاب‌شده ${name}` }).querySelector("output")?.textContent;
    expect(quantity(firstName)).toBe("۴");
    expect(quantity(secondName)).toBe("۱");
    for (const name of [firstName, secondName]) {
      expect((within(card).getByRole("button", { name: `افزایش تعداد ${name}` }) as HTMLButtonElement).disabled).toBe(true);
      expect((within(card).getByRole("button", { name: `کاهش تعداد ${name}` }) as HTMLButtonElement).disabled).toBe(false);
      expect(within(card).queryByRole("button", { name: `حذف انتخاب ${name}` })).toBeNull();
    }
    await waitFor(() => {
      const saved = JSON.parse(sessionStorage.getItem(bookingCartStorageKey) ?? "{}");
      expect(saved.items).toHaveLength(5);
      expect(saved.items.filter((item: { ratePlanId: number | null }) => item.ratePlanId === firstRatePlanId)).toHaveLength(4);
      expect(saved.items.filter((item: { ratePlanId: number | null }) => item.ratePlanId === secondRatePlanId)).toHaveLength(1);
      expect(within(card).getByText("ظرفیت باقی‌مانده: ۰ واحد")).toBeTruthy();
    });
    fireEvent.click(within(card).getByRole("button", { name: `کاهش تعداد ${firstName}` }));
    expect(quantity(firstName)).toBe("۳");
    expect((within(card).getByRole("button", { name: `افزایش تعداد ${secondName}` }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(card).getByRole("button", { name: `افزایش تعداد ${firstName}` }));
    expect(quantity(firstName)).toBe("۴");
    expect(quantity(secondName)).toBe("۱");
    expect(within(card).queryByRole("button", { name: `حذف انتخاب ${secondName}` })).toBeNull();
  });

  it("shows one unit remaining for a 3 + 1 sibling-offer selection", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableWithRatePlans,
      roomTypes: [{ ...availableWithRatePlans.roomTypes[0], availableCount: 5 }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(await screen.findByRole("button", { name: /بررسی موجودی/ }));
    const card = await screen.findByTestId("room-type-card-10");
    const chooseButtons = () => within(card).getAllByRole("button").filter(
      (button) => button.textContent?.trim() === "انتخاب",
    );
    fireEvent.click(chooseButtons()[0]);

    const offerGroups = () => card.querySelectorAll('[role="group"]');
    const increase = (groupIndex: number) => {
      const groupButtons = offerGroups()[groupIndex]?.querySelectorAll("button");
      if (!groupButtons || groupButtons.length < 2) throw new Error("Offer stepper was not rendered");
      fireEvent.click(groupButtons[1]);
    };
    fireEvent.click(chooseButtons()[0]);
    increase(0);
    increase(0);
    expect(Array.from(offerGroups()).map((group) => group.querySelector("output")?.textContent)).toEqual(["۳", "۱"]);
    expect(within(card).getByText("ظرفیت باقی‌مانده: ۱ واحد")).toBeTruthy();

    increase(1);
    expect(within(card).getByText("ظرفیت باقی‌مانده: ۰ واحد")).toBeTruthy();
    const steppers = offerGroups();
    expect((steppers[0].querySelectorAll("button")[1] as HTMLButtonElement).disabled).toBe(true);
    expect((steppers[1].querySelectorAll("button")[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("increments and decrements a multi-unit selection through zero", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 2 }],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );

    const increase = screen.getByRole("button", {
      name: "افزایش تعداد اتاق شاه‌نشین",
    });
    const decrease = screen.getByRole("button", {
      name: "کاهش تعداد اتاق شاه‌نشین",
    });
    expect(increase.className).toContain("[@media(pointer:coarse)]:min-w-11");
    expect(decrease.className).toContain("[@media(pointer:coarse)]:min-h-11");
    expect(screen.getByText("۱", { selector: "output" })).toBeTruthy();
    fireEvent.click(increase);
    expect(screen.getByText("۲", { selector: "output" })).toBeTruthy();
    expect(increase.hasAttribute("disabled")).toBe(true);

    fireEvent.click(decrease);
    expect(screen.getByText("۱", { selector: "output" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "کاهش تعداد اتاق شاه‌نشین" }),
    );
    expect(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
  });

  it("respects cart-aware remaining capacity for the same RoomType", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 2 }],
    });
    const existingItems = expandBookingCartSelection({
      propertyId: 1,
      propertyName: property.name,
      propertySlug: property.slug,
      bookingMode: "Instant",
      roomTypeId: 10,
      roomTypeName: property.roomTypes[0].name,
      checkIn: "2030-08-10",
      checkOut: "2030-08-12",
      adults: 2,
      children: 0,
      childAges: [],
      notes: null,
      displayAmount: 4_000_000,
      currency: "IRR",
      quantity: 1,
    });
    sessionStorage.setItem(
      bookingCartStorageKey,
      JSON.stringify({
        propertyId: 1,
        propertyName: property.name,
        propertySlug: property.slug,
        bookingMode: "Instant",
        idempotencyKey: "overlap-test",
        checkoutRequested: false,
        items: existingItems,
      }),
    );
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );

    expect(screen.queryByText(changedStayHint)).toBeNull();

    const increase = await screen.findByRole("button", {
      name: "افزایش تعداد اتاق شاه‌نشین",
    });
    expect(screen.getByText("۱", { selector: "output" })).toBeTruthy();
    fireEvent.click(increase);
    expect(screen.getByText("۲", { selector: "output" })).toBeTruthy();
    expect(increase.hasAttribute("disabled")).toBe(true);
  });

  it("keeps the base offer separate from a stored RatePlan while sharing RoomType capacity", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 2 }],
    });
    const existingItems = expandBookingCartSelection({
      propertyId: 1,
      propertyName: property.name,
      propertySlug: property.slug,
      bookingMode: "Instant",
      roomTypeId: 10,
      ratePlanId: 12,
      roomTypeName: property.roomTypes[0].name,
      checkIn: "2030-08-10",
      checkOut: "2030-08-12",
      adults: 2,
      children: 0,
      childAges: [],
      notes: null,
      displayAmount: 3_500_000,
      currency: "IRR",
      quantity: 1,
    });
    sessionStorage.setItem(
      bookingCartStorageKey,
      JSON.stringify({
        propertyId: 1,
        propertyName: property.name,
        propertySlug: property.slug,
        bookingMode: "Instant",
        idempotencyKey: "shared-roomtype-capacity",
        checkoutRequested: false,
        items: existingItems,
      }),
    );
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    const selectBase = await screen.findByRole("button", {
      name: "انتخاب اتاق شاه‌نشین",
    });
    fireEvent.click(selectBase);

    expect(screen.getByRole("group", { name: "تعداد انتخاب‌شده اتاق شاه‌نشین" }).querySelector("output")?.textContent).toBe("۱");
    expect((screen.getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => {
      const saved = JSON.parse(
        sessionStorage.getItem(bookingCartStorageKey) ?? "{}",
      );
      expect(
        saved.items.map(
          (entry: { ratePlanId: number | null }) => entry.ratePlanId,
        ),
      ).toEqual([12, null]);
    });
  });

  it("keeps the current cart or replaces it only after confirming a changed stay", async () => {
    const existingItems = expandBookingCartSelection({
      propertyId: 1,
      propertyName: property.name,
      propertySlug: property.slug,
      bookingMode: "Instant",
      roomTypeId: 10,
      roomTypeName: property.roomTypes[0].name,
      checkIn: "2030-08-08",
      checkOut: "2030-08-10",
      adults: 2,
      children: 0,
      childAges: [],
      notes: null,
      displayAmount: 4_000_000,
      currency: "IRR",
      quantity: 1,
    });
    sessionStorage.setItem(
      bookingCartStorageKey,
      JSON.stringify({
        propertyId: 1,
        propertyName: property.name,
        propertySlug: property.slug,
        bookingMode: "Instant",
        idempotencyKey: "old-stay",
        checkoutRequested: false,
        items: existingItems,
      }),
    );
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    expect(await screen.findByText(changedStayHint)).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );

    let dialog = await screen.findByRole("alertdialog", {
      name: "سبد رزرو شما مربوط به اقامت دیگری است",
    });
    expect(within(dialog).getByText("اقامت فعلی سبد")).toBeTruthy();
    expect(within(dialog).getByText("اقامت جدید")).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "حفظ سبد فعلی" }),
    );

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items[0]
        .checkIn,
    ).toBe("2030-08-08");
    expect(screen.getByText(changedStayHint)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    dialog = await screen.findByRole("alertdialog", {
      name: "سبد رزرو شما مربوط به اقامت دیگری است",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "شروع رزرو جدید" }),
    );

    await waitFor(() => {
      const stored = JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!);
      expect(stored.items).toHaveLength(1);
      expect(stored.items[0].checkIn).toBe("2030-08-10");
      expect(stored.idempotencyKey).not.toBe("old-stay");
      expect(
        within(screen.getByTestId("booking-choices-summary")).getByText(
          formatBookingDateRange("2030-08-10", "2030-08-12"),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(changedStayHint)).toBeNull();
    });
  });

  it("requires replacement confirmation when the guest composition changes", async () => {
    const existingItems = expandBookingCartSelection({
      propertyId: 1,
      propertyName: property.name,
      propertySlug: property.slug,
      bookingMode: "Instant",
      roomTypeId: 10,
      roomTypeName: property.roomTypes[0].name,
      checkIn: "2030-08-10",
      checkOut: "2030-08-12",
      adults: 2,
      children: 0,
      childAges: [],
      notes: null,
      displayAmount: 4_000_000,
      currency: "IRR",
      quantity: 1,
    });
    sessionStorage.setItem(
      bookingCartStorageKey,
      JSON.stringify({
        propertyId: 1,
        propertyName: property.name,
        propertySlug: property.slug,
        bookingMode: "Instant",
        idempotencyKey: "old-guests",
        checkoutRequested: false,
        items: existingItems,
      }),
    );
    api.fetchOptions.mockResolvedValueOnce({ ...availableOptions, adults: 3 });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "تغییر مهمانان آزمایشی" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(await screen.findByText(changedStayHint)).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );

    const dialog = await screen.findByRole("alertdialog", {
      name: "سبد رزرو شما مربوط به اقامت دیگری است",
    });
    const stayDetails = within(dialog).getAllByRole("definition");
    expect(stayDetails[0].textContent).toContain("۲ بزرگسال");
    expect(stayDetails[1].textContent).toContain("۳ بزرگسال");
  });

  it("shows the context hint when the child count differs", async () => {
    storeExistingCart();
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      children: 1,
      childAges: [7],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "افزودن کودک آزمایشی" }),
    );
    expect(screen.queryByText(changedStayHint)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(await screen.findByText(changedStayHint)).toBeTruthy();
  });

  it("shows the context hint when only a child age differs", async () => {
    storeExistingCart({ children: 1, childAges: [5] });
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      children: 1,
      childAges: [7],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "افزودن کودک آزمایشی" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(await screen.findByText(changedStayHint)).toBeTruthy();
  });

  it("does not show a new-context hint when availability fails", async () => {
    storeExistingCart();
    api.fetchOptions.mockRejectedValueOnce(
      new Error("ارتباط با سرویس موجودی برقرار نشد."),
    );
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "تغییر تاریخ آزمایشی" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(
      await screen.findByText("ارتباط با سرویس موجودی برقرار نشد."),
    ).toBeTruthy();
    expect(screen.queryByText(changedStayHint)).toBeNull();
    expect(navigation.scrollIntoView).not.toHaveBeenCalled();
  });

  it("removes the hint after searching the original cart context again", async () => {
    storeExistingCart();
    api.fetchOptions
      .mockResolvedValueOnce({
        ...availableOptions,
        checkInDate: "2030-08-20",
        checkOutDate: "2030-08-22",
      })
      .mockResolvedValueOnce(availableOptions);
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "تغییر تاریخ آزمایشی" }),
    );
    expect(screen.queryByText(changedStayHint)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(await screen.findByText(changedStayHint)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "بازگشت به تاریخ اولیه" }),
    );
    expect(screen.queryByText(changedStayHint)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    await waitFor(() => expect(screen.queryByText(changedStayHint)).toBeNull());
  });

  it("allows two different RoomTypes to be selected in the same stay", async () => {
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      roomTypes: [
        property.roomTypes[0],
        { ...property.roomTypes[0], id: 20, name: "اتاق نیلوفر", images: [] },
      ],
    });
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [
        { ...availableOptions.roomTypes[0], availableCount: 1 },
        {
          ...availableOptions.roomTypes[0],
          roomTypeId: 20,
          name: "اتاق نیلوفر",
          availableCount: 1,
          finalAmount: 3_000_000,
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق نیلوفر" }));

    expect(
      screen.getByRole("button", { name: "حذف انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "حذف انتخاب اتاق نیلوفر" }),
    ).toBeTruthy();
    expect(screen.getAllByText(/۱ اتاق/).length).toBeGreaterThanOrEqual(2);
  });

  it("uses the refreshed maximum after dates change without deleting the old cart", async () => {
    api.fetchOptions
      .mockResolvedValueOnce({
        ...availableOptions,
        roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 2 }],
      })
      .mockResolvedValueOnce({
        ...availableOptions,
        checkInDate: "2030-08-20",
        checkOutDate: "2030-08-22",
        roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 1 }],
      });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" }),
    );
    expect(screen.getByText("۲", { selector: "output" })).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "تغییر تاریخ آزمایشی" }),
    );
    expect(screen.queryByText(changedStayHint)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" }),
    ).toBeNull();
    expect(
      screen.getAllByRole("heading", { name: "اتاق شاه‌نشین" }),
    ).toHaveLength(1);
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(bookingCartStorageKey)!).items).toHaveLength(2);
  });

  it("surfaces an actionable state when refreshed availability drops below cart quantity", async () => {
    api.fetchOptions
      .mockResolvedValueOnce({
        ...availableOptions,
        roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 2 }],
      })
      .mockResolvedValueOnce({
        ...availableOptions,
        roomTypes: [{ ...availableOptions.roomTypes[0], availableCount: 1 }],
      });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(
      await screen.findByText(/موجودی جدید حداکثر ۱ واحد است/),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "افزایش تعداد اتاق شاه‌نشین" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText("۲", { selector: "output" })).toBeTruthy();
    expect(screen.queryByTestId("booking-choices-summary")).toBeNull();
    expect(screen.queryByTestId("booking-mobile-action-bar")).toBeNull();
  });

  it("exposes empty and error booking-options states", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [],
      unavailableRoomTypes: [
        {
          roomTypeId: 10,
          name: property.roomTypes[0].name,
          reason: "InsufficientAvailability",
        },
      ],
    });
    const firstRender = render(<PublicPropertyPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    expect(
      await screen.findByText(/در این بازه ظرفیت قابل رزرو وجود ندارد/),
    ).toBeTruthy();
    firstRender.unmount();

    api.fetchOptions.mockRejectedValueOnce(
      new Error("ارتباط با سرویس موجودی برقرار نشد."),
    );
    render(<PublicPropertyPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );
    await waitFor(() => {
      expect(
        screen.getByText("ارتباط با سرویس موجودی برقرار نشد."),
      ).toBeTruthy();
    });
  });

  it("opens accessible room details with every image", async () => {
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "مشاهده جزئیات" }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "جزئیات اتاق شاه‌نشین",
    });
    expect(within(dialog).getByAltText("نمای اتاق شاه‌نشین")).toBeTruthy();
    expect(within(dialog).getByAltText("حیاط اتاق شاه‌نشین")).toBeTruthy();
    expect(within(dialog).getByText("حمام اختصاصی")).toBeTruthy();
  });

  it("enriches the canonical card after search without rendering a duplicate room list", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [
        {
          ...availableOptions.roomTypes[0],
          roomTypeId: 20,
          name: "گزینه بدون کارت عمومی",
        },
        availableOptions.roomTypes[0],
      ],
    });
    render(<PublicPropertyPage />);

    const canonicalCard = await screen.findByTestId("room-type-card-10");
    expect(
      screen.getAllByRole("heading", { name: "اتاق شاه‌نشین" }),
    ).toHaveLength(1);
    expect(
      within(canonicalCard).queryByRole("button", {
        name: "انتخاب اتاق شاه‌نشین",
      }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));

    expect(
      await within(canonicalCard).findByText(
        "مبلغ کل اقامت برای یک واحد · ۲ شب",
      ),
    ).toBeTruthy();
    expect(within(canonicalCard).getByText("رزرو آنی")).toBeTruthy();
    expect(
      within(canonicalCard).getByRole("button", {
        name: "انتخاب اتاق شاه‌نشین",
      }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { name: "اتاق شاه‌نشین" }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("list", { name: "اتاق‌های قابل انتخاب" }),
    ).toBeNull();
    expect(screen.queryByText("گزینه بدون کارت عمومی")).toBeNull();
  });

  it("does not present a zero public price as a valid starting price", async () => {
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      startingPrice: null,
      roomTypes: [
        {
          ...property.roomTypes[0],
          basePrice: null,
          availabilityPrice: null,
          displayPrice: 0,
        },
      ],
    });

    render(<PublicPropertyPage />);

    expect(
      await screen.findAllByText("قیمت پس از تعیین در تقویم"),
    ).toHaveLength(1);
    expect(screen.queryByText(/۰ تومان \/ شب/)).toBeNull();
  });

  it("explains that incomplete daily pricing makes the selected range unavailable", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [],
      unavailableRoomTypes: [
        {
          roomTypeId: 10,
          name: "اتاق شاه‌نشین",
          reason: "IncompleteDailyPricing",
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );

    expect(
      await screen.findByText(
        /قیمت همه شب‌های این بازه هنوز در تقویم تعیین نشده است/,
      ),
    ).toBeTruthy();
  });

  it("keeps a sellable room type selectable without physical rooms", async () => {
    api.fetchProperty.mockResolvedValueOnce({
      ...property,
      roomTypes: [
        {
          ...property.roomTypes[0],
          inventoryMode: "NamedRooms",
          activeRoomCount: 0,
        },
      ],
    });

    render(<PublicPropertyPage />);

    expect(
      await screen.findByRole("button", { name: "مشاهده جزئیات" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "بررسی موجودی" }));
    expect(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    expect(screen.queryByText(/هنوز اتاق فعال قابل رزروی/)).toBeNull();
  });

  it("uses the same quantity flow for named and type-based inventory", async () => {
    api.fetchOptions.mockResolvedValueOnce({
      ...availableOptions,
      roomTypes: [
        {
          ...availableOptions.roomTypes[0],
          inventoryMode: "NamedRooms",
          availableCount: 1,
          rooms: [],
        },
      ],
    });
    render(<PublicPropertyPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: "بررسی موجودی" }),
    );

    expect(
      await screen.findByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "اتاق مشخص" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "تعداد واحد" })).toBeNull();
    expect(screen.queryByText(/اتاق‌های نام‌دار باید/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب اتاق شاه‌نشین" }),
    );
    expect(
      await screen.findByText("۱ واحد از اتاق شاه‌نشین به سبد رزرو اضافه شد."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "حذف انتخاب اتاق شاه‌نشین" }),
    ).toBeTruthy();
  });
});
