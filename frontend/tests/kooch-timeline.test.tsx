import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { KoochTimeline } from "@/components/KoochTimeline";

describe("shared Kooch timeline", () => {
  it.each(["horizontal", "vertical"] as const)("keeps every event a single unit in %s orientation", orientation => {
    render(<KoochTimeline orientation={orientation} label="رویدادها" items={[
      { id: "one", title: "عنوان بلند برای یک رویداد", timestamp: <time dateTime="2030-01-01">زمان یک</time>, status: "در انتظار", actor: "مدیر", description: "توضیح چندخطی\nجزئیات" },
      { id: "two", title: "کوتاه", timestamp: <time dateTime="2030-01-02">زمان دو</time> },
    ]} />);
    const list = screen.getByRole("list", { name: "رویدادها" });
    expect(list.getAttribute("dir")).toBe("rtl");
    expect(list.getAttribute("data-orientation")).toBe(orientation);
    const items = within(list).getAllByRole("listitem");
    expect(items.map(item => item.children[0].textContent)).toEqual(["عنوان بلند برای یک رویداد", "کوتاه"]);
    expect(items[0].children).toHaveLength(3);
    expect(items[0].children[1].getAttribute("aria-hidden")).toBe("true");
    expect(Array.from(items[0].children[2].children).map(row => row.textContent)).toEqual(["زمان یک", "در انتظار", "مدیر", "توضیح چندخطی\nجزئیات"]);
    expect(items[1].children[2].children).toHaveLength(1);
    expect(list.querySelectorAll("[data-timeline-connector]")).toHaveLength(1);
    expect(items[1].querySelector("[data-timeline-connector]")).toBeNull();
  });

  it("draws no connector for a single event and does not invent optional metadata", () => {
    render(<KoochTimeline label="رویداد" items={[{ id: "one", title: "ثبت", status: null, actor: " ", description: "" }]} />);
    const item = screen.getByRole("listitem");
    expect(item.querySelector("[data-timeline-connector]")).toBeNull();
    expect(item.children[2].childElementCount).toBe(0);
  });

  it("aligns horizontal marker lanes using shared rows instead of fixed title or metadata heights", () => {
    const css = readFileSync(resolve(process.cwd(), "components/KoochTimeline.module.css"), "utf8");
    expect(css).toContain("grid-template-rows: auto 1.5rem auto");
    expect(css).toContain("grid-template-rows: subgrid");
    expect(css).toContain("align-self: end");
    expect(css).toContain("inset-inline-start: 50%");
    expect(css).toContain("overflow-x: auto");
    expect(css).not.toContain("@media");
  });
});
