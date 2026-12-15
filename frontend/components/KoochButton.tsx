"use client";

import { createContext, forwardRef, useContext, useId, useImperativeHandle } from "react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { useHoldActivation } from "@/lib/use-hold-activation";
import styles from "./KoochButton.module.css";

type KoochButtonVariant = "primary" | "charcoal" | "utility" | "outline" | "ghost" | "destructive";

type KoochButtonSize = "sm" | "md" | "lg" | "icon";

const KoochButtonAppearanceContext = createContext<
  "default" | "dashboard-light" | "dashboard-dark" | "admin-light" | "admin-dark"
>("default");

// React context keeps the appearance scoped when dialog content renders through a portal.
export const KoochButtonAppearanceProvider = KoochButtonAppearanceContext.Provider;

const variantClass: Record<KoochButtonVariant, string> = {
  primary:
    "border border-primary bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]",
  outline: "border border-border bg-background text-foreground hover:bg-muted",
  utility: "border border-border bg-background text-foreground hover:bg-muted",
  charcoal: "border border-border bg-background text-foreground hover:bg-muted",
  ghost:
    "border border-transparent bg-transparent text-foreground hover:bg-muted",
  destructive:
    "border border-destructive bg-destructive text-destructive-foreground hover:bg-[var(--theme-danger)]",
};

// Keep the approved CSS and utility alias compatible for existing Admin consumers.
const dashboardVariantClass = {
  primary: "border kooch-admin-button kooch-admin-button-filled kooch-admin-button-primary",
  utility: "border kooch-admin-button kooch-admin-button-filled kooch-admin-button-utility",
  charcoal: "border kooch-admin-button kooch-admin-button-filled kooch-admin-button-utility",
  outline: "border kooch-admin-button kooch-admin-button-outline",
};

const sizeClass: Record<KoochButtonSize, string> = {
  sm: "min-h-9 px-3 py-1.5 text-xs",
  md: "min-h-10 px-4 py-2 text-sm",
  lg: "min-h-11 px-5 py-2.5 text-sm",
  icon: "h-10 w-10 p-0 text-sm [@media(pointer:coarse)]:min-w-11",
};

export type KoochButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  className?: string;
  leftIcon?: ReactNode;
  loading?: boolean;
  rightIcon?: ReactNode;
  size?: KoochButtonSize;
  variant?: KoochButtonVariant;
  activationMode?: "click" | "hold";
  holdDuration?: number;
  progressColor?: string;
  progressDirection?: "start-to-end" | "end-to-start";
  icon?: ReactNode;
  holdingIcon?: ReactNode;
  loadingIcon?: ReactNode;
  iconPosition?: "start" | "end";
  loadingText?: ReactNode;
};

