"use client";

import { useLayoutEffect, useRef, useState, type FocusEvent, type InputHTMLAttributes } from "react";
import { formatCalendarInput, maskCalendarInput, parseCalendarInput, type CalendarType } from "@/lib/date-utils";

const incompleteMessage = "تاریخ کامل و معتبر را به صورت سال/ماه/روز وارد کنید.";
const confirmMessage = "تاریخ واردشده را در تقویم تأیید کنید.";

/** Text/draft lifecycle only. Eligibility and range policies stay in the pickers' existing validators. */
export function useManualDateEntry({ enabled, values, calendarType, immediate, validate, onDraft, onCommit, onConfirm, onEscape }: {
  enabled: boolean;
  values: (string | null)[];
  calendarType: CalendarType;
  immediate: boolean;
  validate: (values: (string | null)[]) => string | null;
  onDraft: (values: (string | null)[], editedIndex: number) => void;
  onCommit: (values: (string | null)[], restoreFocus: boolean) => void;
  onConfirm: (index: number) => void;
  onEscape: () => void;
}) {
  const [texts, setTexts] = useState(() => values.map(value => formatCalendarInput(value, calendarType)));
  const [touched, setTouched] = useState(false);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const emitted = useRef<string | null>(null);
  const composing = useRef(false);
  const valueKey = values.join("|");
  const previous = useRef({ valueKey, calendarType });
  const parsed = texts.map(text => parseCalendarInput(text, calendarType));
  const dirty = enabled && texts.some((text, index) => text !== formatCalendarInput(values[index], calendarType));
  const validation = parsed.some(value => !value) ? incompleteMessage : validate(parsed);
  const pendingMessage = validation ?? (immediate ? "برای ثبت تاریخ، Enter را بزنید یا از فیلد خارج شوید." : confirmMessage);
  const error = dirty && touched ? pendingMessage : nativeError;

  function reset(next = values) {
    setTexts(next.map(value => formatCalendarInput(value, calendarType)));
    setTouched(false);
    setNativeError(null);
  }
  function stage(next: (string | null)[]) { reset(next); }
  function commit(restoreFocus = false) {
    if (!dirty) return true;
    setTouched(true);
    if (validation) return false;
    const key = parsed.join("|");
    if (emitted.current !== key) { emitted.current = key; onCommit(parsed, restoreFocus); }
    return true;
  }
  function update(index: number, raw: string, caret: number) {
    const masked = maskCalendarInput(raw, caret, texts[index]);
    const next = texts.map((text, i) => i === index ? masked.text : text);
    setNativeError(null);
    setTexts(next);
    onDraft(next.map(text => parseCalendarInput(text, calendarType)), index);
    // Restore after React updates the value, without moving focus or scrolling.
    queueMicrotask(() => inputs.current[index]?.setSelectionRange(masked.caret, masked.caret));
  }
  function blur(event: FocusEvent<HTMLElement>) {
    if (composing.current) return;
    // A clear action must not first commit the text it is about to discard.
    const clear = event.relatedTarget instanceof Element ? event.relatedTarget.closest("[data-date-clear]") : null;
    if (clear && clear.getAttribute("data-date-clear") === inputs.current[0]?.id) return;
    if (dirty) { setTouched(true); if (immediate) commit(); }
  }

  useLayoutEffect(() => {
    const old = previous.current;
    if (old.valueKey !== valueKey || old.calendarType !== calendarType) {
      if (old.valueKey !== valueKey) { reset(); emitted.current = null; }
      else if (enabled && dirty) {
        const oldDates = texts.map(text => parseCalendarInput(text, old.calendarType));
        if (oldDates.every(Boolean)) reset(oldDates);
      } else reset();
      previous.current = { valueKey, calendarType };
    }
  });

  useLayoutEffect(() => {
    if (!enabled) return;
    inputs.current.forEach((input, index) => input?.setCustomValidity(
      dirty && texts[index] !== formatCalendarInput(values[index], calendarType) ? pendingMessage : ""));
    const form = inputs.current[0]?.form;
    // Also protect forms using noValidate or programmatically dispatching submit.
    function guard(event: Event) {
      if (!dirty) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setTouched(true);
      const input = inputs.current.find((item, index) => item && texts[index] !== formatCalendarInput(values[index], calendarType));
      input?.dispatchEvent(new Event("invalid", { cancelable: true }));
      input?.focus();
    }
    form?.addEventListener("submit", guard, true);
    return () => { form?.removeEventListener("submit", guard, true); };
  });

  function inputProps(index: number): InputHTMLAttributes<HTMLInputElement> & { ref: (node: HTMLInputElement | null) => void } {
    return {
      ref: node => { inputs.current[index] = node; },
      type: "text", inputMode: "numeric", dir: "ltr", autoComplete: "off", placeholder: "YYYY/MM/DD",
      value: texts[index],
      onCompositionStart: () => { composing.current = true; },
      onCompositionEnd: event => {
        composing.current = false;
        update(index, event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length);
      },
      onChange: event => {
        if (composing.current) {
          const value = event.currentTarget.value;
          setTexts(current => current.map((text, i) => i === index ? value : text)); return;
        }
        update(index, event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length);
      },
      onPaste: event => {
        event.preventDefault();
        const input = event.currentTarget, start = input.selectionStart ?? 0, end = input.selectionEnd ?? start;
        const paste = event.clipboardData.getData("text");
        update(index, texts[index].slice(0, start) + paste + texts[index].slice(end), start + paste.length);
      },
      onBlur: blur,
      onInvalid: event => {
        event.preventDefault(); setTouched(true);
        if (event.currentTarget.validity.valueMissing) setNativeError("وارد کردن تاریخ الزامی است.");
      },
      onKeyDown: event => {
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === "Enter" || event.key === "Escape") event.stopPropagation();
          return;
        }
        const input = event.currentTarget;
        if (event.key === "Enter") {
          event.preventDefault(); event.stopPropagation();
          if (immediate) commit(); else { setTouched(true); onConfirm(index); }
        } else if (event.key === "Escape" && dirty) {
          event.preventDefault(); event.stopPropagation(); reset(); onEscape();
        } else if (input.selectionStart === input.selectionEnd) {
          const caret = input.selectionStart ?? 0, text = texts[index];
          // Deleting next to a generated separator removes a digit, not a repeatedly reinserted slash.
          if (event.key === "Backspace" && text[caret - 1] === "/") {
            event.preventDefault(); update(index, text.slice(0, caret - 2) + text.slice(caret), caret - 2);
          } else if (event.key === "Delete" && text[caret] === "/") {
            event.preventDefault(); update(index, text.slice(0, caret) + text.slice(caret + 2), caret);
          }
        }
      },
    };
  }
  return { dirty, parsed, error, validation, inputProps, reset, stage, commit, blur };
}
