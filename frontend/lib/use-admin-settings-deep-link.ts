"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { getSystemSettingsTarget, type SystemSettingsPage } from "@/lib/dashboard-settings-catalog";
import { resolveDashboardSettingDestination } from "@/lib/dashboard-settings-search";
import styles from "@/lib/settings-deep-link.module.css";

/** Navigation only: never reloads data, changes drafts or invokes form submission. */
export function useAdminSettingsDeepLink({ page, ready, readyFields, rootRef, onNavigate }: {
  page: SystemSettingsPage;
  ready: boolean;
  readyFields?: readonly string[];
  rootRef: RefObject<HTMLElement | null>;
  onNavigate?: (element: HTMLElement, sectionId?: string) => void;
}) {
  const params = useSearchParams();
  const session = useAuthSession();
  const id = params?.get("setting");
  const field = params?.get("field");
  const candidate = id ? getSystemSettingsTarget(page, id, field) : null;
  const authorized = candidate && resolveDashboardSettingDestination("admin", candidate.target.id, { session });
  const target = authorized ? candidate : null;
  const fieldReady = ready && (!readyFields || readyFields.includes(target?.field ?? ""));
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setNotice("");
    const root = rootRef.current;
    if (!fieldReady || !root || !target) return;
    // Both attributes come exclusively from the verified catalog, not raw query selectors.
    const fieldElement = root.querySelector<HTMLElement>(`[data-setting-field="${target.field}"]`);
    const section = target.sectionId ? root.querySelector<HTMLElement>(`[id="${target.sectionId}"]`) : null;
    const container = fieldElement ?? section ?? root.querySelector<HTMLElement>("h1");
    if (!container) return;
    const destination = container.matches("input,select,textarea,button") ? container
      : container.querySelector<HTMLElement>("input:not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)") ?? container;
    const previousTabIndex = destination.getAttribute("tabindex");
    if (destination.tabIndex < 0) destination.tabIndex = -1;
    if (!fieldElement) setNotice("فیلد موردنظر در تنظیمات بارگذاری‌شده در دسترس نیست؛ بخش مرتبط نمایش داده شد.");
    onNavigateRef.current?.(destination, target.sectionId);
    destination.focus({ preventScroll: true });
    destination.scrollIntoView?.({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    destination.classList.add(styles.destination);
    return () => {
      destination.classList.remove(styles.destination);
      if (previousTabIndex === null) destination.removeAttribute("tabindex");
      else destination.setAttribute("tabindex", previousTabIndex);
    };
  }, [fieldReady, rootRef, target?.target.id, target?.field]);
  return notice;
}
