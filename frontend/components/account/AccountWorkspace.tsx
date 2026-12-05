"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isReservationPaymentRoute } from "@/lib/reservation-payment-route";
import { AccountNavigation } from "./AccountNavigation";
import styles from "./AccountWorkspace.module.css";

export function AccountWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (isReservationPaymentRoute(pathname)) return <>{children}</>;
  return <div className={styles.shell} dir="rtl">
    <aside className={styles.sidebar} aria-label="منوی حساب کاربری">
      <AccountNavigation />
    </aside>
    <div className={styles.content}>{children}</div>
  </div>;
}
