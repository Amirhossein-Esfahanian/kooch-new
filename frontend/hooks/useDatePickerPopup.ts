"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type DatePickerPopupAnimation = "none" | "anchored";

/** Visual presence is separate from logical open/focus/selection state. */
export function useDatePickerPopup(open: boolean, animation: DatePickerPopupAnimation, panel: RefObject<HTMLDivElement | null>) {
  const openRef = useRef(open);
  openRef.current = open;
  const [retained, setRetained] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
  useLayoutEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  const animated = animation === "anchored" && !reducedMotion;
  useLayoutEffect(() => {
    if (open) { setRetained(animated); return; }
    if (!animated) { setRetained(false); return; }
    if (!retained) return;
    const timer = window.setTimeout(() => setRetained(false), 160);
    return () => window.clearTimeout(timer);
  }, [open, animated, retained]);
  const present = open || (animated && retained);
  useLayoutEffect(() => {
    if (open || !present || !panel.current) return;
    // Also exclude exiting descendants from the existing dialog's focusable-control query.
    const nodes = Array.from(panel.current.querySelectorAll<HTMLElement>("button,input,select,textarea,a[href],[tabindex]"));
    const saved = nodes.map(node => ({ node, tabIndex: node.getAttribute("tabindex"), disabled: node.getAttribute("disabled") }));
    for (const { node } of saved) {
      node.setAttribute("tabindex", "-1");
      if (node.matches("button,input,select,textarea")) node.setAttribute("disabled", "");
    }
    return () => { for (const { node, tabIndex, disabled } of saved) {
      if (tabIndex === null) node.removeAttribute("tabindex"); else node.setAttribute("tabindex", tabIndex);
      if (disabled === null) node.removeAttribute("disabled"); else node.setAttribute("disabled", disabled);
    } };
  }, [open, present, panel]);
  return { present, animated, exiting: present && !open, openRef };
}
