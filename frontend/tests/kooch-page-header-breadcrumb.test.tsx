import { readFileSync } from "node:fs";
import postcss from "postcss";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KoochBreadcrumbAppearanceProvider, KoochPageHeader } from "@/components/KoochPageHeader";
import styles from "@/components/KoochPageHeader.module.css";

const path = <><li><a href="/admin">پنل مدیریت</a></li><li aria-hidden="true">/</li><>
  <li><a href="/admin/properties">اقامتگاه‌ها</a></li><li aria-hidden="true">/</li>
  <li aria-current="page">اتاق‌ها</li>
</></>;

describe("Admin breadcrumb presentation", () => {
  it("preserves links, labels, hierarchy and current-page semantics with decorative RTL chevrons", () => {
    render(<KoochBreadcrumbAppearanceProvider value="admin"><div dir="rtl">
      <KoochPageHeader appearance="plain" title="اتاق‌ها" eyebrow="پنل مدیریت" breadcrumb={path} />
    </div></KoochBreadcrumbAppearanceProvider>);
    const nav = screen.getByRole("navigation", { name: "مسیر صفحه" });
    expect(nav.classList.contains(styles.breadcrumb)).toBe(true);
    expect(within(nav).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/admin", "/admin/properties"]);
    expect(within(nav).getAllByRole("listitem").map(item => item.textContent)).toEqual(["پنل مدیریت", "اقامتگاه‌ها", "اتاق‌ها"]);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe("اتاق‌ها");
    expect(nav.querySelectorAll(`.${styles.chevron}`).length).toBe(2);
    for (const chevron of nav.querySelectorAll(`.${styles.chevron}`)) {
      expect(chevron.getAttribute("aria-hidden")).toBe("true");
      expect(chevron.querySelector("svg path")?.getAttribute("d")).toBe("M4 6l4 4 4-4");
    }
    expect(screen.getByRole("heading", { name: "اتاق‌ها" }).className).toContain("mt-1");
  });

  it("supports existing direct-link breadcrumbs without invalid list children", () => {
    render(<KoochBreadcrumbAppearanceProvider value="admin">
      <KoochPageHeader appearance="plain" title="تسویه‌ها" eyebrow="" breadcrumb={<><a href="/admin">پنل مدیریت</a><span aria-current="page">تسویه‌ها</span></>} />
    </KoochBreadcrumbAppearanceProvider>);
    const list = screen.getByRole("list");
    expect(Array.from(list.children).every(child => child.tagName === "LI")).toBe(true);
    expect(list.querySelector('[aria-current="page"]')?.textContent).toBe("تسویه‌ها");
  });

  it("keeps Owner, Guest and public default breadcrumb markup and typography unchanged", () => {
    render(<KoochPageHeader appearance="plain" title="عنوان" eyebrow="حساب" breadcrumb={path} />);
    const nav = screen.getByRole("navigation");
    expect(nav.hasAttribute("class")).toBe(false);
    expect(nav.textContent).toContain("/");
    expect(nav.querySelector("svg")).toBeNull();
    expect(screen.getByRole("list").className).toContain("text-xs font-normal text-muted-foreground");
  });

  it("styles only nonempty Admin eyebrow fallbacks without inventing route links", () => {
    const view = render(<KoochBreadcrumbAppearanceProvider value="admin">
      <KoochPageHeader appearance="plain" title="عنوان" eyebrow="پنل مدیریت" />
    </KoochBreadcrumbAppearanceProvider>);
    expect(screen.getByText("پنل مدیریت").classList.contains(styles.breadcrumb)).toBe(true);
    expect(screen.queryByRole("navigation")).toBeNull();
    view.rerender(<KoochBreadcrumbAppearanceProvider value="admin">
      <KoochPageHeader appearance="plain" title="عنوان" eyebrow={null} />
    </KoochBreadcrumbAppearanceProvider>);
    expect(view.container.querySelector(`.${styles.breadcrumb}`)).toBeNull();
  });

  it("preserves card headers even within the Admin provider", () => {
    render(<KoochBreadcrumbAppearanceProvider value="admin"><KoochPageHeader title="عنوان" eyebrow="حساب" /></KoochBreadcrumbAppearanceProvider>);
    expect(screen.getByText("حساب").classList.contains(styles.breadcrumb)).toBe(false);
    expect(screen.getByRole("heading").closest("header")?.className).toContain("bg-card");
  });

  it("uses real semantic CSS, content-width wrapping and directional icons without clipping long paths", () => {
    const css = postcss.parse(readFileSync("components/KoochPageHeader.module.css", "utf8"));
    const values = (selector: string) => {
      const declarations: Record<string, string> = {};
      css.walkRules(selector, rule => { rule.walkDecls(decl => { declarations[decl.prop] = decl.value; }); });
      return declarations;
    };
    expect(values(".breadcrumb")).toMatchObject({ display: "inline-flex", "max-width": "100%", border: "1px solid var(--border)", "border-radius": "6px", padding: "4px 8px", "font-size": "12px", "overflow-wrap": "anywhere", color: "var(--muted-foreground)" });
    expect(values(".item")).toMatchObject({ "min-width": "0", "max-width": "100%" });
    expect(values(".breadcrumb a:hover,\n.breadcrumb [aria-current=\"page\"]").color).toBe("var(--foreground)");
    expect(values(".breadcrumb a:focus-visible").outline).toBe("2px solid var(--ring)");
    expect(values(".content")["text-align"]).toBe("start");
    expect(values(".chevron").transform).toBe("rotate(90deg)");
    expect(values(".chevron:dir(ltr)").transform).toBe("rotate(-90deg)");
    expect(css.toString()).not.toMatch(/#[\da-f]{3,8}\b|white-space:\s*nowrap|width:\s*100vw/i);
    render(<KoochBreadcrumbAppearanceProvider value="admin"><KoochPageHeader appearance="plain" title="عنوان" eyebrow="" breadcrumb={<li aria-current="page">{"اقامتگاه".repeat(100)}</li>} /></KoochBreadcrumbAppearanceProvider>);
    expect(screen.getByRole("navigation").classList.contains(styles.breadcrumb)).toBe(true);
    expect(screen.getByRole("listitem").classList.contains(styles.item)).toBe(true);
  });
});
