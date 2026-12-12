import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuestManagement, type GuestResponse } from "@/components/guests/GuestManagement";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: mocks.api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ platformRole: "Admin", platformPermissions: [] }) }));
vi.mock("@/lib/currency", () => ({ useSiteCurrencyLabel: () => "تومان", formatCurrency: String }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const guest: GuestResponse = {
  id: 70, firstName: "مهمان", lastName: "آزمون", fullName: "مهمان آزمون", mobile: "09120000001",
  email: "guest@example.com", nationalCode: "0012345679", passportNumber: null, nationality: "ایران",
  birthDate: "1991-03-21", gender: "Female", address: "نشانی", notes: "یادداشت",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.api.mockImplementation((_url, options) => Promise.resolve(options?.method === "PUT" ? guest : [guest]));
});
async function open(birthDate = guest.birthDate) {
  mocks.api.mockResolvedValueOnce([{ ...guest, birthDate }]);
  render(<GuestManagement />);
  fireEvent.click(await screen.findByRole("button", { name: "ویرایش" }));
  await screen.findByRole("dialog", { name: "ویرایش مهمان" });
  return screen.getByRole("textbox", { name: "تاریخ تولد" }) as HTMLInputElement;
}
function submit() { fireEvent.submit(document.getElementById("guest-management-form")!); }
function updates() { return mocks.api.mock.calls.filter(call => call[1]?.method === "PUT"); }
async function payload() {
  await waitFor(() => expect(updates()).toHaveLength(1));
  expect(updates()[0][0]).toBe("/admin/guests/70");
  return JSON.parse(updates()[0][1].body);
}
it("loads the saved date and preserves every unrelated update field", async () => {
  const input = await open();
  expect(input.value).toBe("۱۳۷۰/۰۱/۰۱");
  submit();
  expect(await payload()).toEqual({ firstName: guest.firstName, lastName: guest.lastName, mobile: guest.mobile,
    email: guest.email, nationalCode: guest.nationalCode, passportNumber: null, nationality: "ایران",
    birthDate: guest.birthDate, gender: guest.gender, address: guest.address, notes: guest.notes });
});
it("preserves a historical date outside the navigation window without rewriting it", async () => {
  const input = await open("1900-01-01");
  expect(input.value).not.toBe("");
  submit();
  expect((await payload()).birthDate).toBe("1900-01-01");
});
it("commits normalized manual edits as Gregorian ISO without duplicate updates", async () => {
  const input = await open();
  fireEvent.change(input, { target: { value: "١٣٧١/٠١/٠١" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
  expect(updates()).toHaveLength(0);
  submit();
  expect((await payload()).birthDate).toBe("1992-03-21");
});
it("clears the optional date without opening the calendar", async () => {
  const input = await open();
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  expect(input.value).toBe("");
  expect(document.querySelector("[data-calendar-date]")).toBeNull();
  submit();
  expect((await payload()).birthDate).toBeNull();
});
it("uses the dialog-aware inline panel and commits a calendar day immediately", async () => {
  const input = await open();
  fireEvent.click(screen.getByRole("button", { name: "تاریخ تولد" }));
  fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-controls$="-month-year"]')!);
  expect(screen.getByRole("button", { name: "سال ۱۳۷۰", hidden: true }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "نمایش روزها", hidden: true }));
  fireEvent.click(document.querySelector('[data-calendar-date="1991-03-22"]')!);
  expect(input.value).toBe("۱۳۷۰/۰۱/۰۲");
  expect(document.querySelector("[data-calendar-date]")).toBeNull();
  submit();
  expect((await payload()).birthDate).toBe("1991-03-22");
});
it.each(["۱۳۷۰/۰۱/", "۱۳۷۰/۱۲/۳۰", "۱۴۹۰/۰۱/۰۱", "۱۳۷۱/۰۱/۰۱"])("blocks stale-date submission for invalid, incomplete or uncommitted input %s", async text => {
  const input = await open();
  fireEvent.change(input, { target: { value: text } });
  submit();
  expect(updates()).toHaveLength(0);
  expect(input.validationMessage).not.toBe("");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("۱۳۷۰/۰۱/۰۱");
  submit();
  expect((await payload()).birthDate).toBe(guest.birthDate);
});
