import { readFileSync } from "node:fs";
import postcss from "postcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { KoochButton, KoochButtonAppearanceProvider } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { dashboardThemeStorageKey, useDashboardTheme } from "@/lib/dashboard-theme";

const css = postcss.parse(readFileSync("app/globals.css", "utf8"));
const rules: postcss.Rule[] = [];
css.walkRules(rule => { rules.push(rule); });
const scoped = rules.filter(rule => rule.selector.includes('[data-dashboard-workspace="admin"]'));
const declarations = (rule: postcss.Rule) => Object.fromEntries(rule.nodes.filter(node => node.type === "decl").map(node => [node.prop, node.value]));

function Probe({ dark = false }: { dark?: boolean }) {
  useDashboardTheme();
  return <KoochButtonAppearanceProvider value={dark ? "dashboard-dark" : "dashboard-light"}>
    <div className={dark ? "dark" : undefined}>
      <KoochButton>ذخیره صفحه</KoochButton>
      <KoochDialog open onOpenChange={() => {}} title="پالت" rootClassName={dark ? "dark" : ""}
        footer={<KoochButton>ذخیره پنجره</KoochButton>}>
        <input aria-label="کنترل پنجره" />
        <KoochButton variant="destructive">حذف</KoochButton>
      </KoochDialog>
    </div>
  </KoochButtonAppearanceProvider>;
}

afterEach(() => {
  document.querySelectorAll("style[data-palette-test]").forEach(element => element.remove());
  document.documentElement.removeAttribute("data-dashboard-workspace");
  document.documentElement.removeAttribute("data-dashboard-mode");
  document.documentElement.removeAttribute("data-theme");
  window.history.replaceState(null, "", "/");
});

function installPaletteCss() {
  // Parse the real stylesheet, excluding Tailwind directives/unrelated layout.
  // This checks token declarations/cascade in DOM, not browser visual rendering.
  const style = document.createElement("style");
  style.setAttribute("data-palette-test", "");
  style.textContent = rules.filter(rule => rule.selector === ":root" || rule.selector.startsWith(":root[data-theme=") ||
    rule.selector.startsWith(".dark,") || scoped.includes(rule) || rule.selector.startsWith(".kooch-admin-button"))
    .map(rule => rule.toString()).join("\n");
  document.head.append(style);
}

