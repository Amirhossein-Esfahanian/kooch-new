import { createRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { KoochButton } from "@/components/KoochButton";

class TestPointerEvent extends MouseEvent {
  pointerId: number;
  isPrimary: boolean;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init); this.pointerId = init.pointerId ?? 1;
    this.isPrimary = init.isPrimary ?? true; this.pointerType = init.pointerType ?? "mouse";
  }
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("PointerEvent", TestPointerEvent); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const down = (button: HTMLElement, pointerType = "mouse") => fireEvent.pointerDown(button, { button: 0, pointerId: 1, pointerType });

describe("KoochButton hold activation", () => {
  it.each(["mouse", "touch"])("activates exactly once after the default duration with %s and suppresses follow-up clicks", pointerType => {
    const onClick = vi.fn(); render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" });
    fireEvent.click(button); expect(onClick).not.toHaveBeenCalled();
    down(button, pointerType); advance(2999); expect(onClick).not.toHaveBeenCalled();
    advance(1); expect(onClick).toHaveBeenCalledTimes(1);
    advance(5000); down(button, pointerType); advance(3000); expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(button, { pointerId: 1 }); fireEvent.click(button); expect(onClick).toHaveBeenCalledTimes(1);
    down(button, pointerType); advance(3000); expect(onClick).toHaveBeenCalledTimes(2);
  });

  it.each(["release", "leave", "cancel", "blur", "window blur", "outside release"])("cancels and fully resets on %s", reason => {
    const onClick = vi.fn(); render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" }); down(button); advance(2000);
    if (reason === "release") fireEvent.pointerUp(button, { pointerId: 1 });
    if (reason === "leave") fireEvent.pointerLeave(button, { pointerId: 1 });
    if (reason === "cancel") fireEvent.pointerCancel(button, { pointerId: 1 });
    if (reason === "blur") fireEvent.blur(button);
    if (reason === "window blur") fireEvent(window, new Event("blur"));
    if (reason === "outside release") fireEvent.pointerUp(window, { pointerId: 1 });
    advance(3000); expect(onClick).not.toHaveBeenCalled(); expect(button.getAttribute("data-hold-state")).toBe("idle");
    down(button); advance(3000); expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("supports configured duration and cancels when duration, mode or disabled state changes", () => {
    const onClick = vi.fn(); const view = render(<KoochButton activationMode="hold" holdDuration={500} onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" }); down(button); advance(499); expect(onClick).not.toHaveBeenCalled();
    advance(1); expect(onClick).toHaveBeenCalledTimes(1); fireEvent.pointerUp(button, { pointerId: 1 });
    down(button); advance(200); view.rerender(<KoochButton activationMode="hold" holdDuration={1000} disabled onClick={onClick}>اجرا</KoochButton>);
    advance(2000); expect(onClick).toHaveBeenCalledTimes(1);
    view.rerender(<KoochButton activationMode="hold" holdDuration={1000} onClick={onClick}>اجرا</KoochButton>);
    down(button); advance(200); view.rerender(<KoochButton onClick={onClick}>اجرا</KoochButton>);
    advance(2000); expect(onClick).toHaveBeenCalledTimes(1); fireEvent.click(button); expect(onClick).toHaveBeenCalledTimes(2);
  });

  it.each(["Enter", " "])("supports keyboard %s without repeats or premature native activation", key => {
    const onClick = vi.fn(); render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" }); button.focus();
    fireEvent.keyDown(button, { key }); advance(1000); fireEvent.keyUp(button, { key }); advance(3000);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key }); advance(2000); fireEvent.keyDown(button, { key, repeat: true }); advance(1000);
    expect(onClick).toHaveBeenCalledTimes(1); fireEvent.keyUp(button, { key }); fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("retains pending loading, custom icons/text and guards duplicate activation until fulfillment", async () => {
    let resolve!: () => void;
    const onClick = vi.fn(() => new Promise<void>(done => { resolve = done; }));
    render(<KoochButton activationMode="hold" onClick={onClick} icon={<i data-testid="main" />}
      holdingIcon={<i data-testid="holding" />} loadingIcon={<i data-testid="loading" />} loadingText="در حال اجرا">اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" }); expect(screen.getByTestId("main")).toBeTruthy();
    down(button); expect(screen.getByTestId("holding")).toBeTruthy(); advance(3000);
    expect(button.hasAttribute("disabled")).toBe(true); expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: "در حال اجرا" })).toBe(button); expect(screen.getByTestId("loading")).toBeTruthy();
    fireEvent.pointerUp(button, { pointerId: 1 }); down(button); fireEvent.click(button); advance(5000); expect(onClick).toHaveBeenCalledTimes(1);
    await act(async () => { resolve(); });
    expect(button.hasAttribute("disabled")).toBe(false); expect(button.getAttribute("data-hold-state")).toBe("idle");
    down(button); advance(3000); expect(onClick).toHaveBeenCalledTimes(2);
    await act(async () => { resolve(); });
  });

  it("resets after rejected async execution without retrying and supports the existing loading prop", async () => {
    const onClick = vi.fn().mockRejectedValue(new Error("Synthetic failure"));
    const view = render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" }); down(button); advance(3000);
    expect(button.querySelector(".animate-spin")).toBeTruthy(); await act(async () => {});
    expect(button.hasAttribute("disabled")).toBe(false); expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(button, { pointerId: 1 }); down(button); advance(1000);
    view.rerender(<KoochButton activationMode="hold" loading onClick={onClick}>اجرا</KoochButton>);
    advance(3000); expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ignores secondary pointers, non-primary buttons and prevented/composing keyboard gestures", () => {
    const onClick = vi.fn(); render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" });
    fireEvent.pointerDown(button, { button: 2, pointerId: 1 }); advance(3000);
    fireEvent.pointerDown(button, { button: 0, pointerId: 2, isPrimary: false }); advance(3000);
    fireEvent.keyDown(button, { key: "Enter", isComposing: true }); advance(3000);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("cleans up active timers and async settlement safely on unmount", async () => {
    const onClick = vi.fn(); const view = render(<KoochButton activationMode="hold" onClick={onClick}>اجرا</KoochButton>);
    down(screen.getByRole("button")); advance(1000); view.unmount(); advance(4000); expect(onClick).not.toHaveBeenCalled();
    let resolve!: () => void;
    const pending = render(<KoochButton activationMode="hold" onClick={() => new Promise<void>(done => { resolve = done; })}>اجرا</KoochButton>);
    down(screen.getByRole("button")); advance(3000); pending.unmount(); await act(async () => resolve());
  });

  it("preserves normal click, form prevention, refs and consumer event handlers", () => {
    const ref = createRef<HTMLButtonElement>(); const onClick = vi.fn(event => event.preventDefault()); const submit = vi.fn(event => event.preventDefault());
    const events = vi.fn();
    render(<form onSubmit={submit}><KoochButton ref={ref} type="submit" activationMode="hold" onClick={onClick} onPointerDown={events}>اجرا</KoochButton></form>);
    const button = screen.getByRole("button"); expect(ref.current).toBe(button);
    fireEvent.click(button); expect(submit).not.toHaveBeenCalled(); down(button); advance(3000);
    expect(onClick).toHaveBeenCalledTimes(1); expect(events).toHaveBeenCalledTimes(1); expect(submit).not.toHaveBeenCalled();
  });

  it("uses logical fill direction, semantic color and fixed label/icon slots with reduced motion", () => {
    render(<KoochButton activationMode="hold" progressDirection="end-to-start" progressColor="var(--theme-warning)" iconPosition="end" loadingText="متن بلندتر">اجرا</KoochButton>);
    const button = screen.getByRole("button", { name: "اجرا" });
    expect(button.style.getPropertyValue("--kooch-hold-progress-color")).toBe("var(--theme-warning)");
    expect(button.getAttribute("data-progress-direction")).toBe("end-to-start");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    const css = readFileSync("components/KoochButton.module.css", "utf8");
    expect(css).toContain(":dir(rtl)"); expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("animation: none; transform: scaleX(1)");
    expect(css).toContain("var(--kooch-hold-progress-color, currentColor)");
    expect(css).toContain("visibility: hidden"); expect(css).toContain("grid-area: 1 / 1");
    expect(css).toContain("inline-size: 1rem");
  });
});
