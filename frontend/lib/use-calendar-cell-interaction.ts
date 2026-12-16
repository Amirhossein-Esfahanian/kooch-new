"use client";

import { useRef, type MouseEvent, type PointerEvent } from "react";

/** No click delay: only the second mouse click is reserved for direct editing. */
export function useCalendarCellInteraction() {
  const touch = useRef(false);
  return ({ onSelect, onEdit, disabled = false }: { onSelect: () => void; onEdit?: () => void; disabled?: boolean }) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => { touch.current = event.pointerType === "touch"; },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (disabled || (onEdit && !touch.current && event.detail > 1)) return;
      onSelect();
    },
    onDoubleClick: onEdit ? (event: MouseEvent<HTMLButtonElement>) => {
      if (disabled || touch.current) return;
      event.preventDefault();
      event.stopPropagation();
      onEdit();
    } : undefined,
  });
}
