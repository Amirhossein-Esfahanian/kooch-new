"use client";

import { useEffect, useState } from "react";

/** Shared existing >=640px calendar breakpoint for metadata and keyboard visibility. */
export function useShowsTwoCalendarMonths(enabled: boolean) {
  const [showsTwoMonths, setShowsTwoMonths] = useState(() => enabled && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 640px)").matches);
  useEffect(() => {
    if (!enabled || typeof window.matchMedia !== "function") { setShowsTwoMonths(false); return; }
    const media = window.matchMedia("(min-width: 640px)");
    const update = () => setShowsTwoMonths(media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [enabled]);
  return showsTwoMonths;
}