export const KoochButton = forwardRef<HTMLButtonElement, KoochButtonProps>(
  function KoochButton(
    {
      children,
      className = "",
      disabled,
      leftIcon,
      loading = false,
      rightIcon,
      size = "md",
      type = "button",
      variant = "primary",
      activationMode = "click",
      holdDuration = 3000,
      progressColor,
      progressDirection = "start-to-end",
      icon,
      holdingIcon,
      loadingIcon,
      iconPosition = "start",
      loadingText,
      onClick,
      style,
      ...props
    },
    ref,
  ) {
    const appearance = useContext(KoochButtonAppearanceContext);
    const dashboardClasses = variant === "primary" || variant === "charcoal" || variant === "utility" || variant === "outline"
      ? dashboardVariantClass[variant] : null;
    const useDashboardAppearance = appearance !== "default" && dashboardClasses !== null &&
      size !== "icon" && props["aria-pressed"] === undefined &&
      props["aria-selected"] === undefined && props.role !== "tab";
    const isHold = activationMode === "hold";
    const duration = Number.isFinite(holdDuration) && holdDuration > 0 ? holdDuration : 3000;
    const hold = useHoldActivation(isHold, Boolean(disabled || loading), duration, onClick);
    useImperativeHandle(ref, () => hold.buttonRef.current!);
    const descriptionId = useId();
    const busy = loading || (isHold && hold.pending);
    const isDisabled = disabled || busy;
    const spinner = <span aria-hidden="true" className={`h-4 w-4 animate-spin rounded border-2 border-current border-t-transparent${isHold ? " motion-reduce:animate-none" : ""}`} />;
    const activeIcon = busy ? loadingIcon ?? spinner : hold.holding ? holdingIcon ?? icon : icon;
    const iconSlot = <span className={styles.icon} aria-hidden="true">{activeIcon}</span>;

    return (
      <button
        className={[
          "inline-flex shrink-0 items-center justify-center gap-2 font-semibold disabled:pointer-events-none disabled:opacity-60 [@media(pointer:coarse)]:min-h-11",
          useDashboardAppearance
            ? "rounded-lg transition-[background-color,border-color,color,box-shadow] duration-150 motion-reduce:transition-none"
            : "rounded-md transition",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          useDashboardAppearance ? dashboardClasses : variantClass[variant],
          sizeClass[size],
          isHold && styles.hold,
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={isDisabled}
        data-kooch-button-theme={useDashboardAppearance ? appearance.endsWith("-dark") ? "dark" : "light" : undefined}
        ref={hold.buttonRef}
        type={type}
        {...props}
        style={isHold ? { ...style, "--kooch-hold-duration": `${duration}ms`,
          ...(progressColor ? { "--kooch-hold-progress-color": progressColor } : {}) } as CSSProperties : style}
        onClick={isHold ? hold.click : onClick}
        {...(isHold ? {
          "data-hold-state": busy ? "loading" : hold.holding ? "holding" : "idle",
          "data-progress-direction": progressDirection,
          "aria-busy": busy || props["aria-busy"],
          "aria-describedby": [props["aria-describedby"], descriptionId].filter(Boolean).join(" "),
          onPointerDown: (event) => { props.onPointerDown?.(event); if (!event.defaultPrevented) hold.pointerDown(event); },
          onPointerUp: (event) => { props.onPointerUp?.(event); hold.pointerEnd(event); },
          onPointerCancel: (event) => { props.onPointerCancel?.(event); hold.pointerEnd(event); },
          onPointerLeave: (event) => { props.onPointerLeave?.(event); hold.pointerLeave(); },
          onKeyDown: (event) => { props.onKeyDown?.(event); if (!event.defaultPrevented) hold.keyDown(event); },
          onKeyUp: (event) => { props.onKeyUp?.(event); hold.keyUp(event); },
          onBlur: (event) => { props.onBlur?.(event); hold.cancel(); },
          onContextMenu: (event) => { props.onContextMenu?.(event); event.preventDefault(); },
        } satisfies Partial<ButtonHTMLAttributes<HTMLButtonElement>> & {
          "data-hold-state": string; "data-progress-direction": string;
        } : {})}
      >
        {isHold ? <>
          <span className={styles.progress} aria-hidden="true" />
          <span className={styles.content}>
            {leftIcon && <span aria-hidden="true" className={busy ? styles.hidden : undefined}>{leftIcon}</span>}
            {iconPosition === "start" && iconSlot}
            <span className={styles.labels}>
              <span className={busy && loadingText !== undefined ? styles.hidden : undefined} aria-hidden={busy && loadingText !== undefined || undefined}>{children}</span>
              {loadingText !== undefined && <span className={busy ? undefined : styles.hidden} aria-hidden={!busy || undefined}>{loadingText}</span>}
            </span>
            {iconPosition === "end" && iconSlot}
            {rightIcon && <span aria-hidden="true" className={busy ? styles.hidden : undefined}>{rightIcon}</span>}
          </span>
          <span id={descriptionId} className="sr-only" aria-hidden="true">برای اجرا، {new Intl.NumberFormat("fa-IR").format(duration / 1000)} ثانیه نگه دارید.</span>
        </> : <>
          {loading && (loadingIcon ?? spinner)}
          {!loading && leftIcon}
          {!loading && iconPosition === "start" && icon}
          {loading && loadingText !== undefined ? loadingText : children}
          {!loading && iconPosition === "end" && icon}
          {!loading && rightIcon}
        </>}
      </button>
    );
  },
);
