"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";

/** Local fallback covers a dialog's asynchronous portal mount before capture listeners register. */
export function handlePopoverEscape(event: ReactKeyboardEvent<HTMLElement>, dismiss: () => void) {
  if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
  event.preventDefault(); event.stopPropagation(); dismiss();
}

type AnchoredPopoverOptions = {
  /** Visual exit may remain mounted without dismissal/focus ownership. */
  interactive?: boolean;
  /** Animated paint must not feed its scaled bounds back into placement. */
  untransformedMeasurements?: boolean;
  animationAnchor?: () => DOMRect | undefined;
  portal?: boolean | "dialog";
  strategy?: "fixed" | "absolute";
  gap?: number;
  position?: boolean;
  maxHeight?: (viewportHeight: number) => number;
  dismissOnOutside?: boolean;
  onDismiss?: (reason: "escape" | "outside") => void;
  /** Return true when an inner navigation layer consumed Escape. */
  onEscape?: () => boolean;
};
const activePopovers: HTMLElement[] = [];

export function useAnchoredPopover(enabled: boolean,
  triggerRef: RefObject<HTMLButtonElement | null>, panelRef: RefObject<HTMLDivElement | null>,
  matchTriggerWidth = false, options: AnchoredPopoverOptions = {}) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const { portal, strategy = "fixed", gap = 12, position: shouldPosition = true } = options;
  const [nativeFailed, setNativeFailed] = useState(false);
  const supportsPopover = typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function" && typeof HTMLElement.prototype.hidePopover === "function";
  const nativePopover = shouldPosition && portal !== false && portal !== true && supportsPopover && !nativeFailed;
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [mountVersion, retryMount] = useState(0);
  const [position, setPosition] = useState<{
    top: number; left: number; maxHeight: number; width?: number; placement: "above" | "below";
    originX: number; originY: number;
  } | null>(null);
  useLayoutEffect(() => {
    if (!enabled || !shouldPosition || portal === undefined || portal === false || nativePopover) {
      setPortalTarget(null);
      return;
    }
    const root = triggerRef.current?.closest('[data-slot="dialog-root"]');
    setPortalTarget(root?.querySelector<HTMLElement>('[data-slot="dialog-overlays"]') ?? document.body);
  }, [enabled, shouldPosition, portal, nativePopover, triggerRef]);
  useLayoutEffect(() => {
    if (!enabled) { setPosition(null); return; }
    const popup = panelRef.current;
    const trigger = triggerRef.current;
    if (!popup || !trigger) {
      // KoochDialog mounts its portal after the parent's first layout effect.
      const frame = window.requestAnimationFrame(() => retryMount(version => version + 1));
      return () => window.cancelAnimationFrame(frame);
    }
    if (nativePopover) {
      try { popup.showPopover(); }
      catch { setNativeFailed(true); return; }
    }
    let placement: "above" | "below" | null = null;
    const updatePosition = () => {
      const rect = trigger.getBoundingClientRect();
      const margin = 16;
      const width = matchTriggerWidth ? Math.max(44, Math.min(rect.width, window.innerWidth - margin * 2)) : undefined;
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const heightLimit = optionsRef.current.maxHeight?.(window.innerHeight) ?? Infinity;
      const bounds = popup.getBoundingClientRect();
      const untransformed = optionsRef.current.untransformedMeasurements;
      const height = Math.min(Math.max(popup.scrollHeight, untransformed ? popup.offsetHeight || bounds.height : bounds.height), window.innerHeight - margin * 2, heightLimit);
      const currentSpace = placement === "above" ? above : below;
      const otherSpace = placement === "above" ? below : above;
      if (placement === null) placement = below >= height || below >= above ? "below" : "above";
      else if ((currentSpace < height && otherSpace >= height) ||
        (currentSpace < Math.min(height, 128) && otherSpace > currentSpace + 12))
        placement = placement === "above" ? "below" : "above";
      const placeBelow = placement === "below";
      const maxHeight = Math.max(0, Math.min(window.innerHeight - margin * 2, heightLimit, placeBelow ? below : above));
      const panelWidth = width ?? (untransformed ? popup.offsetWidth || bounds.width : bounds.width);
      const left = Math.max(margin, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - margin));
      const top = Math.max(margin, Math.min(placeBelow ? rect.bottom + gap : rect.top - gap - Math.min(height, maxHeight), window.innerHeight - margin - Math.min(height, maxHeight)));
      const parent = strategy === "absolute" ? popup.offsetParent as HTMLElement | null : null;
      const parentRect = parent?.getBoundingClientRect();
      const animationAnchor = optionsRef.current.animationAnchor?.() ?? rect;
      const originX = Math.max(0, Math.min(panelWidth, animationAnchor.left + animationAnchor.width / 2 - left));
      const originY = placeBelow ? 0 : Math.min(height, maxHeight);
      const next = { top: top - (parentRect?.top ?? 0) + (parent?.scrollTop ?? 0) - (parent?.clientTop ?? 0),
        left: left - (parentRect?.left ?? 0) + (parent?.scrollLeft ?? 0) - (parent?.clientLeft ?? 0), maxHeight, width, placement, originX, originY };
      setPosition(current => current && current.top === next.top && current.left === next.left &&
        current.maxHeight === next.maxHeight && current.width === next.width && current.placement === next.placement &&
        current.originX === next.originX && current.originY === next.originY
        ? current : next);
    };
    if (shouldPosition) updatePosition();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (shouldPosition) observer?.observe(popup);
    for (let ancestor: HTMLElement | null = trigger; ancestor; ancestor = ancestor.parentElement)
      if (shouldPosition) observer?.observe(ancestor);
    // Transforms/recentering can move an anchor without resizing either element.
    let frame = 0;
    const trackAnchor = () => { updatePosition(); frame = window.requestAnimationFrame(trackAnchor); };
    if (shouldPosition) {
      frame = window.requestAnimationFrame(trackAnchor);
      window.addEventListener("resize", updatePosition);
      window.addEventListener("scroll", updatePosition, true);
    }
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      if (nativePopover && popup.isConnected) {
        try { popup.hidePopover(); } catch { /* Already dismissed by the browser. */ }
      }
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [enabled, triggerRef, panelRef, matchTriggerWidth, nativePopover, portalTarget, strategy, gap, shouldPosition, mountVersion]);
  // Logical closing releases the active layer immediately, without hiding/reopening its exit paint.
  useLayoutEffect(() => {
    const popup = panelRef.current;
    const trigger = triggerRef.current;
    if (!enabled || options.interactive === false || !popup || !trigger || !optionsRef.current.onDismiss) return;
    activePopovers.push(popup);
    const dismissOutside = (event: PointerEvent) => {
      if (optionsRef.current.dismissOnOutside === false) return;
      const path = event.composedPath();
      if (!path.includes(popup) && !path.includes(trigger)) optionsRef.current.onDismiss?.("outside");
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || activePopovers.at(-1) !== popup) return;
      const focusedDialog = (document.activeElement as HTMLElement | null)?.closest('[data-slot="dialog-content"]');
      if (focusedDialog && !focusedDialog.contains(popup) && !focusedDialog.contains(trigger) &&
        !focusedDialog.parentElement?.querySelector('[data-slot="dialog-overlays"]')?.contains(popup)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (optionsRef.current.onEscape?.()) return;
      optionsRef.current.onDismiss?.("escape");
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissEscape, true);
    return () => {
      const index = activePopovers.indexOf(popup);
      if (index >= 0) activePopovers.splice(index, 1);
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissEscape, true);
    };
  }, [enabled, options.interactive, triggerRef, panelRef, portalTarget, nativePopover, mountVersion]);
  return [position, setPosition, portalTarget, nativePopover] as const;
}
