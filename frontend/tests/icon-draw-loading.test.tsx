import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const loading = vi.hoisted(() => ({
  imports: vi.fn(), definitions: vi.fn(), release: null as null | (() => void),
}));
vi.mock("@/components/KoochDrawIcon", async importOriginal => {
  loading.imports();
  await new Promise<void>(resolve => { loading.release = resolve; });
  return importOriginal();
});
vi.mock("@/components/icon-draw-definitions", async importOriginal => {
  loading.definitions();
  return importOriginal();
});
import { KoochIcon } from "@/components/KoochIcon";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";

describe("draw module isolation", () => {
  it("keeps value-import paths to the renderer/data behind a dynamic import", () => {
    for (const file of ["KoochIcon.tsx", "KoochSvgIcon.tsx", "KoochAsyncDrawIcon.tsx"]) {
      const source = ts.createSourceFile(file, readFileSync(`components/${file}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const eager = source.statements.filter(ts.isImportDeclaration).filter(statement => !statement.importClause?.isTypeOnly)
        .map(statement => (statement.moduleSpecifier as ts.StringLiteral).text);
      expect(eager).not.toContain("./KoochDrawIcon");
      expect(eager).not.toContain("./icon-draw-definitions");
    }
    expect(readFileSync("components/KoochAsyncDrawIcon.tsx", "utf8")).toContain('import("./KoochDrawIcon")');
  });

  it("does not load animation modules for static/unsupported consumers or during SSR", () => {
    const view = render(<><KoochIcon name="navLightDashboard" /><KoochIcon name="navLightGuests" animation="none" />
      <KoochIcon name="undo" animation="draw" /><KoochSvgIcon src="/svgs/info.svg" /></>);
    expect(view.container.querySelector("svg")).toBeNull();
    expect(loading.imports).not.toHaveBeenCalled();
    expect(loading.definitions).not.toHaveBeenCalled();
    const html = renderToString(<KoochIcon name="navLightGuests" animation="draw" aria-label="مهمانان" />);
    expect(html).toContain("user-group-simple.svg");
    expect(html).not.toContain("<svg");
    expect(loading.imports).not.toHaveBeenCalled();
    view.unmount();
  });

  it("hydrates the static fallback, shares one request, and retains size and labels after loading", async () => {
    const ui = <button data-kooch-icon-draw-trigger aria-label="مهمانان"><KoochIcon name="navLightGuests" animation="draw"
      size="sm" animationDuration={800} aria-label="نماد مهمان" mirrorInRtl className="custom-icon"
      style={{ width: 18, height: 18, color: "var(--theme-primary)" }} /></button>;
    const host = document.createElement("div");
    host.innerHTML = renderToString(ui);
    document.body.append(host);
    const serverHtml = host.innerHTML;
    const recoverable = vi.fn();
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(host, ui, { onRecoverableError: recoverable }); });
    await waitFor(() => expect(loading.imports).toHaveBeenCalledTimes(1));
    expect(host.innerHTML).toBe(serverHtml);
    expect(loading.definitions).not.toHaveBeenCalled();
    const before = screen.getByRole("img", { name: "نماد مهمان" });
    expect(before.style.width).toBe("18px");
    expect(before.style.height).toBe("18px");
    expect(before.style.verticalAlign).toBe("middle");
    const additional = render(<><KoochIcon name="navLightDashboard" animation="draw" />
      <KoochIcon name="navLightProperties" animation="draw" /></>);
    expect(additional.container.querySelector("svg")).toBeNull();
    const removed = render(<KoochIcon name="navLightTasks" animation="draw" />);
    removed.unmount();
    expect(loading.imports).toHaveBeenCalledTimes(1);
    await act(async () => { loading.release!(); });
    await waitFor(() => expect(host.querySelector("mask")).not.toBeNull());
    expect(additional.container.querySelectorAll("mask")).toHaveLength(2);
    const after = screen.getByRole("img", { name: "نماد مهمان" });
    expect(after.style.width).toBe(before.style.width);
    expect(after.style.height).toBe(before.style.height);
    expect(after.style.getPropertyValue("--kooch-icon-size")).toBe("1rem");
    expect(after.style.getPropertyValue("--draw-time")).toBe("800ms");
    expect(after.className).toContain("custom-icon");
    expect(after.className).toContain("mirrorInRtl");
    expect(loading.definitions).toHaveBeenCalledTimes(1);
    const parent = screen.getByRole("button", { name: "مهمانان" });
    fireEvent.mouseEnter(parent); fireEvent.mouseLeave(parent); parent.focus();
    const later = render(<KoochIcon name="navLightDashboard" animation="draw" />);
    await waitFor(() => expect(later.container.querySelector("mask")).not.toBeNull());
    expect(loading.imports).toHaveBeenCalledTimes(1);
    expect(loading.definitions).toHaveBeenCalledTimes(1);
    expect(recoverable).not.toHaveBeenCalled();
    later.unmount(); additional.unmount();
    await act(async () => { root.unmount(); });
    host.remove();
  });
});
