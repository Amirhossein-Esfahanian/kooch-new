import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  RoomPricingCalendar,
  type RoomPricingCalendarRoom,
} from "@/components/pricing/RoomPricingCalendar";

const days: RoomPricingCalendarRoom["days"] = [
  {
    date: "2026-10-10", dayLabel: "۱۸", dateLabel: "۱۴۰۵/۰۷/۱۸",
    priceLabel: "۳٬۰۰۰", priceAccessibleLabel: "۳٬۰۰۰٬۰۰۰ تومان",
    availableUnits: 2, totalInventory: 3, status: "Available", isSelected: true,
  },
  {
    date: "2026-10-11", dayLabel: "۱۹", dateLabel: "۱۴۰۵/۰۷/۱۹",
    priceLabel: "—", priceAccessibleLabel: "۰ تومان",
    availableUnits: 1, totalInventory: 3, status: "OnRequest",
  },
  {
    date: "2026-10-12", dayLabel: "۲۰", dateLabel: "۱۴۰۵/۰۷/۲۰",
    priceLabel: "—", priceAccessibleLabel: "۰ تومان",
    availableUnits: 0, totalInventory: 3, status: "Unavailable", isPast: true,
  },
];

describe("shared RoomType pricing calendar presentation", () => {
  it.each(["pricing", "inventory"] as const)("keeps both values and selects %s as the explicit visual priority", fieldPriority => {
    render(<RoomPricingCalendar fieldPriority={fieldPriority} rooms={[{ id: 7, name: "اتاق تست", days: [days[0]] }]} startOffset={0} />);
    const cell = screen.getByRole("group");
    expect(cell.querySelector(`[data-calendar-primary="${fieldPriority}"]`)?.textContent).toBe(fieldPriority === "pricing" ? "۳٬۰۰۰" : "۲");
    expect(cell.textContent).toContain("۳٬۰۰۰");
    expect(cell.textContent).toContain("۲");
  });

  it("does not present inaccessible inventory as an authoritative zero", () => {
    render(<RoomPricingCalendar rooms={[{ id: 7, name: "اتاق تست", onDaySelect: vi.fn(), days: [{ ...days[0], inventoryKnown: false, availableUnits: 0 }] }]} startOffset={0} />);
    const cell = screen.getByRole("button", { name: /^اتاق تست،/ });
    expect(cell.className).not.toContain("--theme-danger-soft");
    expect(cell.textContent).toContain("—");
  });
  it.each((["inventory", "pricing"] as const).flatMap(valueKind => (["Available", "OnRequest", "Unavailable"] as const).map(status => ({ valueKind, status }))))("keeps editable zero capacity in $valueKind with $status status selectable, selected and subtly destructive", ({ valueKind, status }) => {
    const select = vi.fn(), edit = vi.fn();
    const priceLabel = valueKind === "inventory" ? "۰" : days[0].priceLabel;
    render(<RoomPricingCalendar valueKind={valueKind} startOffset={0} renderDayOverlay={() => <button type="button">رزرو روز</button>}
      rooms={[{ id: 7, name: "اتاق تست", onDaySelect: select, onDayEdit: edit,
        days: [{ ...days[0], availableUnits: 0, status, priceLabel, priceAccessibleLabel: valueKind === "inventory" ? "۰" : days[0].priceAccessibleLabel }] }]} />);
    const cell = screen.getByRole("button", { name: /^اتاق تست،/ });
    expect(cell.className).toContain("bg-[var(--theme-danger-soft)]");
    expect(cell.className).toContain("text-destructive");
    expect(within(cell).getByText(priceLabel).className).toContain("text-destructive");
    expect(cell.className).toContain("ring-primary");
    expect(cell.className).toContain("hover:brightness-");
    expect((cell as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "رزرو روز" }));
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(cell); expect(select).toHaveBeenCalledExactlyOnceWith(days[0].date);
    cell.focus(); expect(document.activeElement).toBe(cell);
    fireEvent.doubleClick(cell); expect(edit).toHaveBeenCalledExactlyOnceWith(days[0].date);
  });

  it.each(["past", "disabled", "guest", "read-only"])("does not apply editable-zero danger styling to %s dates", kind => {
    const select = vi.fn();
    render(<RoomPricingCalendar valueKind="pricing" audience={kind === "guest" ? "guest" : "operator"} startOffset={0}
      rooms={[{ id: 7, name: "اتاق تست", onDaySelect: kind === "read-only" ? undefined : select,
        days: [{ ...days[0], availableUnits: 0, isPast: kind === "past", isDisabled: kind === "disabled" }] }]} />);
    const cell = screen.getByRole(kind === "read-only" ? "group" : "button", { name: /اتاق تست،/ });
    expect(cell.className).toContain("bg-muted");
    expect(cell.className).not.toContain("--theme-danger-soft");
    if (kind === "past" || kind === "disabled") expect((cell as HTMLButtonElement).disabled).toBe(true);
    if (kind === "past") expect(within(cell).getByText(days[0].priceLabel).className).toContain("text-muted-foreground");
  });

  it("reuses one compact select-all control with pressed, disabled and callback contracts", () => {
    const onToggle = vi.fn(), onDaySelect = vi.fn();
    const room = { id: 7, name: "اتاق تست", days, onDaySelect, selectAll: { selected: false, onToggle } };
    const view = render(<RoomPricingCalendar rooms={[room]} startOffset={0} />);
    const button = screen.getByRole("button", { name: "انتخاب همه" });
    expect(button.className).toContain("!min-h-7");
    expect(button.className).toContain("text-primary");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button); expect(onToggle).toHaveBeenCalledOnce(); expect(onDaySelect).not.toHaveBeenCalled();
    view.rerender(<RoomPricingCalendar rooms={[{ ...room, selectAll: { selected: true, disabled: true, onToggle } }]} startOffset={0} />);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button); expect(onToggle).toHaveBeenCalledOnce();
  });

  it("reuses the existing Light/Dark danger surface and foreground tokens", () => {
    const css = readFileSync("app/globals.css", "utf8");
    const light = css.slice(css.indexOf(":root"), css.indexOf(".dark"));
    const dark = css.slice(css.indexOf(".dark"));
    for (const theme of [light, dark]) {
      expect(theme).toContain("--theme-danger-soft:");
      expect(theme).toContain("--destructive:");
    }
  });

  it("mutes past operator dates and prices without fading capacity or status indicators", () => {
    render(<RoomPricingCalendar rooms={[{
      id: 7, name: "Past room", days: [{ ...days[0], isPast: true, isHoliday: true }],
    }]} startOffset={0} />);

    const cell = screen.getByRole("group");
    expect(cell.className).toContain("bg-muted");
    expect(within(cell).getByText(days[0].dayLabel).className).toContain("text-muted-foreground");
    const price = within(cell).getByText(days[0].priceLabel);
    expect(price.className).toContain("text-muted-foreground");
    expect(price.className).toContain("font-medium");
    expect(cell.querySelector('[title]')?.className).toContain("--theme-success");
    expect(cell.className).not.toContain("opacity-");
    expect(cell.textContent).toContain("۲/۳");
  });

  it("keeps Saturday-Friday headers, leading offset, price and inventory display", () => {
    render(<RoomPricingCalendar monthTitle="مهر ۱۴۰۵" rooms={[{ id: 7, name: "اتاق تست", days }]} startOffset={2} />);

    const room = screen.getByText("اتاق تست").closest("section")!;
    expect(screen.getByRole("heading", { name: "مهر ۱۴۰۵" })).toBeTruthy();
    expect(within(room).getByText("شنبه")).toBeTruthy();
    expect(within(room).getByText("جمعه")).toBeTruthy();
    expect(room.querySelectorAll('[aria-hidden="true"].min-h-16')).toHaveLength(2);
    expect(within(room).getByText("۳٬۰۰۰")).toBeTruthy();
    expect(within(room).getByText("۲/۳")).toBeTruthy();
    expect(within(room).getByText("۱/۳")).toBeTruthy();
  });

  it("preserves available, on-request and unavailable surfaces", () => {
    render(<RoomPricingCalendar rooms={[{ id: 7, name: "اتاق تست", days }]} startOffset={0} />);

    expect(screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۱۸/ }).className).toContain("--theme-success-soft");
    expect(screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۱۹/ }).className).toContain("--theme-warning-soft");
    expect(screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۲۰/ }).className).toContain("bg-muted");
  });

  it("is read-only without an interaction callback or selection affordances", () => {
    render(<RoomPricingCalendar rooms={[{ id: 7, name: "اتاق تست", days }]} startOffset={0} />);

    expect(screen.queryByRole("button")).toBeNull();
    const day = screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۱۸/ });
    expect(day.hasAttribute("aria-pressed")).toBe(false);
    expect(day.className).not.toContain("ring-primary");
  });

  it("keeps keyboard-capable buttons, pressed state, disabled past dates and callbacks for management", () => {
    const onDaySelect = vi.fn();
    render(<RoomPricingCalendar rooms={[{ id: 7, name: "اتاق تست", days, onDaySelect }]} startOffset={0} />);

    const selected = screen.getByRole("button", { name: /۱۴۰۵\/۰۷\/۱۸/ });
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(selected);
    expect(onDaySelect).toHaveBeenCalledWith("2026-10-10");
    expect((screen.getByRole("button", { name: /۱۴۰۵\/۰۷\/۲۰/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("supports the public contract without exposing a total-inventory denominator", () => {
    render(<RoomPricingCalendar rooms={[{
      id: 7, name: "اتاق تست", days: [{ ...days[0], totalInventory: undefined }],
    }]} startOffset={0} />);

    expect(screen.getByText("۲")).toBeTruthy();
    expect(screen.queryByText("۲/۳")).toBeNull();
  });

  it("can use a single-column read-only layout without changing management defaults", () => {
    const view = render(<RoomPricingCalendar layout="single" rooms={[{
      id: 7, name: "اتاق تست", days: [{ ...days[0], availabilityLabel: "۲ واحد" }],
    }]} startOffset={0} />);
    expect(screen.getByText("۲ واحد")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(view.container.querySelector(".md\\:grid-cols-2")).toBeNull();
  });

  it("keeps compact guest cells and icon removal scoped to the guest variant", () => {
    const guestDay = { ...days[0], availabilityLabel: "", isPast: true };
    const view = render(<RoomPricingCalendar audience="guest" rooms={[{
      id: 7, name: "اتاق تست", days: [guestDay, { ...days[1], availabilityLabel: "درخواست رزرو" }, { ...days[2], availabilityLabel: "ناموجود" }],
    }]} startOffset={1} />);
    const guest = screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۱۸/ });
    const dayNumber = within(guest).getByText("۱۸");
    const price = within(guest).getByText("۳٬۰۰۰");
    expect(guest.className).toContain("min-h-14");
    expect(guest.className).toContain("text-center");
    expect(dayNumber.className).toContain("text-base");
    expect(price.className).toContain("text-[11px]");
    expect(dayNumber.parentElement).toBe(price.parentElement);
    expect(dayNumber.compareDocumentPosition(price) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const missingPriceDay = screen.getByRole("group", { name: /۱۴۰۵\/۰۷\/۱۹/ });
    expect(within(missingPriceDay).getByText("—").previousElementSibling?.textContent).toBe("۱۹");
    expect(guest.parentElement?.className).toContain("grid-cols-7");
    expect(screen.queryByText("موجود")).toBeNull();
    expect(screen.getByText("درخواست رزرو")).toBeTruthy();
    expect(screen.getByText("ناموجود")).toBeTruthy();
    expect(guest.getAttribute("aria-label")).toContain("نرخ ۳٬۰۰۰٬۰۰۰ تومان");
    expect(guest.getAttribute("aria-label")).not.toContain("موجود");
    expect(screen.queryByRole("heading", { name: "اتاق تست" })).toBeNull();
    expect(screen.queryByText("⚡")).toBeNull();
    expect(screen.queryByText("۲")).toBeNull();
    expect(dayNumber.className).toContain("text-muted-foreground");
    expect(price.className).toContain("text-muted-foreground");

    view.rerender(<RoomPricingCalendar rooms={[{ id: 7, name: "اتاق تست", days: [days[0]], onDaySelect: vi.fn() }]} startOffset={1} />);
    expect(screen.getByText("⚡")).toBeTruthy();
    expect(screen.getByText("۲/۳")).toBeTruthy();
    const operatorDay = screen.getByRole("button", { name: /۱۴۰۵\/۰۷\/۱۸/ });
    expect(screen.getByRole("heading", { name: "اتاق تست" })).toBeTruthy();
    expect(operatorDay.className).toContain("text-right");
    expect(within(operatorDay).getByText("۱۸").className).toContain("text-[11px]");
    expect(within(operatorDay).getByText("۳٬۰۰۰").className).toContain("text-[11px]");
  });
});
