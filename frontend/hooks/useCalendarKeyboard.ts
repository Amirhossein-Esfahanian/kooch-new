"use client";

import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { asCalendarDate, getCalendarGridOffset, getCalendarKeyboardDate, getCalendarMonthLength,
  shiftCalendarMonth, toCalendarIsoDate, type CalendarType } from "@/lib/date-utils";

function visibleDays(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]"))
    .filter(node => !node.disabled && !node.closest('[data-calendar-hidden="true"]'));
}

export function useCalendarKeyboard({ open, expanded, root, calendarType, visibleMonth, monthCount, preferredDate, disabled, navigate, modalFocus = false }: {
  open: boolean; expanded: boolean; root: RefObject<HTMLDivElement | null>; calendarType: CalendarType;
  visibleMonth: Dayjs; monthCount: number; preferredDate: string | null;
  disabled: (iso: string) => boolean; navigate: (month: Dayjs) => void;
  modalFocus?: boolean;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const initialFocusRef = useRef<HTMLButtonElement | null>(null);
  const initialPending = useRef(true);
  const previous = useRef({ open: false, expanded: false });
  useLayoutEffect(() => {
    const entering = open && initialPending.current;
    const returning = open && previous.current.expanded && !expanded;
    previous.current = { open, expanded };
    if (!open) { initialFocusRef.current = null; initialPending.current = true; }
    if (!open || expanded) return;
    let frame = 0;
    function sync() {
      const popup = root.current;
      if (!popup) { frame = requestAnimationFrame(sync); return; }
      const nodes = visibleDays(popup);
      const desired = pending.current ?? (entering ? preferredDate : focused);
      const sameDay = asCalendarDate(dayjs(desired ?? undefined), calendarType).date();
      const month = asCalendarDate(visibleMonth, calendarType).startOf("month");
      const adjusted = toCalendarIsoDate(month.date(Math.min(sameDay, getCalendarMonthLength(month, calendarType))));
      const find = (date: string | null) => nodes.find(node => node.dataset.calendarDate === date);
      const node = find(desired) ?? (entering ? nodes.find(item => item.getAttribute("aria-pressed") === "true") ?? find(dayjs().format("YYYY-MM-DD")) : find(adjusted)) ?? nodes[0];
      setFocused(node?.dataset.calendarDate ?? null);
      const fallback = popup.querySelector<HTMLButtonElement>('button:not(:disabled)');
      initialFocusRef.current = node ?? fallback;
      const active = document.activeElement as HTMLButtonElement | null;
      const invalidatedFocus = active?.hasAttribute("data-calendar-date") && popup.contains(active) && !nodes.includes(active);
      if (node && ((entering && !modalFocus) || returning || pending.current || invalidatedFocus)) node.focus({ preventScroll: true });
      // When all dates are disabled, keep the popup's existing navigation controls reachable.
      if (!node && ((entering && !modalFocus) || returning)) fallback?.focus();
      pending.current = null;
      initialPending.current = false;
    }
    sync();
    return () => cancelAnimationFrame(frame);
  });

  function keyDown(event: KeyboardEvent<HTMLButtonElement>, iso: string) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault(); event.stopPropagation();
      if (!disabled(iso)) event.currentTarget.click();
      return;
    }
    let next = getCalendarKeyboardDate(iso, calendarType, event.key, event.shiftKey);
    if (!next) return;
    event.preventDefault(); event.stopPropagation();
    const direction = event.key === "Home" ? 1 : event.key === "End" ? -1 : next < iso ? -1 : 1;
    // Custom disabled predicates have no enumerable domain; bound scanning to one calendar year.
    let attempts = 0;
    const limit = event.key === "Home" || event.key === "End" ? 6 : 366;
    const step = event.key === "ArrowUp" || event.key === "ArrowDown" ? 7 : 1;
    while (disabled(next) && attempts++ < limit / step) next = toCalendarIsoDate(dayjs(next).add(direction * step, "day"));
    if (disabled(next)) return;
    pending.current = next; setFocused(next);
    const node = root.current && visibleDays(root.current).find(item => item.dataset.calendarDate === next);
    if (node) { node.focus({ preventScroll: true }); pending.current = null; return; }
    const target = asCalendarDate(dayjs(next), calendarType).startOf("month");
    const first = asCalendarDate(visibleMonth, calendarType).startOf("month");
    navigate(target.isBefore(first) ? target : shiftCalendarMonth(target, calendarType, -(monthCount - 1)));
  }
  function focusMonth(month: Dayjs) {
    const target = asCalendarDate(month, calendarType).startOf("month");
    const day = asCalendarDate(dayjs(focused ?? preferredDate ?? undefined), calendarType).date();
    const length = getCalendarMonthLength(target, calendarType);
    let desired = toCalendarIsoDate(target.date(Math.min(day, length)));
    if (disabled(desired)) for (let index = 1; index <= length; index++) {
      const candidate = toCalendarIsoDate(target.date(index));
      if (!disabled(candidate)) { desired = candidate; break; }
    }
    pending.current = desired;
    setFocused(pending.current);
  }
  return { initialFocusRef, focusMonth, dayProps: (iso: string, hidden = false) => ({
    tabIndex: !hidden && focused === iso && !disabled(iso) ? 0 : -1,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => keyDown(event, iso),
    onFocus: () => setFocused(iso),
  }) };
}

