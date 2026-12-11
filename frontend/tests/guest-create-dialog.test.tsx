import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuestCreateDialog } from "@/components/guests/GuestCreateDialog";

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
