import type { ReactNode } from "react";
import { AccountNavigation } from "./AccountNavigation";
import styles from "./AccountWorkspace.module.css";

export function AccountWorkspace({ children }: { children: ReactNode }) {
  return <div className={styles.shell} dir="rtl">
    <aside className={styles.sidebar} aria-label="منوی حساب کاربری">
      <AccountNavigation />
    </aside>
    <div className={styles.content}>{children}</div>
  </div>;
}