/** Month/year option grids use the same RTL offsets as day grids, but never select on navigation. */
export function useCalendarOptionKeyboard(root: RefObject<HTMLDivElement | null>, columns: number, selected: number, enabled: boolean, autofocus = true) {
  const [focused, setFocused] = useState(selected);
  const activated = useRef(false);
  useLayoutEffect(() => {
    if (!enabled) { activated.current = false; return; }
    const nodes = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("button[data-calendar-option]") ?? []);
    const node = nodes.find(item => item === document.activeElement && !item.disabled)
      ?? nodes.find(item => Number(item.dataset.calendarOption) === focused && !item.disabled)
      ?? nodes.find(item => Number(item.dataset.calendarOption) === selected && !item.disabled) ?? nodes.find(item => !item.disabled);
    if (!node) return;
    setFocused(Number(node.dataset.calendarOption));
    if (!activated.current) { if (autofocus) node.focus({ preventScroll: true }); activated.current = true; }
  });
  function focus(node: HTMLButtonElement) {
    setFocused(Number(node.dataset.calendarOption)); node.focus({ preventScroll: true });
    const scroller = root.current;
    if (scroller && scroller.scrollHeight > scroller.clientHeight) {
      const top = node.offsetTop;
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (top + node.offsetHeight > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + node.offsetHeight - scroller.clientHeight;
    }
  }
  return (index: number) => ({
    tabIndex: focused === index ? 0 : -1,
    "data-calendar-option": index,
    onFocus: (event: FocusEvent<HTMLButtonElement>) => focus(event.currentTarget),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); return; }
      const offset = getCalendarGridOffset(event.key, index, columns);
      if (offset === null) return;
      event.preventDefault(); event.stopPropagation();
      const nodes = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("button[data-calendar-option]") ?? []);
      const direction = event.key === "Home" ? 1 : event.key === "End" ? -1 : offset < 0 ? -1 : 1;
      const first = event.key === "Home" || event.key === "End" ? Math.floor(index / columns) * columns : 0;
      const last = event.key === "Home" || event.key === "End" ? Math.min(first + columns - 1, nodes.length - 1) : nodes.length - 1;
      let next = event.key === "End" ? Math.min(last, index + offset) : index + offset;
      const step = event.key === "ArrowUp" || event.key === "ArrowDown" ? columns : 1;
      while (next >= first && next <= last && nodes[next].disabled) next += direction * step;
      if (next >= first && next <= last && nodes[next]) focus(nodes[next]);
    },
  });
}