describe("Admin-only primary palette", () => {
  it("maps real primary/state tokens without changing semantic or disabled tokens", () => {
    const palette = scoped.find(rule => declarations(rule)["--primary"])!;
    const values = declarations(palette);
    expect(values["--primary"]).toBe("#1565C0");
    expect(values["--primary-hover"]).toBe("#0D55A6");
    expect(values["--primary-active"]).toBe("#0D4791");
    expect(values["--primary-foreground"]).toBe("#ffffff");
    expect(values["--theme-primary"]).toBe("var(--primary)");
    expect(values["--theme-primary-hover"]).toBe("var(--primary-hover)");
    const button = declarations(scoped.find(rule => rule.selector.endsWith(".kooch-admin-button-primary"))!);
    expect(button["--admin-button-primary-fill"]).toBe("var(--primary)");
    expect(button["--admin-button-primary-hover"]).toBe("var(--primary-hover)");
    expect(button["--admin-button-primary-active"]).toBe("var(--primary-active)");
    for (const rule of scoped) {
      expect(Object.keys(declarations(rule)).some(prop => /success|warning|danger|destructive|disabled|utility/.test(prop))).toBe(false);
      expect(Object.keys(declarations(rule)).some(prop => /padding|margin|font|radius|border-width|height|width/.test(prop))).toBe(false);
    }
    expect(scoped.some(rule => rule.selector.includes(":enabled:active") && declarations(rule)["background-color"] === "var(--primary-active)")).toBe(true);
    expect(scoped.some(rule => rule.selector.includes('a[aria-current="page"]') && /primary/.test(declarations(rule)["background-color"] ?? ""))).toBe(false);
    expect(scoped.some(rule => rule.selector.includes(".text-primary") && declarations(rule).color === "var(--theme-primary-text)")).toBe(true);
    expect(rules.some(rule => rule.selector.includes(":enabled:not") && declarations(rule)["background-color"] === "var(--admin-button-hover)")).toBe(true);
  });

  it.each(["light", "dark"])("inherits the %s Admin palette in real body portals and nested controls", async mode => {
    installPaletteCss();
    window.history.replaceState(null, "", "/admin/reservations");
    localStorage.setItem(dashboardThemeStorageKey, mode);
    const view = render(<Probe dark={mode === "dark"} />);
    const dialog = await screen.findByRole("dialog", { name: "پالت" });
    const button = within(dialog).getByRole("button", { name: "ذخیره پنجره" });
    const control = within(dialog).getByRole("textbox", { name: "کنترل پنجره" });
    expect(view.container.contains(dialog)).toBe(false);
    expect(document.body.contains(control)).toBe(true);
    expect(document.documentElement.dataset.dashboardWorkspace).toBe("admin");
    expect(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim()).toBe("#1565C0");
    expect(getComputedStyle(button).getPropertyValue("--admin-button-primary-fill").trim()).toBe("var(--primary)");
    expect(button.getAttribute("data-kooch-button-theme")).toBe(mode);
    expect(button.className).toContain("min-h-10 px-4 py-2 text-sm");
    expect(button.className).toContain("focus-visible:ring-2");
    expect(within(dialog).getByRole("button", { name: "حذف" }).className).toContain("bg-destructive");
    if (mode === "dark") {
      expect(getComputedStyle(dialog.closest(".dark")!).getPropertyValue("--primary").trim()).toBe("#1565C0");
    }
    view.unmount();
    expect(document.documentElement.hasAttribute("data-dashboard-workspace")).toBe(false);
  });

  it("restores Owner/public palettes on navigation without modifying saved theme choices", () => {
    installPaletteCss();
    document.documentElement.dataset.theme = "forest";
    localStorage.setItem("kooch_theme", "forest");
    window.history.replaceState(null, "", "/admin");
    const write = vi.spyOn(Storage.prototype, "setItem");
    let view = render(<Probe />);
    expect(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim()).toBe("#1565C0");
    view.unmount();
    for (const pathname of ["/owner/properties/11", "/account", "/properties/sample", "/admin/login"]) {
      window.history.replaceState(null, "", pathname);
      view = render(<Probe />);
      expect(document.documentElement.getAttribute("data-dashboard-workspace")).toBe(pathname.startsWith("/owner/") ? "owner" : null);
      expect(getComputedStyle(document.documentElement).getPropertyValue("--primary").trim()).toBe("#15803d");
      view.unmount();
    }
    expect(localStorage.getItem("kooch_theme")).toBe("forest");
    expect(write).not.toHaveBeenCalled(); write.mockRestore();
  });

  it("keeps filled text and both light/dark focus and accent text above contrast thresholds", () => {
    const rgb = (hex: string) => hex.replace("#", "").match(/../g)!.map(value => parseInt(value, 16));
    const luminance = (channels: number[]) => channels.map(value => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const contrast = (a: number[], b: number[]) => {
      const x = luminance(a), y = luminance(b);
      return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    };
    const palette = declarations(scoped.find(rule => declarations(rule)["--primary"])!);
    for (const token of ["--primary", "--primary-hover", "--primary-active"]) {
      expect(contrast(rgb(palette[token]), rgb(palette["--primary-foreground"]))).toBeGreaterThanOrEqual(4.5);
    }
    const dark = declarations(scoped.find(rule => rule.selector.includes('[data-dashboard-mode="dark"]'))!);
    expect(dark["--theme-primary-text"]).toBe("color-mix(in srgb, var(--primary) 45%, white)");
    expect(dark["--theme-primary-soft"]).toBe("color-mix(in srgb, var(--primary) 12%, var(--dashboard-dark-background))");
    const text = rgb(palette["--primary"]).map(channel => channel * .45 + 255 * .55);
    for (const surface of ["#0b0f17", "#111720"]) expect(contrast(text, rgb(surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(palette["--primary"]), rgb("#e2e8f0"))).toBeGreaterThanOrEqual(4.5);
    expect(dark["--ring"]).toBe("var(--theme-primary-text)");
  });
});
