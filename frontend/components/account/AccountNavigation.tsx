"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./AccountWorkspace.module.css";

const groups = [
  { label: "سفر و رزروها", items: [
    { href: "/account/reservations", label: "رزروهای من", icon: "reservations.svg" },
    { href: "/account/reviews", label: "نظرات من", icon: "reviews.svg" },
  ] },
  { label: "خدمات مالی", items: [
    { href: "/account/wallet", label: "کیف پول", icon: "wallet.svg" },
    { href: "/account/welcome-gifts", label: "هدایای من", icon: "gift.svg" },
  ] },
  { label: "حساب کاربری", items: [
    { href: "/account", label: "نمای کلی", icon: "dashboard.svg" },
    { href: "/account/profile", label: "پروفایل من", icon: "account.svg" },
  ] },
] as const;

export function AccountNavigation() {
  const pathname = usePathname()?.replace(/\/+$/, "");
  const isHome = pathname === "/account";
  return <nav aria-label="ناوبری محیط مهمان" className={styles.navigation} data-account-home={isHome}>
    {!isHome && <Link href="/account" className={styles.mobileReturn}>
      <NavigationChevron back /><span>بازگشت به حساب کاربری</span>
    </Link>}
    <div className={styles.groups}>
      <div className={styles.identity}>
        <Image src="/svgs/account/account.svg" alt="" width={24} height={24} className={styles.icon} />
        <span>حساب کاربری</span>
      </div>
      {groups.map(group => <section key={group.label} className={styles.group} aria-label={group.label}>
        <h2 className={styles.groupTitle}>{group.label}</h2>
        <ul className={styles.items}>
          {group.items.map(section => {
            const active = pathname === section.href || (section.href !== "/account" && pathname?.startsWith(`${section.href}/`))
              || (section.href === "/account/reservations" && (pathname === "/account/orders" || pathname?.startsWith("/account/booking-sessions/")));
            return <li key={section.href}><Link href={section.href} className={styles.link} aria-current={active ? "page" : undefined}
              data-priority={section.href === "/account/reservations" || undefined}>
              <Image src={`/svgs/account/${section.icon}`} alt="" width={24} height={24} className={styles.icon} />
              <span>{section.label}</span><NavigationChevron />
            </Link></li>;
          })}
        </ul>
      </section>)}
    </div>
  </nav>;
}

// Reuse the chevron geometry from Kooch form controls, rotated for RTL navigation.
function NavigationChevron({ back = false }: { back?: boolean }) {
  return <svg aria-hidden="true" className={back ? styles.backChevron : styles.chevron} fill="none" viewBox="0 0 16 16">
    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
  </svg>;
}
