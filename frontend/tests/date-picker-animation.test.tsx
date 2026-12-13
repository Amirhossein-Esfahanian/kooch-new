import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { KoochDialog } from "@/components/KoochDialog";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
let reduced = false;
let anchor = { top: 100, bottom: 140, left: 200, right: 400, width: 200, height: 40 };
beforeEach(() => {
  reduced = false; anchor = { top: 100, bottom: 140, left: 200, right: 400, width: 200, height: 40 };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query.includes("reduced-motion") && reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.dateEndpoint) return { ...anchor, left: this.dataset.dateEndpoint === "endDate" ? 200 : 300, width: 100 } as DOMRect;
    return (this.id === "date" || this.id === "date-end" ? anchor : { top: 0, left: 0, width: 300, height: 260, bottom: 260, right: 300 }) as DOMRect;
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup(mode: "single" | "range" = "single", animation: "none" | "anchored" = "anchored", immediate = false, combined = false, nested = false) {
  const changed = vi.fn(); const parentClosed = vi.fn();
  const props = { id: "date", calendarType: "gregorian" as const, popupAnimation: animation, onChange: changed, portal: nested ? "dialog" as const : true };
  const picker = mode === "single"
    ? <KoochDatePicker {...props} mode="single" value="2030-08-20" autoConfirmOnSelect={immediate} showMonthYearSelectors="inline" />
    : <KoochDatePicker {...props} mode="range" combinedField={combined} independentEndpoints rangeClickBehavior="restartRange"
        value={{ startDate: "2030-08-20", endDate: "2030-08-24" }} autoCommit={immediate} />;
  const { unmount } = render(<><button type="button">بیرون</button>{nested ? <KoochDialog open onOpenChange={parentClosed} title="فرم والد">{picker}</KoochDialog> : picker}</>);
  const trigger = document.getElementById("date")!;
  fireEvent.click(trigger);
  return { changed, parentClosed, trigger, unmount, popup: () => document.getElementById("date-popup")! };
}
const day = (date: string) => document.querySelector<HTMLButtonElement>(`[data-calendar-date="${date}"]`)!;
function expectExit(view: ReturnType<typeof setup>) {
  expect(view.trigger.getAttribute("aria-expanded")).toBe("false");
  expect(view.popup().getAttribute("data-popup-state")).toBe("closing");
  expect(view.popup().hasAttribute("inert")).toBe(true);
  expect(view.popup().getAttribute("aria-hidden")).toBe("true");
  expect(view.popup().style.pointerEvents).toBe("none");
  for (const control of view.popup().querySelectorAll<HTMLButtonElement>("button")) {
    expect(control.disabled).toBe(true); expect(control.tabIndex).toBe(-1);
  }
  act(() => vi.advanceTimersByTime(159)); expect(view.popup()).toBeTruthy();
  act(() => vi.advanceTimersByTime(1)); expect(view.popup()).toBeNull();
}
it.each(["single", "range"] as const)("keeps default %s popup removal immediate", mode => {
  const view = setup(mode, "none");
  expect(view.popup().getAttribute("data-popup-animation")).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" }); expect(view.popup()).toBeNull();
});
it.each(["single", "range"] as const)("commits %s immediately and disables the exiting paint without duplicate changes", mode => {
  const view = setup(mode, "anchored", true);
  expect(view.popup().getAttribute("data-popup-animation")).toBe("anchored");
  fireEvent.click(day("2030-08-21"));
  if (mode === "range") { expect(view.changed).not.toHaveBeenCalled(); fireEvent.click(day("2030-08-23")); }
  expect(view.changed).toHaveBeenCalledTimes(1);
  fireEvent.click(day("2030-08-22")); fireEvent.keyDown(day("2030-08-22"), { key: "Enter" });
  expect(view.changed).toHaveBeenCalledTimes(1); expectExit(view);
});
it.each(["single", "range"] as const)("preserves explicit %s confirmation", mode => {
  const view = setup(mode);
  fireEvent.click(day("2030-08-21"));
  if (mode === "range") fireEvent.click(day("2030-08-23"));
  expect(view.changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.changed).toHaveBeenCalledTimes(1); expectExit(view);
});
it.each([
  ["single", "cancel"], ["single", "outside"], ["single", "escape"], ["single", "toggle"],
  ["range", "cancel"], ["range", "outside"], ["range", "escape"], ["range", "toggle"],
] as const)("animates %s %s dismissal without committing", (mode, path) => {
  const view = setup(mode);
  if (path === "cancel") fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  if (path === "outside") { const other = screen.getByRole("button", { name: "بیرون" }); fireEvent.pointerDown(other); other.focus(); expect(document.activeElement).toBe(other); }
  if (path === "escape") fireEvent.keyDown(document, { key: "Escape" });
  if (path === "toggle") fireEvent.click(view.trigger);
  expect(view.changed).not.toHaveBeenCalled(); expectExit(view);
});
it("keeps reopened controls usable and cancels pending exit cleanup", async () => {
  const view = setup(); fireEvent.keyDown(document, { key: "Escape" });
  act(() => vi.advanceTimersByTime(80)); fireEvent.click(view.trigger);
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
  expect(view.popup().contains(document.activeElement)).toBe(true);
  act(() => vi.advanceTimersByTime(200));
  expect(view.popup().hasAttribute("inert")).toBe(false); expect(day("2030-08-21").disabled).toBe(false);
  fireEvent.click(day("2030-08-21")); fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.changed).toHaveBeenCalledExactlyOnceWith("2030-08-21");
});
it("skips animation and exit retention for reduced motion", () => {
  reduced = true; const view = setup();
  expect(view.popup().getAttribute("data-popup-animation")).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" }); expect(view.popup()).toBeNull();
});
it("cleans pending exit callbacks on unmount", () => {
  const scheduled = vi.spyOn(window, "setTimeout");
  const cleared = vi.spyOn(window, "clearTimeout");
  const view = setup(); fireEvent.keyDown(document, { key: "Escape" });
  const index = scheduled.mock.calls.findIndex(call => call[1] === 160);
  expect(index).toBeGreaterThanOrEqual(0);
  const exitTimer = scheduled.mock.results[index].value;
  view.unmount(); expect(cleared).toHaveBeenCalledWith(exitTimer);
});
it.each(["single", "range"] as const)("keeps explicit %s manual Enter separate from trigger-toggle dismissal", mode => {
  const changed = vi.fn();
  const shared = { id: "manual", manualInput: true, calendarType: "gregorian" as const, popupAnimation: "anchored" as const, onChange: changed };
  render(mode === "single"
    ? <KoochDatePicker {...shared} mode="single" value="2030-08-20" />
    : <KoochDatePicker {...shared} mode="range" independentEndpoints value={{ startDate: "2030-08-20", endDate: "2030-08-24" }} />);
  const input = document.getElementById(mode === "single" ? "manual" : "manual-end")!;
  const trigger = document.getElementById(mode === "single" ? "manual-calendar" : "manual-end-calendar")!;
  fireEvent.click(trigger);
  fireEvent.change(input, { target: { value: mode === "single" ? "2030/08/21" : "2030/08/25" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith(mode === "single" ? "2030-08-21" : { startDate: "2030-08-20", endDate: "2030-08-25" });
});
it.each([false, true])("derives origin from clamped viewport placement above=%s", above => {
  if (above) anchor = { ...anchor, top: 500, bottom: 540, left: -100, right: 100 };
  const view = setup();
  expect(view.popup().getAttribute("data-popup-placement")).toBe(above ? "above" : "below");
  expect(view.popup().style.transformOrigin).toBe(above ? "0px 260px" : "200px 0px");
});
it("keeps viewport placement stable when the animated bounding rectangle scales", () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(260);
  const view = setup(); const left = view.popup().style.left;
  vi.spyOn(view.popup(), "getBoundingClientRect").mockReturnValue({ width: 258, height: 224 } as DOMRect);
  fireEvent.resize(window);
  expect(view.popup().style.left).toBe(left);
  expect(view.popup().style.transformOrigin).toBe("200px 0px");
});
it("retains the native top-layer popup until exit completes without hide/show on logical close", () => {
  const show = vi.fn(); const hide = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: show });
  Object.defineProperty(HTMLElement.prototype, "hidePopover", { configurable: true, value: hide });
  try {
    const view = setup("single", "anchored", false, false, true);
    expect(view.popup().getAttribute("popover")).toBe("manual");
    expect(show).toHaveBeenCalled();
    const shows = show.mock.calls.length; const hides = hide.mock.calls.length;
    fireEvent.keyDown(document, { key: "Escape" });
    expect(view.popup()).toBeTruthy(); expect(show).toHaveBeenCalledTimes(shows); expect(hide).toHaveBeenCalledTimes(hides);
    act(() => vi.advanceTimersByTime(160)); expect(view.popup()).toBeNull();
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover"); Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
  }
});
it("anchors combined checkout animation to the actual clicked field", () => {
  const view = setup("range", "anchored", false, true);
  fireEvent.click(view.trigger); act(() => vi.advanceTimersByTime(160));
  fireEvent.click(document.querySelector('[data-date-endpoint="endDate"]')!);
  expect(view.popup().style.transformOrigin).toBe("150px 0px");
});
it("closes the internal panel first, then exits without closing its parent or delaying focus", async () => {
  // Dialog portals mount in an effect; render() flushes them before setup's trigger query.
  const view = setup("single", "anchored", false, false, true);
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(view.trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(document, { key: "Escape" });
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
  expect(document.activeElement).toBe(view.trigger); expect(view.parentClosed).not.toHaveBeenCalled();
  expectExit(view);
});
it("keeps animation timing/paint styles shared and homepage-only activation explicit", () => {
  const css = postcss.parse(readFileSync("components/KoochDatePicker.module.css", "utf8"));
  expect(css.toString()).toContain("220ms cubic-bezier(0.2, 0.8, 0.2, 1)");
  expect(css.toString()).toContain("160ms cubic-bezier(0.4, 0, 0.8, 1)");
  expect(css.toString()).toContain("scale(0.86)");
  const reducedRule = css.nodes.find(node => node.type === "atrule" && node.params.includes("prefers-reduced-motion"));
  expect(reducedRule?.toString()).toContain("animation: none");
  expect(readFileSync("app/page.tsx", "utf8")).toContain('popupAnimation="anchored"');
  expect(readFileSync("app/properties/page.tsx", "utf8")).not.toContain('popupAnimation="anchored"');
});
