import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it.each([
    ["۱٬۲۵۰٬۰۰۰", 1_250_000, "یک میلیون و دویست و پنجاه هزار واحد زمان رزرو"],
    ["-۱٬۲۵۰٬۰۰۰", -1_250_000, "منفی یک میلیون و دویست و پنجاه هزار واحد زمان رزرو"],
    ["١٢٥٠٫٢٥", 1250.25, null],
  ])("keeps the snapshot title and submits the exact signed adjustment: %s", async (typed, numeric, words) => {
    const onAdjustPrice = vi.fn().mockResolvedValue(undefined);
    render(<ReservationDetailsDialog open onOpenChange={vi.fn()} reservation={reservation} onAdjustPrice={onAdjustPrice} />);
    fireEvent.click(await screen.findByRole("button", { name: "اصلاح قیمت" }));
    const input = screen.getByLabelText(/مبلغ اصلاح \(واحد زمان رزرو\)/);
    fireEvent.change(input, { target: { value: typed } });
    if (words) expect(screen.getByText(words)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ادامه" }));
    expect(onAdjustPrice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "تایید اصلاح قیمت" }));
    await waitFor(() => expect(onAdjustPrice).toHaveBeenCalledExactlyOnceWith(reservation, numeric));
  });

  it("preserves the final amount floor instead of dropping a negative sign", async () => {
    const onAdjustPrice = vi.fn();
    render(<ReservationDetailsDialog open onOpenChange={vi.fn()} reservation={reservation} onAdjustPrice={onAdjustPrice} />);
    fireEvent.click(await screen.findByRole("button", { name: "اصلاح قیمت" }));
    fireEvent.change(screen.getByLabelText(/مبلغ اصلاح/), { target: { value: "-۶٬۰۰۰٬۰۰۰" } });
    fireEvent.click(screen.getByRole("button", { name: "ادامه" }));
    expect(screen.getByText("مبلغ نهایی رزرو نمی‌تواند منفی باشد.")).toBeTruthy();
    expect(onAdjustPrice).not.toHaveBeenCalled();
  });
});
