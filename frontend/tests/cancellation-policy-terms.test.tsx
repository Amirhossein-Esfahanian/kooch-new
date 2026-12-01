import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ReservationCancellationTerms } from "@/components/reservations/ReservationCancellationTerms";

it("distinguishes historical unknown from a captured absence of policy", () => {
  const { rerender } = render(<ReservationCancellationTerms captured={false} />);
  expect(screen.getByText("شرایط لغو زمان ثبت این رزرو در دسترس نیست.")).toBeTruthy();
  rerender(<ReservationCancellationTerms captured policy={null} />);
  expect(screen.queryByText(/در دسترس نیست/)).toBeNull();
  expect(screen.getByText("برای این رزرو شرایط لغو اختصاصی تعیین نشده است.")).toBeTruthy();
});

it("shows saved terms, preserving zero and omitting unknown numeric terms", () => {
  const { rerender } = render(<ReservationCancellationTerms captured policy={{
    name: "شرایط ثبت‌شده", description: "متن توافق", freeCancellationDays: 0, penaltyPercentage: null,
  }} />);
  expect(screen.getByText("شرایط ثبت‌شده")).toBeTruthy();
  expect(screen.getByText("متن توافق")).toBeTruthy();
  expect(screen.getByText(/لغو رایگان: ۰ روز/)).toBeTruthy();
  expect(screen.queryByText(/درصد جریمه/)).toBeNull();
  rerender(<ReservationCancellationTerms captured policy={{
    name: "شرایط", description: "", freeCancellationDays: null, penaltyPercentage: 0,
  }} />);
  expect(screen.queryByText(/لغو رایگان/)).toBeNull();
  expect(screen.getByText(/درصد جریمهٔ ثبت‌شده: ۰٪/)).toBeTruthy();
});
