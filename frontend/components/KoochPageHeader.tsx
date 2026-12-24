"use client";

import { Children, Fragment, cloneElement, createContext, isValidElement, useContext, type ReactNode } from "react";
import { KoochDropdownChevron } from "./KoochFormControls";
import styles from "./KoochPageHeader.module.css";

const BreadcrumbAppearance = createContext<"default" | "admin">("default");
export const KoochBreadcrumbAppearanceProvider = BreadcrumbAppearance.Provider;

function adminBreadcrumbItems(children: ReactNode): ReactNode {
  const items: ReactNode[] = [];
  function collect(nodes: ReactNode) {
    Children.forEach(nodes, node => {
      if (isValidElement<{ children?: ReactNode; "aria-hidden"?: boolean | "true" | "false" }>(node)) {
        if (node.type === Fragment) collect(node.props.children);
        else if (node.props["aria-hidden"] !== true && node.props["aria-hidden"] !== "true") items.push(node);
      } else if (node !== null && node !== undefined && typeof node !== "boolean") items.push(node);
    });
  }
  collect(children);
  return items.map((item, index) => {
    const separator = index > 0 ? <span aria-hidden="true" className={styles.chevron}><KoochDropdownChevron open={false} /></span> : null;
    if (isValidElement<{ children?: ReactNode; className?: string }>(item) && item.type === "li") {
      return cloneElement(item, {
        key: index,
        className: [styles.item, item.props.className].filter(Boolean).join(" "),
      }, separator, item.props.children);
    }
    return <li className={styles.item} key={index}>{separator}{item}</li>;
  });
}

export type KoochPageHeaderProps = {
  actions?: ReactNode;
  appearance?: "card" | "plain";
  breadcrumb?: ReactNode;
  className?: string;
  description?: ReactNode;
  eyebrow: ReactNode;
  title: ReactNode;
};

export function KoochPageHeader({
  actions,
  appearance = "card",
  breadcrumb,
  className = "",
  description,
  eyebrow,
  title,
}: KoochPageHeaderProps) {
  const isPlain = appearance === "plain";
  const adminBreadcrumb = useContext(BreadcrumbAppearance) === "admin" && isPlain;

  return (
    <header
      className={[
        "flex flex-wrap items-center justify-between gap-3",
        isPlain
          ? "py-1 text-foreground"
          : "rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className={adminBreadcrumb ? `min-w-0 max-w-full ${styles.content}` : "min-w-0"}>
        {isPlain && breadcrumb ? (
          <nav aria-label="مسیر صفحه" className={adminBreadcrumb ? styles.breadcrumb : undefined}>
            <ol className="flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground">
              {adminBreadcrumb ? adminBreadcrumbItems(breadcrumb) : breadcrumb}
            </ol>
          </nav>
        ) : isPlain ? (
          <p
            className={adminBreadcrumb && eyebrow ? `text-xs font-normal text-muted-foreground ${styles.breadcrumb}` : "text-xs font-normal text-muted-foreground"}
            data-slot="page-breadcrumb"
          >
            {eyebrow}
          </p>
        ) : (
          <p className="text-xs font-bold text-muted-foreground">{eyebrow}</p>
        )}
        <h1
          className={[
            "mt-1 tracking-tight text-foreground",
            isPlain
              ? "text-xl font-semibold sm:text-2xl"
              : "text-2xl font-bold",
          ].join(" ")}
        >
          {title}
        </h1>
        {description && (
          <p
            className={
              isPlain
                ? "mt-1 max-w-3xl text-sm font-normal leading-6 text-muted-foreground"
                : "mt-2 text-sm leading-6 text-muted-foreground"
            }
          >
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  );
}
