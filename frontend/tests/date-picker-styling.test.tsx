import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss, { type Root } from "postcss";
import tailwind from "tailwindcss";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import config from "../tailwind.config";
import { KoochDatePicker, type KoochSingleDatePickerProps } from "@/components/KoochDatePicker";
import type { HolidayCalendarDay } from "@/lib/holiday-calendar";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";

const mocks = vi.hoisted(() => ({ holidayByDate: new Map<string, HolidayCalendarDay>() }));
vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => mocks }));
const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const globals = postcss.parse(read("app/globals.css"));
const scoped = postcss.parse(read("components/KoochDatePicker.module.css"));
let generated: Root;
beforeAll(async () => {
  // Compile real project utilities, bounded to the affected component sources; not a Next build.
  generated = (await postcss([tailwind({ ...config, content: [
    "components/SharedSingleDatePicker.tsx", "components/SharedDateRangePicker.tsx", "components/HolidayCalendarDayContent.tsx",
  ].map(file => ({ raw: read(file), extension: "tsx" })) })]).process("@tailwind utilities;", { from: undefined })).root;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 10, 12));
  mocks.holidayByDate.clear();
  for (const date of ["2026-03-10", "2026-03-12", "2026-03-14"]) mocks.holidayByDate.set(date, {
    date, solarYear: 1405, solarMonth: 1, solarDay: 1, isHoliday: true, isOfficialHoliday: true, isWeeklyHoliday: false, occasionTitles: ["مناسبت"],
  });
});
afterEach(() => vi.useRealTimers());

