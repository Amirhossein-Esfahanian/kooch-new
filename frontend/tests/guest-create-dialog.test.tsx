import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuestCreateDialog } from "@/components/guests/GuestCreateDialog";
import styles from "@/components/guests/GuestCreateDialog.module.css";

const mocks = vi.hoisted(() => ({ api: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: mocks.api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: mocks.error } }));
beforeEach(() => { vi.clearAllMocks(); mocks.api.mockResolvedValue({ id: 70, firstName: "مهمان", lastName: "آزمون" }); });
async function open(onCreated = vi.fn()) {
  function Host() {
    const [visible, setVisible] = useState(true);
    return <><button onClick={() => setVisible(true)}>بازکردن</button><GuestCreateDialog open={visible} onOpenChange={setVisible} onCreated={onCreated} /></>;
  }
  render(<Host />);
  await screen.findByRole("dialog", { name: "افزودن مهمان" });
  return onCreated;
}
function fill(name: string | RegExp, value: string) { fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } }); }
function submit() { fireEvent.submit(screen.getByRole("dialog", { name: "افزودن مهمان" }).querySelector("form")!); }
function names() { fill(/^نام\*/, " مهمان "); fill(/نام خانوادگی/, " آزمون "); }

it("filters national ID typing and paste to ten normalized digits while preserving leading zeros", async () => {
  await open();
  const code = screen.getByRole("textbox", { name: /کد ملی/ }) as HTMLInputElement;
  fireEvent.change(code, { target: { value: "a۰٠۱۲3-۴۵۶۷۹x9" } });
  expect(code.value).toBe("0012345679");
  expect(code.maxLength).toBe(10);
  code.setSelectionRange(0, 10);
  fireEvent.paste(code, { clipboardData: { getData: () => "ab۰۰۱-۲۳۴ ۵۶۷۹xyz" } });
  expect(code.value).toBe("0012345679");
  names(); fill(/موبایل/, "09120000001"); submit();
  await waitFor(() => expect(mocks.api).toHaveBeenCalledOnce());
  expect(JSON.parse(mocks.api.mock.calls[0][1].body).nationalCode).toBe("0012345679");
});

it("keeps identity type first in the same responsive identity group for both nationalities", async () => {
  await open();
  const identity = screen.getByRole("combobox", { name: /نوع هویت/ });
  const row = identity.closest(`.${styles.identityFields}`)!;
  expect(row.children).toHaveLength(2);
  expect(row.firstElementChild!.contains(identity)).toBe(true);
  expect(row.lastElementChild!.contains(screen.getByRole("textbox", { name: /کد ملی/ }))).toBe(true);
  fireEvent.change(identity, { target: { value: "Foreign" } });
  expect(row.children).toHaveLength(3);
  expect(row.children[1].contains(screen.getByRole("textbox", { name: /کشور تابعیت/ }))).toBe(true);
  expect(row.children[2].contains(screen.getByRole("textbox", { name: /شماره پاسپورت/ }))).toBe(true);
});

it("uses the immediate birth date picker with calendar icon and retains the ISO date in creation", async () => {
  await open();
  fireEvent.click(screen.getByText("اطلاعات تکمیلی (اختیاری)"));
  const trigger = screen.getByRole("button", { name: "انتخاب تاریخ تولد" });
  expect(trigger.querySelector('[aria-hidden="true"]')?.getAttribute("style")).toContain("calendar-2.svg");
  fireEvent.click(trigger);
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-controls$="-month-year"]')!);
    fireEvent.click(screen.getByRole("button", { name: "سال ۱۳۷۰", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "ماه فروردین", hidden: true }));
    expect(document.querySelector('button[aria-controls$="-month-year"]')?.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "تایید", hidden: true })).toBeNull();
  fireEvent.click(document.querySelector('[data-calendar-date="1991-03-21"]')!);
  expect(document.querySelector("[data-calendar-date]")).toBeNull();
  names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679"); submit();
  await waitFor(() => expect(mocks.api).toHaveBeenCalledOnce());
  expect(JSON.parse(mocks.api.mock.calls[0][1].body).birthDate).toBe("1991-03-21");
});

