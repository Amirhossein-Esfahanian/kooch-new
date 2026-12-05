import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import Page from "@/app/account/reservations/[reservationNumber]/payment/page";
import { formatCurrency } from "@/lib/currency";

const fetchMock = vi.hoisted(() => vi.fn());
const navigation = vi.hoisted(() => ({ token: "synthetic-token" }));
vi.mock("next/navigation", () => ({ useParams: () => ({ reservationNumber: "R-TEST" }),
  useSearchParams: () => new URLSearchParams({ token: navigation.token }) }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(),
  useSiteCurrencyLabel: (label?: string) => label || "عنوان فعلی" }));
let preparation: Record<string, unknown>;
const response = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset();
  preparation = { isValid: true, canInitiate: true, reservationNumber: "R-TEST", reservationId: 1,
    propertyName: "اقامتگاه آزمایشی", roomTypeName: "اتاق دبل", checkInDate: "2035-04-01", checkOutDate: "2035-04-03",
    status: "ApprovedAwaitingPayment", totalPrice: 1200, paidAmount: 0, remainingAmount: 1200, pendingReviewAmount: 0,
    currencyLabel: "عنوان زمان رزرو", paymentExpiresAtUtc: "2035-03-01T12:00:00Z", remainingPaymentSeconds: 1000,
    message: "مبلغ از سرور دریافت شده است.", paymentId: null, paymentState: null };
  fetchMock.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes("/continue") && init?.method === "POST") {
      preparation = { ...preparation, paymentId: 10, paymentState: "pending" };
      return response({ isValid: true, paymentId: 10 });
    }
    if (path.includes("/mock-payment") && init?.method === "POST") {
      const body = JSON.parse(init.body as string);
      const state = body.succeeded ? "confirmed" : "failed";
      preparation = { ...preparation, paymentState: state, isValid: !body.succeeded, status: body.succeeded ? "Confirmed" : "ApprovedAwaitingPayment",
        remainingAmount: body.succeeded ? 0 : 1200, paidAmount: body.succeeded ? 1200 : 0 };
      return response({ state, message: body.succeeded ? "پرداخت تأیید شد و رزرو شما قطعی است." : "پرداخت ناموفق بود و رزرو تأیید نشد." });
    }
    return response(structuredClone(preparation));
  });
});

it("starts the server-owned amount, uses the snapshot and completes a verified mock success without sending an amount", async () => {
  render(<Page />);
  expect(await screen.findByText("اقامتگاه آزمایشی")).toBeTruthy();
  expect(screen.getByText(formatCurrency(1200, { currencyLabel: "عنوان زمان رزرو" }))).toBeTruthy();
  expect(screen.getByText("ورود")).toBeTruthy(); expect(screen.getByText("خروج")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "ادامه پرداخت" }));
  fireEvent.click(await screen.findByRole("button", { name: "پرداخت موفق آزمایشی" }));
  await screen.findByText("پرداخت تأیید شد و رزرو شما قطعی است.");
  expect(screen.getByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "نتیجهٔ پرداخت" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "درگاه آزمایشی" })).toBeNull();
  expect(screen.getByRole("link", { name: "بازگشت به صفحهٔ اصلی" }).getAttribute("href")).toBe("/");
  expect(screen.queryByRole("link", { name: "جزئیات رزرو" })).toBeNull();
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
  expect(fetchMock.mock.calls.find(([path]) => path.includes("/continue"))?.[1]).toEqual({ method: "POST" });
  const payment = fetchMock.mock.calls.find(([path]) => path.includes("/mock-payment"));
  expect(JSON.parse(payment![1].body)).toEqual({ paymentId: 10, succeeded: true });
  expect(screen.queryByText(/درگاه پرداخت هنوز متصل نشده/)).toBeNull();
});

it("shows failure without claiming confirmation and allows a new attempt", async () => {
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "ادامه پرداخت" }));
  fireEvent.click(await screen.findByRole("button", { name: "شکست پرداخت آزمایشی" }));
  await screen.findByText("پرداخت ناموفق بود و رزرو تأیید نشد.");
  expect(screen.getByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "درگاه آزمایشی" })).toBeNull();
  expect(screen.getByRole("button", { name: "تلاش دوباره برای پرداخت" })).toBeTruthy();
  expect(screen.queryByText("پرداخت تأیید شد و رزرو شما قطعی است.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره برای پرداخت" }));
  await screen.findByRole("button", { name: "پرداخت موفق آزمایشی" });
  expect(screen.queryByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" })).toBeNull();
});

it("restores a paid result from the token response without equating payment to confirmation or authenticating", async () => {
  preparation = { ...preparation, paymentState: "paid", paidAmount: 1200, remainingAmount: 0, canInitiate: false,
    isValid: false, status: "ApprovedAwaitingPayment" };
  const view = render(<Page />);
  await screen.findByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" });
  expect(screen.getByText(/وضعیت فعلی هر رزرو جداگانه/)).toBeTruthy();
  expect(screen.getByText("در انتظار پرداخت")).toBeTruthy();
  expect(screen.queryByText("پرداخت تأیید شد و رزرو شما قطعی است.")).toBeNull();
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
  expect(fetchMock.mock.calls.every(([path]) => path === "/api/backend/account/reservations/R-TEST/payment?token=synthetic-token")).toBe(true);
  view.unmount(); render(<Page />);
  await screen.findByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" });
});

