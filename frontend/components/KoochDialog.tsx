"use client";

import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type KoochDialogSize = "xs" | "sm" | "md" | "lg" | "xl";

const sizeClass: Record<KoochDialogSize, string> = {
  xs: "h-auto max-h-[90vh] max-w-sm",
  sm: "h-auto max-h-[90vh] max-w-md",
  md: "h-[min(760px,90vh)] max-w-3xl",
  lg: "h-[min(760px,90vh)] max-w-4xl",
  xl: "h-[min(760px,90vh)] max-w-6xl",
};

function joinClasses(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

const DIALOG_ANIMATION_MS = 220;

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

let openDialogCount = 0;
let originalBodyOverflow = "";

function lockBodyScroll() {
  if (openDialogCount === 0) {
    originalBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }

  openDialogCount += 1;
}

function unlockBodyScroll() {
  openDialogCount = Math.max(0, openDialogCount - 1);

  if (openDialogCount === 0) {
    document.body.style.overflow = originalBodyOverflow;
  }
}

export type KoochDialogProps = {
  id?: string;
  backdropClassName?: string;
  bodyClassName?: string;
  className?: string;
  /** Opt-in stacking for dialogs opened above existing floating editors. */
  rootClassName?: string;
  children: ReactNode;
  closeButtonClassName?: string;
  closeDisabled?: boolean;
  dismissOnEscapeOrBackdrop?: boolean;
  contentClassName?: string;
  description?: ReactNode;
  dir?: "ltr" | "rtl";
  footer?: ReactNode;
  footerClassName?: string;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  showCloseButton?: boolean;
  size?: KoochDialogSize;
  title?: ReactNode;
};

export function KoochDialog({
  id,
  backdropClassName = "",
  bodyClassName = "",
  className = "",
  rootClassName = "",
  children,
  closeButtonClassName = "",
  closeDisabled = false,
  dismissOnEscapeOrBackdrop = true,
  contentClassName = "",
  description,
  dir = "rtl",
  footer,
  footerClassName = "",
  initialFocusRef,
  onOpenChange,
  open,
  showCloseButton = true,
  size = "lg",
  title,
}: KoochDialogProps) {
  const titleId = useId();
  const overlaysId = useId();
  const overlaysRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);
  const [isClient, setIsClient] = useState(false);
  const [isMounted, setIsMounted] = useState(open);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  useEffect(() => {
    if (open) {
      setIsMounted(true);

      const frame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });

      return () => window.cancelAnimationFrame(frame);
    }

    setIsVisible(false);

    const timeout = window.setTimeout(() => {
      setIsMounted(false);
    }, DIALOG_ANIMATION_MS);

    return () => window.clearTimeout(timeout);
  }, [open]);

  useEffect(() => {
    if (!open || !isClient) return;

    previouslyFocusedElementRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    lockBodyScroll();

    const focusFrame = window.requestAnimationFrame(() => {
      const preferredTarget = initialFocusRef?.current;

      if (preferredTarget) {
        preferredTarget.focus();
        return;
      }

      const dialog = dialogRef.current;
      const firstFocusable =
        dialog?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);

      (firstFocusable ?? dialog)?.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      unlockBodyScroll();

      window.requestAnimationFrame(() => {
        previouslyFocusedElementRef.current?.focus();
      });
    };
  }, [initialFocusRef, isClient, open]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!closeDisabled && dismissOnEscapeOrBackdrop) {
          event.preventDefault();
          onOpenChange(false);
        }

        return;
      }

      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusableElements = [
        ...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ...(overlaysRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []),
      ].filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          (!element.hasAttribute("tabindex") || element.tabIndex >= 0) &&
          element.getAttribute("aria-hidden") !== "true" &&
          element.offsetParent !== null,
      );

      if (focusableElements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;

      if (event.shiftKey && activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
        return;
      }

      if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeDisabled, dismissOnEscapeOrBackdrop, onOpenChange, open]);

  if (!isClient || !isMounted) return null;

  const dialog = (
    <div
      aria-hidden={!isVisible}
      className={joinClasses(
        "fixed inset-0 z-[70] grid place-items-center p-4",
        "transition-opacity duration-200 ease-out motion-reduce:duration-100",
        isVisible ? "opacity-100" : "pointer-events-none opacity-0",
        rootClassName,
      )}
      dir={dir}
      data-slot="dialog-root"
    >
      <button
        aria-label="بستن دیالوگ"
        className={joinClasses(
          "fixed inset-0 z-0 bg-black/50",
          "transition-opacity duration-200 ease-out motion-reduce:duration-100",
          backdropClassName,
          isVisible ? "opacity-100" : "opacity-0",
        )}
        disabled={closeDisabled}
        onClick={() => {
          if (!closeDisabled && dismissOnEscapeOrBackdrop) {
            onOpenChange(false);
          }
        }}
        tabIndex={-1}
        type="button"
      />

      <section
        id={id}
        ref={dialogRef}
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={title ? titleId : undefined}
        aria-modal="true"
        aria-owns={overlaysId}
        className={joinClasses(
          "relative z-10 grid max-h-[90vh] w-[calc(100vw-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-lg border border-border bg-card p-0 text-card-foreground shadow-xl",
          "transition-[opacity,transform] duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-opacity motion-reduce:duration-100",
          "focus:outline-none",
          isVisible
            ? "translate-y-0 scale-100 opacity-100"
            : "translate-y-3 scale-[0.98] opacity-0",
          sizeClass[size],
          contentClassName,
          className,
        )}
        data-slot="dialog-content"
        role="dialog"
        tabIndex={-1}
      >
        <header
          className="sticky top-0 z-10 flex items-center gap-3 border-b border-foreground/20 bg-card py-[15px] pl-6 pr-3 text-right"
          data-slot="dialog-header"
        >
          {showCloseButton && (
            <button
              aria-label="بستن"
              className={joinClasses(
                "touch-target-44 grid h-7 w-7 shrink-0 place-items-center rounded-sm text-lg leading-none text-muted-foreground opacity-70 ring-offset-card transition hover:bg-muted hover:text-foreground hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring disabled:pointer-events-none disabled:opacity-40",
                closeButtonClassName,
              )}
              disabled={closeDisabled}
              onClick={() => onOpenChange(false)}
              type="button"
            >
              ×
            </button>
          )}

          <div className="min-w-0 flex-1">
            {title && (
              <h2
                className="text-[1.0125rem] font-semibold leading-6 tracking-tight text-card-foreground"
                data-slot="dialog-title"
                id={titleId}
              >
                {title}
              </h2>
            )}

            {description && (
              <p
                className="mt-1.5 text-sm leading-6 text-muted-foreground"
                data-slot="dialog-description"
                id={descriptionId}
              >
                {description}
              </p>
            )}
          </div>
        </header>

        <div
          className={joinClasses(
            "min-h-0 overflow-y-auto bg-card px-6 py-5",
            bodyClassName,
          )}
          data-slot="dialog-body"
        >
          {children}
        </div>

        {footer && (
          <footer
            className={joinClasses(
              "sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t border-border bg-muted px-6 py-4 sm:flex-row sm:justify-start",
              footerClassName,
            )}
            data-slot="dialog-footer"
          >
            {footer}
          </footer>
        )}
      </section>
      <div id={overlaysId} ref={overlaysRef} data-slot="dialog-overlays" className="pointer-events-none fixed inset-0 z-20" />
    </div>
  );

  return createPortal(dialog, document.body);
}

export const KoochModal = KoochDialog;