it("clears the optional birth date without loading holidays or submitting the guest", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    await open();
    fireEvent.click(screen.getByText("اطلاعات تکمیلی (اختیاری)"));
    const trigger = screen.getByRole("button", { name: "انتخاب تاریخ تولد" });
    fireEvent.click(trigger);
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-controls$="-month-year"]')!);
    fireEvent.click(screen.getByRole("button", { name: "سال ۱۳۷۰", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "ماه فروردین", hidden: true }));
    expect(document.querySelector('button[aria-controls$="-month-year"]')?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(document.querySelector('[data-calendar-date="1991-03-21"]')!);
    expect((screen.getByRole("textbox", { name: "انتخاب تاریخ تولد" }) as HTMLInputElement).value).toBe("۱۳۷۰/۰۱/۰۱");
    fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
    expect((screen.getByRole("textbox", { name: "انتخاب تاریخ تولد" }) as HTMLInputElement).value).toBe("");
    expect(document.querySelector("[data-calendar-date]")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.api).not.toHaveBeenCalled();
    names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679"); submit();
    await waitFor(() => expect(mocks.api).toHaveBeenCalledOnce());
    expect(JSON.parse(mocks.api.mock.calls[0][1].body).birthDate).toBeNull();
  } finally { fetch.mockRestore(); }
});

it("accepts a manually entered birth date, rejects future/incomplete text, and never submits a stale birth date", async () => {
  await open();
  fireEvent.click(screen.getByText("اطلاعات تکمیلی (اختیاری)"));
  names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679");
  const birth = screen.getByRole("textbox", { name: "انتخاب تاریخ تولد" }) as HTMLInputElement;
  fireEvent.paste(birth, { clipboardData: { getData: () => "١٣٧٠/٠١/٠١" } });
  fireEvent.keyDown(birth, { key: "Enter" }); fireEvent.blur(birth);
  expect(birth.value).toBe("۱۳۷۰/۰۱/۰۱");
  fill("انتخاب تاریخ تولد", "۱۴۹۰/۰۱/۰۱"); fireEvent.blur(birth); submit();
  expect(mocks.api).not.toHaveBeenCalled();
  expect(birth.validity.valid).toBe(false);
  expect(screen.getByRole("alert").textContent).toContain("محدودیت");
  fill("انتخاب تاریخ تولد", "۱۳۷۰/۰۱/"); submit();
  expect(mocks.api).not.toHaveBeenCalled();
  fireEvent.keyDown(birth, { key: "Escape" });
  expect(birth.value).toBe("۱۳۷۰/۰۱/۰۱"); submit();
  await waitFor(() => expect(mocks.api).toHaveBeenCalledOnce());
  expect(JSON.parse(mocks.api.mock.calls[0][1].body).birthDate).toBe("1991-03-21");
});

it("keeps essential and conditional identity fields outside the collapsed optional section", async () => {
  await open();
  const optional = screen.getByText("اطلاعات تکمیلی (اختیاری)").closest("details")!;
  expect(optional.open).toBe(false);
  for (const name of [/^نام\*/, /نام خانوادگی/, /موبایل/, /ایمیل/, /کد ملی/]) {
    expect(optional.contains(screen.getByRole("textbox", { name }))).toBe(false);
  }
  expect(optional.querySelector('input[type="date"]')).toBeNull();
  expect(within(optional).getByRole("button", { name: "انتخاب تاریخ تولد", hidden: true })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: /نوع هویت/ }), { target: { value: "Foreign" } });
  expect(optional.open).toBe(false);
  expect(screen.queryByRole("textbox", { name: /کد ملی/ })).toBeNull();
  for (const name of [/کشور تابعیت/, /شماره پاسپورت/]) {
    const field = screen.getByRole("textbox", { name });
    expect(optional.contains(field)).toBe(false);
    expect(field).toHaveProperty("required", true);
  }
  expect(screen.getByRole("textbox", { name: /موبایل/ })).toHaveProperty("required", false);
});

it("preserves optional fields through collapse and reopen and submits their values", async () => {
  const created = await open();
  const summary = screen.getByText("اطلاعات تکمیلی (اختیاری)");
  const optional = summary.closest("details")!;
  fireEvent.click(summary);
  expect(optional.open).toBe(true);
  fill(/آدرس/, "نشانی آزمایشی"); fill(/یادداشت/, "یادداشت آزمایشی");
  fireEvent.change(screen.getByRole("combobox", { name: /جنسیت/ }), { target: { value: "Female" } });
  const address = screen.getByRole("textbox", { name: /آدرس/ });
  fireEvent.click(summary);
  expect(optional.open).toBe(false);
  fireEvent.click(summary);
  expect(screen.getByRole("textbox", { name: /آدرس/ })).toBe(address);
  expect(address).toHaveProperty("value", "نشانی آزمایشی");
  expect(screen.getByRole("textbox", { name: /یادداشت/ })).toHaveProperty("value", "یادداشت آزمایشی");
  expect(screen.getByRole("combobox", { name: /جنسیت/ })).toHaveProperty("value", "Female");
  fireEvent.click(summary);
  names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679"); submit();
  await waitFor(() => expect(created).toHaveBeenCalledOnce());
  expect(JSON.parse(mocks.api.mock.calls[0][1].body)).toMatchObject({ address: "نشانی آزمایشی", notes: "یادداشت آزمایشی", gender: "Female" });
});