it("shows the authorized aggregate members and their independent statuses on the result view", async () => {
  preparation = { ...preparation, isAggregate: true, orderCode: "O-9", paymentState: "paid", isValid: false, canInitiate: false,
    paidAmount: 1200, remainingAmount: 0, members: [
      { reservationId: 1, reservationNumber: "R-1", propertyName: "اقامتگاه سفارش", roomTypeName: "دبل", checkInDate: "2035-04-01", checkOutDate: "2035-04-03", amount: 1200, currencyLabel: "عنوان زمان رزرو", included: true, exclusionReason: null, status: "Confirmed" },
      { reservationId: 2, reservationNumber: "R-2", propertyName: "اقامتگاه سفارش", roomTypeName: "تک", checkInDate: "2035-04-01", checkOutDate: "2035-04-03", amount: 0, currencyLabel: "عنوان زمان رزرو", included: false, exclusionReason: "رزرو لغو شده است.", status: "Cancelled" },
    ] };
  render(<Page />);
  await screen.findByRole("heading", { level: 1, name: "نتیجهٔ پرداخت" });
  expect(screen.getByRole("region", { name: "رزروهای سفارش" })).toBeTruthy();
  expect(screen.getByText("R-1")).toBeTruthy(); expect(screen.getByText("R-2")).toBeTruthy();
  expect(screen.getByText("تایید شده")).toBeTruthy(); expect(screen.getByText("لغو شده")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
});

it.each(["مهلت پرداخت تمام شده است.", "این لینک لغو شده است.", "رزرو قبلاً پرداخت شده است."])("never offers execution for %s", async reason => {
  preparation = { ...preparation, isValid: false, invalidReason: reason };
  render(<Page />);
  await screen.findByText(reason);
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
  expect(screen.queryByRole("button", { name: "پرداخت موفق آزمایشی" })).toBeNull();
  expect(screen.queryByText("مبلغ قابل پرداخت")).toBeNull();
});

it("does not count a pending receipt as confirmed payment or extend the original deadline", async () => {
  preparation.pendingReviewAmount = 1200;
  preparation.canInitiate = false;
  render(<Page />);
  await screen.findByText(/رسید دستی به مبلغ/);
  expect(screen.getByText(/در انتظار بررسی است و پرداخت قطعی نیست/)).toBeTruthy();
  expect(screen.queryByText("پرداخت تأییدشده")).toBeNull();
  expect(screen.getByText("مهلت اصلی پرداخت")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
});

it("does not offer the mock gateway in an environment without an enabled provider", async () => {
  preparation.canInitiate = false; preparation.message = "درگاه پرداخت در این محیط فعال نیست.";
  render(<Page />);
  await screen.findByText("درگاه پرداخت در این محیط فعال نیست.");
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
});

it.each(["financial_follow_up", "capacity_lost"])("keeps %s distinct from confirmed success and does not offer repayment", async state => {
  preparation = { ...preparation, isValid: false, paymentState: state, invalidReason: "پیگیری مالی لازم است." };
  render(<Page />);
  await screen.findByText(state === "capacity_lost" ? /رزرو تأیید نشده/ : /روی رزرو اعمال نشده/);
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
});

it("does not deny an actual reservation confirmation when a separate received payment needs follow-up", async () => {
  preparation = { ...preparation, isValid: false, status: "Confirmed", paymentState: "financial_follow_up",
    invalidReason: "این رزرو قبلاً پرداخت شده است؛ پرداخت دوباره انجام ندهید." };
  render(<Page />);
  await screen.findByText(/روی رزرو اعمال نشده/);
  expect(screen.queryByText(/رزرو تأیید نشده/)).toBeNull();
  expect(screen.queryByRole("button", { name: "ادامه پرداخت" })).toBeNull();
});

it("prevents duplicate Continue requests while awaiting the server", async () => {
  let release!: (value: ReturnType<typeof response>) => void;
  const fallback = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((path: string, init?: RequestInit) => path.includes("/continue")
    ? new Promise(resolve => { release = resolve; }) : fallback(path, init));
  render(<Page />);
  const button = await screen.findByRole("button", { name: "ادامه پرداخت" });
  fireEvent.click(button); fireEvent.click(button);
  expect(fetchMock.mock.calls.filter(([path]) => path.includes("/continue"))).toHaveLength(1);
  release(response({ isValid: true, paymentId: 10 }));
  await waitFor(() => expect((screen.getByRole("button", { name: "ادامه پرداخت" }) as HTMLButtonElement).disabled).toBe(false));
});

it("shows the authorized order members, per-room amounts and exclusions with only one payment action", async () => {
  preparation = { ...preparation, isAggregate: true, orderCode: "O-9", members: [1, 2, 3].map(id => ({
    reservationId: id, reservationNumber: `R-${id}`, propertyName: "اقامتگاه سفارش", roomTypeName: `اتاق ${id}`,
    checkInDate: "2035-04-01", checkOutDate: "2035-04-03", amount: 600, currencyLabel: "عنوان زمان رزرو",
    included: id !== 3, exclusionReason: id === 3 ? "این رزرو قبلاً پرداخت شده است." : null,
    status: id === 3 ? "Confirmed" : "ApprovedAwaitingPayment" })) };
  render(<Page />);
  await screen.findByText("O-9");
  expect(screen.getAllByRole("button", { name: "ادامه پرداخت" })).toHaveLength(1);
  expect(screen.getByText("R-1")).toBeTruthy(); expect(screen.getByText("R-3")).toBeTruthy();
  expect(screen.getByText(/در این پرداخت نیست/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "ادامه پرداخت" }));
  await screen.findByRole("button", { name: "پرداخت موفق آزمایشی" });
  expect(fetchMock.mock.calls.find(([path]) => path.includes("/continue"))?.[1]).toEqual({ method: "POST" });
});
