import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { KoochDialog } from "@/components/KoochDialog";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
let anchor = { top: 100, left: 200, bottom: 140, right: 400, width: 200, height: 40 };
let height = 260;
let resize: ResizeObserverCallback;
beforeEach(() => {
  anchor = { top: 100, left: 200, bottom: 140, right: 400, width: 200, height: 40 }; height = 260;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return (this.id === "date" || this.id === "date-end" ? anchor : { top: 0, left: 0, right: 300, bottom: height, width: 300, height }) as DOMRect;
  });
  vi.stubGlobal("ResizeObserver", class { constructor(callback: ResizeObserverCallback) { resize = callback; } observe() {} disconnect() {} });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) { return this.parentElement; });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function nativePopover(throws = false) {
  const show = vi.fn(() => { if (throws) throw new DOMException("unsupported", "NotSupportedError"); });
  Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: show });
  Object.defineProperty(HTMLElement.prototype, "hidePopover", { configurable: true, value: vi.fn() });
  return show;
}
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
});
async function open(mode: "single" | "range" = "single", portal: boolean | "dialog" = true, modal = false, immediate = false) {
  const changed = vi.fn();
  function Host() {
    const [parent, setParent] = useState(true);
    const picker = mode === "single"
      ? <KoochDatePicker id="date" mode="single" size="compact" portal={portal} autoConfirmOnSelect={immediate} value="2026-12-11" onChange={changed} />
      : <KoochDatePicker id="date" mode="range" portal={portal} openOnDialog={modal} value={{ startDate: null, endDate: null }} onChange={changed} />;
    return <><KoochDialog open={parent} onOpenChange={setParent} title="فرم والد">
      {picker}<button>کنترل دیگر</button>
    </KoochDialog></>;
  }
  const view = render(<Host />);
  const trigger = await waitFor(() => { const node = document.getElementById("date")!; expect(node).toBeTruthy(); return node; });
  trigger.focus(); fireEvent.click(trigger);
  const popup = await waitFor(() => { const node = document.getElementById("date-popup")!; expect(node).toBeTruthy(); return node; });
  if (!modal) await waitFor(() => expect(popup.style.visibility).toBe("visible"));
  return { ...view, trigger, popup, changed };
}

it("flips above and clamps to the viewport with an internally scrollable height", async () => {
  anchor = { ...anchor, top: 500, bottom: 540, left: -100, right: 100 };
  const { popup } = await open();
  expect(popup.style.top).toBe("232px");
  expect(popup.style.left).toBe("16px");
  expect(popup.style.maxHeight).toBe("360px");
  expect(popup.style.overflowY).toBe("auto");
});

it("tracks scroll, resize, content resize and layout-only anchor movement", async () => {
  const { popup } = await open();
  expect(popup.style.top).toBe("148px");
  anchor = { ...anchor, right: 700 };
  fireEvent.scroll(window);
  expect(popup.style.left).toBe("400px");
  anchor = { ...anchor, top: 450, bottom: 490 };
  act(() => resize([], {} as ResizeObserver));
  expect(popup.style.top).toBe("182px");
  height = 350;
  act(() => resize([], {} as ResizeObserver));
  expect(popup.style.top).toBe("92px");
  anchor = { ...anchor, right: 600 };
  await waitFor(() => expect(popup.style.left).toBe("300px"));
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 400 });
  fireEvent.resize(window);
  expect(popup.style.left).toBe("84px");
});

it("flips after content expansion only when the opposite side can fit it", async () => {
  anchor = { ...anchor, top: 350, bottom: 390 }; height = 100;
  const { popup } = await open();
  expect(popup.style.top).toBe("398px");
  height = 300;
  act(() => resize([], {} as ResizeObserver));
  expect(popup.style.top).toBe("42px");
});

it.each([
  ["single", false], ["single", true], ["range", false], ["range", true],
] as const)("uses the dialog-owned fallback for %s when native Popover is missing or throws (%s)", async (mode, throws) => {
  if (throws) nativePopover(true);
  const { popup } = await open(mode, "dialog");
  expect(popup.parentElement?.getAttribute("data-slot")).toBe("dialog-overlays");
  expect(popup.getAttribute("popover")).toBeNull();
  const parent = screen.getByRole("dialog", { name: "فرم والد" });
  expect(parent.getAttribute("aria-owns")).toBe(popup.parentElement!.id);
  const buttons = popup.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
  buttons[buttons.length - 1].focus();
  fireEvent.keyDown(buttons[buttons.length - 1], { key: "Tab" });
  expect(parent.contains(document.activeElement)).toBe(true);
});

it("keeps native dialog-aware popup inside the parent focus scope", async () => {
  const show = nativePopover();
  const { popup } = await open("single", "dialog");
  expect(show).toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "فرم والد" }).contains(popup)).toBe(true);
  expect(popup.getAttribute("popover")).toBe("manual");
});

it.each(["inline", "portal", "range", "modal"])("Escape closes only the active %s picker and restores origin focus", async kind => {
  const { popup, trigger, changed } = await open(kind === "range" || kind === "modal" ? "range" : "single", kind !== "inline", kind === "modal");
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
  popup.querySelector<HTMLButtonElement>("button")!.focus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  expect(screen.getByRole("dialog", { name: "فرم والد" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(changed).not.toHaveBeenCalled();
});

it.each(["single", "range"] as const)("outside dismissal of %s does not steal focus or commit", async mode => {
  const { changed, trigger } = await open(mode);
  fireEvent.click(document.querySelector('[data-calendar-date="2026-12-11"]') ?? document.querySelector("[data-calendar-date]")!);
  const other = screen.getByRole("button", { name: "کنترل دیگر" });
  fireEvent.pointerDown(other); other.focus(); fireEvent.click(other);
  await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  expect(document.activeElement).toBe(other);
  expect(changed).not.toHaveBeenCalled();
});

it.each(["confirm", "cancel"])("single %s restores trigger focus and preserves commit semantics", async action => {
  const { changed, trigger } = await open();
  fireEvent.click(document.querySelector('[data-calendar-date="2026-12-10"]')!);
  fireEvent.click(screen.getByRole("button", { name: action === "confirm" ? "تایید" : "انصراف" }));
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(changed.mock.calls).toEqual(action === "confirm" ? [["2026-12-10"]] : []);
});

it("returns focus after immediate single-date commit", async () => {
  const { changed, trigger } = await open("single", "dialog", false, true);
  fireEvent.click(document.querySelector('[data-calendar-date="2026-12-10"]')!);
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(changed.mock.calls).toEqual([["2026-12-10"]]);
});

it("restores the separate range end trigger rather than the start trigger", async () => {
  const { changed, popup } = await open("range", "dialog");
  fireEvent.keyDown(popup, { key: "Escape" });
  await waitFor(() => expect(document.getElementById("date")!.getAttribute("aria-expanded")).toBe("false"));
  const end = document.getElementById("date-end")!;
  end.focus(); fireEvent.click(end);
  await waitFor(() => expect(document.getElementById("date-popup")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  await waitFor(() => expect(document.activeElement).toBe(end));
  expect(changed).not.toHaveBeenCalled();
});
