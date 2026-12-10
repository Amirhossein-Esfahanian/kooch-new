import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { KoochAmountInput, KoochField } from "@/components/KoochFormControls";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";

vi.mock("@/lib/currency", async original => ({
  ...await original<typeof import("@/lib/currency")>(),
  useSiteCurrencyLabel: (snapshot?: string | null) => snapshot || "عنوان فعلی",
}));

function EditableAmount({ onChange = vi.fn() }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState("");
  return <KoochField label="مبلغ" error="خطای آزمایشی">
    <KoochAmountInput value={value} currencyLabel="عنوان ذخیره‌شده"
      onValueChange={raw => { setValue(raw); onChange(raw); }} />
  </KoochField>;
}

describe("shared monetary form control", () => {
  it("rejects alphabetic and malformed typed or pasted input while accepting localized notation", () => {
    const onChange = vi.fn();
    render(<EditableAmount onChange={onChange} />);
    const input = screen.getByLabelText("مبلغ");
    fireEvent.change(input, { target: { value: "۱۲٬۳۴۵٫۶۰" } });
    expect(onChange).toHaveBeenLastCalledWith("12345.60");
    const calls = onChange.mock.calls.length;
    for (const value of ["abc", "۱۲تومان", "1e5", "1/2", "1.2.3", "--1", "۵۰۰🙂"]) {
      fireEvent.paste(input, { clipboardData: { getData: () => value } });
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveProperty("value", "۱۲٬۳۴۵٫۶۰");
    }
    expect(onChange).toHaveBeenCalledTimes(calls);
    fireEvent.change(input, { target: { value: "١٢٣" } });
    expect(onChange).toHaveBeenLastCalledWith("123");
  });
  it("shows grouped Persian digits and words, with a raw numeric value and associated error", () => {
    const onChange = vi.fn();
    render(<EditableAmount onChange={onChange} />);
    const input = screen.getByRole("textbox", { name: "مبلغ" });
    fireEvent.change(input, { target: { value: "١,٢٣٤,٥٦٧" } });
    expect(input).toHaveProperty("value", "۱٬۲۳۴٬۵۶۷");
    expect(onChange).toHaveBeenLastCalledWith("1234567");
    const words = screen.getByText("یک میلیون و دویست و سی و چهار هزار و پانصد و شصت و هفت عنوان ذخیره‌شده");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(words.id);
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(screen.getByRole("alert").id);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("preserves negative amounts, fractions, zero and blank values without rounding invalid precision", () => {
    const onChange = vi.fn();
    render(<EditableAmount onChange={onChange} />);
    const input = screen.getByLabelText("مبلغ");
    for (const [typed, display, raw] of [
      ["−۱۲٬۵۰۰", "-۱۲٬۵۰۰", "-12500"],
      ["۱۲٬۵۰۰٫۲۵", "۱۲٬۵۰۰٫۲۵", "12500.25"],
      ["۲۹۹٫۹۹۹", "۲۹۹٫۹۹۹", "299.999"],
      ["۰", "۰", "0"], ["", "", ""],
    ]) {
      fireEvent.change(input, { target: { value: typed } });
      expect(input).toHaveProperty("value", display);
      expect(onChange).toHaveBeenLastCalledWith(raw);
    }
    expect(screen.queryByText(/صفر عنوان/)).toBeNull();
  });
});

describe("reservation manual price adjustment", () => {
  const reservation: ReservationTableItem = {
    id: 12, reservationNumber: "R-12", propertyName: "اقامتگاه آزمون", status: "Pending",
    checkInDate: "2026-09-01", checkOutDate: "2026-09-03",
    calculatedPrice: 5_000_000, finalAmount: 5_000_000, manualAdjustment: 0,
    currency: "IRR", currencyLabel: "واحد زمان رزرو",
  };

  it("does not offer post-creation price adjustment", async () => {
    render(<ReservationDetailsDialog open onOpenChange={vi.fn()} reservation={reservation} />);
    expect(await screen.findByText("R-12")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "اصلاح قیمت" })).toBeNull();
    expect(screen.queryByLabelText(/مبلغ اصلاح/)).toBeNull();
  });
});