it("focuses the first invalid essential field and reveals an invalid optional field", async () => {
  await open(); submit();
  const firstName = screen.getByRole("textbox", { name: /^نام\*/ });
  await waitFor(() => expect(document.activeElement).toBe(firstName));
  expect(firstName.getAttribute("aria-invalid")).toBe("true");
  const optional = screen.getByText("اطلاعات تکمیلی (اختیاری)").closest("details")!;
  fireEvent.invalid(optional.querySelector("textarea")!);
  expect(optional.open).toBe(true);
  expect(mocks.api).not.toHaveBeenCalled();
});

it("requires both names and Iranian mobile even when an email is present", async () => {
  await open(); fill(/ایمیل/, "guest@example.test"); fill(/کد ملی/, "0012345679"); submit();
  expect(screen.getByText("نام مهمان الزامی است.")).toBeTruthy();
  expect(screen.getByText("نام خانوادگی مهمان الزامی است.")).toBeTruthy();
  expect(screen.getByText("شماره موبایل مهمان ایرانی الزامی است.")).toBeTruthy();
  expect(mocks.api).not.toHaveBeenCalled();
  expect((screen.getByRole("textbox", { name: /موبایل/ }) as HTMLInputElement).required).toBe(true);
  expect((screen.getByRole("textbox", { name: /ایمیل/ }) as HTMLInputElement).required).toBe(false);
});

it("normalizes digits without dropping leading zeros and reports the created guest once", async () => {
  const created = await open(); names(); fill(/موبایل/, "۰۹۱۲۰۰۰۰۰۰۱"); fill(/کد ملی/, "٠٠١٢٣٤٥٦٧٩"); submit();
  await waitFor(() => expect(created).toHaveBeenCalledTimes(1));
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(mocks.api.mock.calls[0][0]).toBe("/admin/guests");
  expect(JSON.parse(mocks.api.mock.calls[0][1].body)).toMatchObject({ firstName: "مهمان", lastName: "آزمون",
    mobile: "09120000001", nationalCode: "0012345679", nationality: "ایران", email: null, passportNumber: null });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "بازکردن" }));
  await screen.findByRole("dialog", { name: "افزودن مهمان" });
  expect(screen.getByRole("textbox", { name: /^نام\*/ })).toHaveProperty("value", "");
});

it("keeps foreign email-only contact and submits only the relevant identity fields", async () => {
  await open(); names(); fill(/کد ملی/, "0012345679");
  fireEvent.change(screen.getByRole("combobox", { name: /نوع هویت/ }), { target: { value: "Foreign" } });
  expect(screen.queryByRole("textbox", { name: /کد ملی/ })).toBeNull();
  submit(); expect(screen.getByText("شماره موبایل یا ایمیل مهمان الزامی است.")).toBeTruthy();
  expect(screen.getByText("کشور تابعیت مهمان خارجی را وارد کنید.")).toBeTruthy();
  fill(/کشور تابعیت/, " France "); fill(/شماره پاسپورت/, " ab 123 "); fill(/ایمیل/, "GUEST@EXAMPLE.TEST"); submit();
  await waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(1));
  expect(JSON.parse(mocks.api.mock.calls[0][1].body)).toMatchObject({ nationality: "France", passportNumber: "ab 123",
    nationalCode: null, mobile: null, email: "guest@example.test" });
});

it.each(["مهمانی با این اطلاعات قبلاً ثبت شده است.", "اجازهٔ مدیریت مهمان‌ها را ندارید."])("preserves input and does not report success after server rejection: %s", async message => {
  mocks.api.mockRejectedValue(new Error(message));
  const created = await open(); names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679"); submit();
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(message));
  expect(created).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: /کد ملی/ })).toHaveProperty("value", "0012345679");
});

it("keeps one request in flight and cancelling an untouched form creates nothing", async () => {
  let resolve!: (value: { id: number }) => void;
  mocks.api.mockImplementation(() => new Promise(done => { resolve = done; }));
  const created = await open(); names(); fill(/موبایل/, "09120000001"); fill(/کد ملی/, "0012345679"); submit(); submit();
  expect(mocks.api).toHaveBeenCalledTimes(1);
  resolve({ id: 70 }); await waitFor(() => expect(created).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "بازکردن" }));
  await screen.findByRole("dialog", { name: "افزودن مهمان" });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "انصراف" }));
  expect(mocks.api).toHaveBeenCalledTimes(1);
});
