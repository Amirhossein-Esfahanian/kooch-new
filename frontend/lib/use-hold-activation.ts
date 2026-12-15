"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEventHandler, KeyboardEvent, PointerEvent } from "react";

export function useHoldActivation(enabled: boolean, disabled: boolean, duration: number,
  onClick: MouseEventHandler<HTMLButtonElement> | undefined) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef<{ kind: "pointer" | "keyboard"; key: number | string } | null>(null);
  const armed = useRef(false);
  const pendingRef = useRef(false);
  const mounted = useRef(false);
  const current = useRef({ enabled, disabled, onClick });
  current.current = { enabled, disabled, onClick };
  const [holding, setHolding] = useState(false);
  const [pending, setPending] = useState(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    gesture.current = null;
    armed.current = false;
    if (mounted.current) setHolding(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      gesture.current = null;
      armed.current = false;
    };
  }, []);
  useEffect(() => { cancel(); }, [enabled, disabled, duration, cancel]);
  useEffect(() => {
    if (!enabled) return;
    const release = (event: globalThis.PointerEvent) => {
      if (gesture.current?.kind === "pointer" && gesture.current.key === event.pointerId) cancel();
    };
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener("blur", cancel);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [enabled, cancel]);

  function start(kind: "pointer" | "keyboard", key: number | string) {
    if (!current.current.enabled || current.current.disabled || pendingRef.current || gesture.current) return;
    gesture.current = { kind, key };
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!mounted.current || !gesture.current || current.current.disabled || !current.current.enabled || pendingRef.current) return;
      setHolding(false);
      armed.current = true;
      // Reuse a real button click so existing handlers and native form semantics remain intact.
      buttonRef.current?.click();
      armed.current = false;
    }, duration);
  }

  const click: MouseEventHandler<HTMLButtonElement> = event => {
    if (!armed.current || current.current.disabled || pendingRef.current) {
      event.preventDefault(); event.stopPropagation(); return;
    }
    armed.current = false;
    pendingRef.current = true; // Guard synchronous re-entry before React can render disabled.
    const settle = () => {
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    };
    try {
      const result: unknown = current.current.onClick?.(event);
      if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result && typeof result.then === "function") {
        if (mounted.current) setPending(true);
        // Callers own error presentation; both fulfillment and rejection release the UI guard.
        void Promise.resolve(result as PromiseLike<unknown>).then(settle, settle);
      } else settle();
    } catch (error) {
      event.preventDefault(); settle(); throw error;
    }
  };

  return {
    buttonRef, holding, pending, cancel, click,
    pointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button === 0 && event.isPrimary !== false) start("pointer", event.pointerId);
    },
    pointerEnd(event: PointerEvent<HTMLButtonElement>) {
      if (gesture.current?.kind === "pointer" && gesture.current.key === event.pointerId) cancel();
    },
    pointerLeave() { if (gesture.current?.kind === "pointer") cancel(); },
    keyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat) start("keyboard", event.key);
      } else if (event.key === "Escape") cancel();
    },
    keyUp(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key === " " || event.key === "Enter") event.preventDefault();
      if (gesture.current?.kind === "keyboard" && gesture.current.key === event.key) cancel();
    },
  };
}
