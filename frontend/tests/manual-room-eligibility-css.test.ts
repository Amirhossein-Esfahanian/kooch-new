import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";
import tailwind from "tailwindcss";
import { expect, it } from "vitest";
import config from "../tailwind.config";

it("generates warning colors from the real theme tokens and keeps full row borders in both themes", async () => {
  const generated = await postcss([tailwind({ ...config, content: [{ raw: "border-warning text-warning text-destructive", extension: "html" }] })])
    .process("@tailwind utilities;", { from: undefined });
  const declarations = (selector: string) => {
    const values: string[] = [];
    generated.root.walkRules(selector, rule => { rule.walkDecls(declaration => { values.push(`${declaration.prop}:${declaration.value}`); }); });
    return values;
  };
  expect(declarations(".border-warning")).toContain("border-color:var(--theme-warning)");
  expect(declarations(".text-warning")).toContain("color:var(--theme-warning)");
  expect(declarations(".text-destructive")).toContain("color:var(--destructive)");
  const globals = postcss.parse(readFileSync(resolve("app/globals.css"), "utf8"));
  for (const selector of [":root", ".dark"]) {
    let warning = "";
    globals.walkRules(rule => { if (rule.selector.split(",").map(item => item.trim()).includes(selector)) {
      rule.walkDecls("--theme-warning", declaration => { warning = declaration.value; });
    } });
    expect(warning).not.toBe("");
  }
  const rows = postcss.parse(readFileSync(resolve("components/reservations/ManualReservationDialog.module.css"), "utf8"));
  rows.walkRules(".roomOption", rule => {
    expect(rule.nodes.some(node => node.type === "decl" && node.prop === "border" && node.value === "1px solid var(--border)")).toBe(true);
    expect(rule.nodes.some(node => node.type === "decl" && node.prop === "border-block-end")).toBe(false);
    expect(rule.nodes.some(node => node.type === "decl" && node.prop === "flex-wrap" && node.value === "nowrap")).toBe(true);
  });
  let gap = "";
  rows.walkRules(rule => { if (rule.selector.includes("[data-inline-options]")) rule.walkDecls("gap", declaration => { gap = declaration.value; }); });
  expect(gap).toBe(".5rem");
  let columns = "";
  rows.walkRules(".roomControls", rule => { rule.walkDecls("grid-template-columns", declaration => { columns = declaration.value; }); });
  expect(columns).toBe("var(--room-control-size) 1.5rem var(--room-control-size)");
  for (const [status, token] of [["Normal", "--theme-success"], ["Exceptional", "--theme-warning"], ["Invalid", "--destructive"]]) {
    let color = "";
    rows.walkRules(`.roomOption[data-eligibility="${status}"]`, rule => { rule.walkDecls("border-color", declaration => { color = declaration.value; }); });
    expect(color).toBe(`var(${token})`);
  }
});
