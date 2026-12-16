"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import styles from "./KoochSwitch.module.css";

export function KoochSwitch({ label, id, className = "", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode }) {
  const generated = useId();
  const controlId = id ?? `kooch-switch-${generated}`;
  return <label htmlFor={controlId} className={`inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 ${className}`}>
    <input {...props} id={controlId} type="checkbox" role="switch" className={`${styles.input} sr-only`} />
    <span aria-hidden="true" className={styles.track}>
      <span className={styles.thumb} />
    </span>
    <span className="whitespace-nowrap">{label}</span>
  </label>;
}