function declaration(root: Root, selector: string, property: string) {
  let value: string | undefined;
  root.walkRules(rule => { if (rule.selector === selector) rule.walkDecls(property, decl => { value = decl.value; }); });
  expect(value, `${selector} ${property}`).toBeDefined();
  return value!;
}
function utility(name: string, property: string, pseudo = "") {
  return declaration(generated, `.${name.replace(/([^a-zA-Z0-9_-])/g, "\\$1")}${pseudo}`, property);
}
function tokens(dark: boolean) {
  const result = new Map<string, string>();
  globals.walkRules(rule => {
    if (rule.selector === ":root" || (dark && rule.selectors.includes(".dark")))
      rule.walkDecls(/^--/, decl => { result.set(decl.prop, decl.value); });
  });
  return (value: string): string => {
    let output = value;
    for (let depth = 0; output.includes("var(") && depth < 10; depth++) output = output.replace(/var\((--[\w-]+)\)/g, (_, key: string) => {
      expect(result.has(key), key).toBe(true); return result.get(key)!;
    });
    expect(output).not.toContain("var(");
    return output;
  };
}
function day(iso: string) { return document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`)!; }
it.each([false, true])("uses integrated controls and compact independent month/year grids with real tokens dark=%s", dark => {
  expect(declaration(scoped, ".monthYearPanel", "grid-template-columns")).toBe("minmax(calc(3 * var(--date-option-height) + 8px), 2fr) minmax(0, 3fr)");
  expect(declaration(scoped, ".monthGrid", "grid-template-columns")).toBe("repeat(3, minmax(0, 1fr))");
  expect(declaration(scoped, ".yearGrid", "overflow-y")).toBe("auto");
  expect(declaration(scoped, ".integratedSingleField .calendarTrigger", "inset-inline-start")).toBe("0");
  expect(declaration(scoped, ".integratedSingleField .clearControl", "inset-inline-end")).toBe("0");
  expect(tokens(dark)(declaration(scoped, ".integratedSingleField .clearControl", "color"))).toBe(tokens(dark)("color-mix(in srgb, var(--theme-danger) 70%, var(--muted-foreground))"));
  expect(declaration(scoped, ".integratedSingleField .calendarTrigger:disabled,\n.integratedSingleField .clearControl:disabled", "color")).toBe("var(--muted-foreground)");
  expect(declaration(scoped, '.integratedSingleField[data-clearable="true"] .integratedInput', "padding-inline-end")).toBe("44px");
});
it.each([false, true])("keeps integrated action paint inset and icons semantic on hover/focus dark=%s", dark => {
  const resolveToken = tokens(dark);
  for (const [control, tone] of [["calendarTrigger", "primary"], ["clearControl", "danger"]]) {
    const active = `.integratedSingleField .${control}:is(:hover, :focus-visible):not(:disabled)`;
    expect(resolveToken(declaration(scoped, active, "color"))).toBe(resolveToken(`var(--theme-${tone})`));
    expect(declaration(scoped, active, "background")).toBe("transparent");
    expect(resolveToken(declaration(scoped, `${active}::before`, "background"))).toBe(resolveToken(`var(--theme-${tone}-soft)`));
  }
  const actions = ".integratedSingleField .calendarTrigger,\n.integratedSingleField .clearControl";
  expect(declaration(scoped, actions, "inline-size")).toBe("44px");
  expect(declaration(scoped, actions, "block-size")).toBe("100%");
  expect(declaration(scoped, ".integratedSingleField .calendarTrigger::before,\n.integratedSingleField .clearControl::before", "inset")).toBe("4px");
  expect(declaration(scoped, ".integratedSingleField .calendarTrigger::before,\n.integratedSingleField .clearControl::before", "pointer-events")).toBe("none");
  expect(declaration(scoped, '.integratedSingleField .calendarTrigger > [aria-hidden="true"],\n.integratedSingleField .clearControl > [aria-hidden="true"]', "color")).toBe("inherit");
  const focus = ".integratedSingleField .calendarTrigger:focus-visible,\n.integratedSingleField .clearControl:focus-visible";
  expect(resolveToken(declaration(scoped, focus, "outline"))).toBe(resolveToken("2px solid var(--ring)"));
  expect(declaration(scoped, focus, "outline-offset")).toBe("-4px");
  expect(declaration(scoped, focus, "box-shadow")).toBe("none");
});
it.each(["jalali", "gregorian"] as const)("separates adjacent same-row endpoints without changing %s click targets", calendarType => {
  const onChange = vi.fn();
  const props = { id: "adjacent", calendarType, value: { startDate: "2030-08-20", endDate: "2030-08-21" }, onChange };
  const view = render(<KoochCompactDateRangePicker {...props} daySpacing="compact" />);
  fireEvent.click(document.getElementById("adjacent")!);
  for (const [iso, endpoint] of [["2030-08-20", "start"], ["2030-08-21", "end"]]) {
    expect(day(iso).parentElement?.getAttribute("data-adjacent-endpoint")).toBe(endpoint);
    expect(day(iso).className).toContain("h-10 w-full rounded-[4px]");
    expect(day(iso).getAttribute("aria-pressed")).toBe("true");
  }
  view.rerender(<KoochCompactDateRangePicker {...props} daySpacing="comfortable" />);
  expect(document.querySelectorAll("[data-adjacent-endpoint]")).toHaveLength(2);
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  ["gregorian", "2030-08-23", "2030-08-24"], // Friday to Saturday: separate rows.
  ["jalali", "2030-08-23", "2030-08-24"],
  ["gregorian", "2030-08-31", "2030-09-01"], // Separate month panels.
  ["jalali", "2026-04-20", "2026-04-21"],
  ["gregorian", "2030-08-20", "2030-08-23"], // Interior dates stay continuous.
  ["jalali", "2030-08-20", "2030-08-23"],
  ["gregorian", "2030-08-20", "2030-08-20"],
] as const)("does not inset already separated or non-adjacent %s endpoints %s/%s", (calendarType, startDate, endDate) => {
  render(<KoochDatePicker mode="range" id="boundaries" calendarType={calendarType} visibleMonthCount={2}
    value={{ startDate, endDate }} onChange={vi.fn()} />);
  fireEvent.click(document.getElementById("boundaries")!);
  expect(document.querySelectorAll("[data-adjacent-endpoint]")).toHaveLength(0);
  if (endDate === "2030-08-23") {
    expect(day("2030-08-21").parentElement?.className).toContain("bg-[var(--theme-primary-soft)]");
    expect(day("2030-08-22").getAttribute("aria-pressed")).toBe("true");
  }
});

it.each([false, true])("uses a 4px background-only seam with unchanged theme color in dark=%s", dark => {
  const endpoint = '.calendar :global([data-adjacent-endpoint] > button)';
  expect(declaration(scoped, endpoint, "background-color")).toBe("transparent");
  expect(declaration(scoped, `${endpoint}::before`, "border-radius")).toBe("inherit");
  expect(declaration(scoped, `${endpoint}::before`, "pointer-events")).toBe("none");
  expect(tokens(dark)(declaration(scoped, `${endpoint}::before`, "background-color"))).toBe(dark ? "#60a5fa" : "#2563eb");
  expect(declaration(scoped, '.calendar :global([data-adjacent-endpoint="start"] > button)::before', "inset-inline-end")).toBe("2px");
  expect(declaration(scoped, '.calendar :global([data-adjacent-endpoint="end"] > button)::before', "inset-inline-start")).toBe("2px");
  expect(declaration(scoped, ".weekColumns", "column-gap")).toBe("0");
  scoped.walkRules(rule => {
    if (rule.selector.includes("data-adjacent-endpoint")) rule.walkDecls(decl => {
      expect(["width", "height", "padding", "margin", "transform", "gap"]).not.toContain(decl.prop);
    });
  });
});
it("keeps titles on full-width month columns and comfortable spacing opt-in", () => {
  expect(declaration(scoped, ".monthNavigation", "position")).toBe("relative");
  expect(declaration(scoped, '.monthNavigation > :global([data-picker-nav])', "position")).toBe("absolute");
  expect(declaration(scoped, '.monthNavigation > :global([data-picker-nav])', "inset-block-start")).toBe("calc(var(--date-month-header-height) / 2)");
  expect(declaration(scoped, '.monthNavigation > :global([data-navigation-side="previous"])', "inset-inline-start")).toBe("0");
  expect(declaration(scoped, '.monthNavigation > :global([data-navigation-side="next"])', "inset-inline-end")).toBe("0");
  expect(declaration(scoped, ".monthHeading", "inline-size")).toBe("100%");
  expect(declaration(scoped, ".monthHeading", "place-items")).toBe("center");
  expect(declaration(scoped, ".monthHeading", "text-align")).toBe("center");
  expect(declaration(scoped, ".monthHeading", "padding-inline")).toBe("2.75rem");
  expect(declaration(scoped, ".weekColumns", "grid-template-columns")).toBe("repeat(7, minmax(0, 1fr))");
  expect(declaration(scoped, ".weekColumns", "column-gap")).toBe("0");
  expect(declaration(scoped, '.calendar[data-calendar-day-spacing="comfortable"] :global([data-calendar-cell]),\n.calendar[data-calendar-day-spacing="comfortable"] :global([data-calendar-date])', "height")).toBe("44px");
  expect(read("app/page.tsx")).toContain('rangeClickBehavior="restartRange"');
  expect(read("app/properties/page.tsx")).not.toContain('rangeClickBehavior="restartRange"');
});
function openSingle(props: Partial<KoochSingleDatePickerProps> = {}) {
  render(<KoochDatePicker mode="single" id="date" calendarType="gregorian" value="2026-03-10" onChange={vi.fn()} {...props} />);
  fireEvent.click(document.getElementById("date")!);
  return document.getElementById("date-popup")!;
}

it.each([false, true])("resolves actual generated surface, day and footer tokens in dark=%s", dark => {
  const resolveToken = tokens(dark);
  expect(resolveToken(declaration(scoped, ".weekdayRow", "border-block-end"))).toBe(`1px solid ${resolveToken("var(--border)")}`);
  const popup = openSingle({ disabledDates: ["2026-03-12"] });
  expect(popup.classList.contains("bg-popover")).toBe(true);
  expect(resolveToken(utility("bg-popover", "background-color"))).toBe(dark ? "#111720" : "#ffffff");
  expect(resolveToken(utility("text-foreground", "color"))).toBe(dark ? "#e5e7eb" : "#0f172a");
  expect(resolveToken(utility("border-border", "border-color"))).toBe(dark ? "rgb(255 255 255 / 0.1)" : "#e2e8f0");
  expect(day("2026-03-10").className).toContain("text-primary-foreground");
  expect(resolveToken(utility("bg-[var(--theme-primary)]", "background-color"))).toBe(dark ? "#60a5fa" : "#2563eb");
  expect(resolveToken(utility("text-primary-foreground", "color"))).toBe(dark ? "#08111f" : "#ffffff");
  expect(day("2026-03-12").disabled).toBe(true);
  expect(day("2026-03-12").className).toContain("text-muted-foreground");
  expect(resolveToken(utility("text-muted-foreground", "color"))).toBe(dark ? "#94a3b8" : "#64748b");
  expect(utility("opacity-40", "opacity")).toBe("0.4");
  expect(day("2026-03-14").className).toContain("text-destructive");
  expect(resolveToken(utility("text-destructive", "color"))).toBe(dark ? "#f87171" : "#dc2626");
  expect(resolveToken(utility("hover:bg-[var(--theme-danger-soft)]", "background-color", ":hover"))).toBe(dark ? "rgb(248 113 113 / 0.14)" : "#fef2f2");
  expect(day("2026-03-10").querySelector("[data-holiday-marker]")?.className).toContain("bg-primary-foreground");
  expect(resolveToken(utility("bg-primary-foreground", "background-color"))).toBe(dark ? "#08111f" : "#ffffff");
  expect(screen.getByRole("button", { name: "تایید" }).className).toContain("text-primary-foreground");
});

it("keeps today, range endpoints and interior distinct with generated semantic CSS", () => {
  render(<KoochDatePicker id="range" mode="range" calendarType="gregorian" value={{ startDate: "2026-03-11", endDate: "2026-03-15" }} onChange={vi.fn()} />);
  fireEvent.click(document.getElementById("range")!);
  expect(day("2026-03-10").className).toContain("border-[var(--theme-primary)]");
  expect(day("2026-03-11").className).toContain("bg-[var(--theme-primary)]");
  expect(day("2026-03-13").className).toContain("text-[var(--theme-primary-text)]");
  expect(day("2026-03-13").parentElement?.className).toContain("bg-[var(--theme-primary-soft)]");
  for (const dark of [false, true]) {
    const resolveToken = tokens(dark);
    expect(resolveToken(utility("border-[var(--theme-primary)]", "border-color"))).toBe(dark ? "#60a5fa" : "#2563eb");
    expect(resolveToken(utility("text-[var(--theme-primary-text)]", "color"))).toBe(dark ? "#bfdbfe" : "#1d4ed8");
    expect(resolveToken(utility("bg-[var(--theme-primary-soft)]", "background-color"))).toBe(dark ? "rgb(96 165 250 / 0.12)" : "#eff6ff");
  }
});

it.each(["single", "range"] as const)("keeps %s icons optional, supports shared calendar and preserves custom icons", mode => {
  const props = mode === "single"
    ? { mode, value: null, onChange: vi.fn() }
    : { mode, value: { startDate: null, endDate: null }, onChange: vi.fn() };
  const view = render(<KoochDatePicker {...props} />);
  expect(view.container.querySelector('[style*="calendar-2.svg"]')).toBeNull();
  view.rerender(<KoochDatePicker {...props} showCalendarIcon />);
  const icons = view.container.querySelectorAll('[style*="calendar-2.svg"]');
  expect(icons).toHaveLength(mode === "single" ? 1 : 2);
  for (const icon of icons) expect(icon.getAttribute("aria-hidden")).toBe("true");
  view.rerender(<KoochDatePicker {...props} showCalendarIcon triggerIcon={<span data-custom-icon="true" />} />);
  expect(view.container.querySelector('[style*="calendar-2.svg"]')).toBeNull();
  expect(view.container.querySelectorAll("[data-custom-icon]")).toHaveLength(mode === "single" ? 1 : 2);
});

it("matches compact form control sizing without overriding caller sizes or combined booking controls", () => {
  const view = render(<KoochDatePicker mode="range" value={{ startDate: null, endDate: null }} onChange={vi.fn()} size="compact" showFieldLabels={false} showCalendarIcon />);
  for (const button of view.container.querySelectorAll("button")) {
    expect(button.className).toContain("kooch-form-control");
    expect(button.className).toContain("min-h-10");
  }
  expect(utility("min-h-10", "min-height")).toBe("2.5rem");
  expect(utility("text-sm", "font-size")).toBe("0.875rem");
  view.rerender(<KoochDatePicker mode="single" value={null} onChange={vi.fn()} size="compact" />);
  expect(screen.getByRole("button").className).toContain("h-10");
  expect(utility("h-10", "height")).toBe("2.5rem");
  view.rerender(<KoochDatePicker mode="single" value={null} onChange={vi.fn()} size="compact" controlClassName="h-12 px-4" />);
  expect(screen.getByRole("button").className).toContain("h-12");
  expect(screen.getByRole("button").className).not.toContain("h-10");
  view.rerender(<KoochCompactDateRangePicker value={{ startDate: null, endDate: null }} onChange={vi.fn()} size="compact" showCalendarIcon />);
  const trigger = screen.getByRole("button");
  expect(trigger.getAttribute("data-field-size")).toBe("standard");
  expect(trigger.querySelector('[style*="calin.svg"]')).toBeTruthy();
  expect(trigger.querySelector('[style*="calout.svg"]')).toBeTruthy();
  expect(trigger.querySelector('[style*="calendar-2.svg"]')).toBeNull();
});

it("uses actual canonical focus/invalid styles, scoped touch sizing and reduced motion rules", () => {
  expect(declaration(globals, ".kooch-form-control", "border-radius")).toBe("var(--input-radius)");
  const focusRule = '.kooch-form-control:focus,\n.kooch-form-control:focus-visible,\n.kooch-form-control[data-control-active="true"]';
  expect(declaration(globals, focusRule, "box-shadow")).toBe("inset 0 0 0 1px var(--theme-primary)");
  expect(declaration(globals, '.kooch-form-control[aria-invalid="true"]', "border-color")).toBe("var(--destructive)");
  expect(declaration(scoped, ".calendar button:focus-visible,\n.calendar select:focus-visible", "outline")).toBe("2px solid var(--ring)");
  expect(declaration(scoped, ".calendar :global([data-picker-month-year])", "grid-template-columns")).toBe("minmax(0, 1.3fr) minmax(0, 1fr)");
  expect(declaration(scoped, ".calendar :global([data-picker-month-year]) select", "min-inline-size")).toBe("0");
  expect(declaration(scoped, ".calendar :global([data-picker-action-group]) button:disabled,\n.calendar :global([data-picker-today-action]):disabled", "opacity")).toBe("0.5");
  const touch = scoped.nodes.find(node => node.type === "atrule" && node.params.includes("pointer: coarse") && node.toString().includes("[data-calendar-cell]"));
  expect(touch?.toString()).toContain("height: 44px");
  expect(touch?.toString()).toContain("[data-calendar-cell]");
  expect(touch?.toString()).toContain("calc(100vw - 2rem)");
  const reduced = scoped.nodes.find(node => node.type === "atrule" && node.params === "(prefers-reduced-motion: reduce)");
  expect(reduced?.toString()).toContain("transition: none");
  for (const file of ["SharedSingleDatePicker.tsx", "SharedDateRangePicker.tsx"]) expect(read(`components/${file}`)).not.toMatch(/(?:bg-white|text-white|(?:text|border)-slate-\d)/);
});
