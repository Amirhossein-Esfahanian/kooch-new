import type { CSSProperties, HTMLAttributes } from "react";
import styles from "./KoochSvgIcon.module.css";

export type KoochSvgIconSize = "xs" | "sm" | "md" | "lg" | "xl";

export type KoochSvgIconProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
  src: string;
  size?: KoochSvgIconSize;
  mirrorInRtl?: boolean;
};

export const koochIconDimensions: Record<KoochSvgIconSize, string> = {
  xs: "0.75rem",
  sm: "1rem",
  md: "1.25rem",
  lg: "1.5rem",
  xl: "2rem",
};

export function KoochSvgIcon({
  src,
  size = "sm",
  mirrorInRtl = false,
  className = "",
  style,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-hidden": ariaHidden,
  role,
  ...props
}: KoochSvgIconProps) {
  const hasAccessibleName = Boolean(ariaLabel?.trim() || ariaLabelledBy?.trim());
  const hidden = ariaHidden ?? (hasAccessibleName ? undefined : true);
  const maskStyle: CSSProperties & { "--kooch-icon-size": string } = {
    "--kooch-icon-size": koochIconDimensions[size],
    WebkitMask: `url("${src}") center / contain no-repeat`,
    mask: `url("${src}") center / contain no-repeat`,
    ...style,
  };

  return (
    <span
      aria-hidden={hidden}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      role={role ?? (hasAccessibleName && hidden !== true && hidden !== "true" ? "img" : undefined)}
      className={[
        "inline-block shrink-0 bg-current",
        styles.icon,
        mirrorInRtl && styles.mirrorInRtl,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={maskStyle}
      {...props}
    />
  );
}
