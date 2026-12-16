import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CalendarDisplayModeSelector } from "@/components/CalendarDisplayModeSelector";
import { KoochSwitch } from "@/components/KoochSwitch";

it("keeps the original pricing selector icons, dimensions and active/inactive presentation", () => {
  const change = vi.fn();
  const view = render(<CalendarDisplayModeSelector value="default" onChange={change} label="نوع نمایش قیمت" />);
  const group = screen.getByRole("group", { name: "نوع نمایش قیمت" });
  expect(group.className).toBe("inline-flex rounded-lg border border-border bg-muted p-1");
  const buttons = within(group).getAllByRole("button");
  const assets = ["default.svg", "table-2.svg", "calendar-2.svg"];
  buttons.forEach((button, index) => {
    expect(button.className).toContain("grid size-9 place-items-center rounded-lg");
    expect(button.firstElementChild?.className).toBe("size-5 bg-current");
    expect(button.firstElementChild?.getAttribute("style")).toContain(assets[index]);
  });
  expect(buttons[0].className).toContain("bg-primary text-primary-foreground shadow-sm");
  expect(buttons[1].className).toContain("text-muted-foreground hover:bg-background hover:text-foreground");
  fireEvent.click(buttons[0]); expect(change).not.toHaveBeenCalled();
  fireEvent.click(buttons[1]); expect(change).toHaveBeenCalledExactlyOnceWith("table");
  view.rerender(<CalendarDisplayModeSelector value="table" onChange={change} label="نوع نمایش قیمت" disabled />);
  fireEvent.click(buttons[2]); expect(change).toHaveBeenCalledTimes(1);
});

it("supports named, unique, keyboard-native and disabled shared switches", () => {
  const change = vi.fn();
  render(<><KoochSwitch label="نمایش رزروها" defaultChecked onChange={change} />
    <KoochSwitch label="گزینه غیرفعال" disabled /></>);
  const first = screen.getByRole("switch", { name: "نمایش رزروها" }) as HTMLInputElement;
  const second = screen.getByRole("switch", { name: "گزینه غیرفعال" }) as HTMLInputElement;
  expect(first.checked).toBe(true); expect(first.id).not.toBe(second.id);
  fireEvent.click(screen.getByText("نمایش رزروها")); expect(first.checked).toBe(false); expect(change).toHaveBeenCalledTimes(1);
  expect(second.disabled).toBe(true);
  const css = readFileSync("components/KoochSwitch.module.css", "utf8");
  expect(css).toContain(".input:checked + .track { background: var(--primary)");
  expect(css).toContain(".thumb:dir(rtl) { transform: translateX(-1rem)");
  expect(css).toContain(".input:focus-visible + .track");
  expect(css).toContain("prefers-reduced-motion: reduce");
});
