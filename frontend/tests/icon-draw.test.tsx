import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KoochIcon, koochIconRegistry, type KoochIconName } from "@/components/KoochIcon";
import { KoochDrawIcon } from "@/components/KoochDrawIcon";
import { iconDrawDefinitions } from "@/components/icon-draw-definitions";

const names = (Object.keys(koochIconRegistry) as KoochIconName[]).filter(name => name.startsWith("navLight"));

describe("optional icon draw animation", () => {
  it("keeps default, explicitly static and unsupported icons on the original renderer", () => {
    const { container } = render(<><KoochIcon name="navLightDashboard" /><KoochIcon name="navLightGuests" animation="none" />
      <KoochIcon name="undo" animation="draw" /></>);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.children).toHaveLength(3);
    expect((container.firstElementChild as HTMLElement).style.mask).toContain("gauge-high.svg");
  });

  it.each(names)("preserves original artwork and approved traces for %s", async name => {
    const src = koochIconRegistry[name].src;
    const key = src.split("/").pop()!.replace(".svg", "");
    const definition = iconDrawDefinitions[key];
    const original = new DOMParser().parseFromString(readFileSync(`public${src}`, "utf8"), "image/svg+xml");
    expect(definition.paths).toEqual(Array.from(original.querySelectorAll("path"), path => path.getAttribute("d")));
    const { container } = render(<KoochIcon name={name} animation="draw" />);
    await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe(definition.viewBox);
    const traces = container.querySelectorAll("mask path");
    expect(traces).toHaveLength(definition.traces.length);
    definition.traces.forEach((trace, index) => {
      expect(traces[index].getAttribute("d")).toBe(trace.d);
      expect(traces[index].getAttribute("stroke-width")).toBe(String(trace.width));
      expect((traces[index] as SVGElement).style.getPropertyValue("--draw-start")).toBe(String(trace.delay));
      expect((traces[index] as SVGElement).style.getPropertyValue("--draw-span")).toBe(String(trace.duration));
    });
    expect(container.querySelector("g")?.getAttribute("fill")).toBe("currentColor");
  });

  it("contains exactly twenty definitions and never creates conflicting mask IDs", async () => {
    expect(Object.keys(iconDrawDefinitions)).toHaveLength(20);
    // Frozen digest of the supplied draw-icons.js object: includes every path,
    // reveal width, delay, duration and ordering, without a runtime source dependency.
    expect(createHash("sha256").update(JSON.stringify(iconDrawDefinitions)).digest("hex"))
      .toBe("f99fae0c3916019fe763c22a3ffc62cef1fb2be337183f4f7975327929b0d535");
    const { container } = render(<><KoochIcon name="navLightGuests" animation="draw" /><KoochIcon name="navLightGuests" animation="draw" /></>);
    await waitFor(() => expect(container.querySelectorAll("mask")).toHaveLength(2));
    const ids = Array.from(container.querySelectorAll("mask"), mask => mask.id);
    expect(new Set(ids).size).toBe(2);
    container.querySelectorAll("g").forEach((group, index) => expect(group.getAttribute("mask")).toBe(`url(#${ids[index]})`));
  });

  it("preserves dimensions, direction overrides, duration, labels and decorative semantics", async () => {
    const { container } = render(<><KoochIcon name="navLightGuests" animation="draw" size="sm" animationDuration={900}
      mirrorInRtl aria-label="مهمانان" style={{ color: "var(--theme-primary)" }} />
      <KoochIcon name="navLightDashboard" animation="draw" animationDuration={-1} /></>);
    await waitFor(() => expect(container.querySelectorAll("mask")).toHaveLength(2));
    const named = screen.getByRole("img", { name: "مهمانان" });
    expect(named.style.getPropertyValue("--draw-time")).toBe("900ms");
    expect(named.style.getPropertyValue("--kooch-icon-size")).toBe("1rem");
    expect(named.className).toContain("mirrorInRtl");
    expect(container.children[1].getAttribute("aria-hidden")).toBe("true");
    expect((container.children[1] as HTMLElement).style.getPropertyValue("--draw-time")).toBe("640ms");
    expect(container.querySelectorAll('svg[aria-hidden="true"][focusable="false"]')).toHaveLength(2);
    expect(container.querySelector("[tabindex]")).toBeNull();
  });

  it("falls back to the static asset if no definition exists", () => {
    const { container } = render(<KoochDrawIcon src="/svgs/unknown.svg" animationDuration={640} aria-label="آیکون" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByRole("img", { name: "آیکون" }).style.mask).toContain("unknown.svg");
  });

  it("uses one-shot CSS with exact source easing, explicit parent hover/focus and reduced-motion fallback", () => {
    const css = readFileSync("components/KoochDrawIcon.module.css", "utf8");
    expect(css).toContain("prefers-reduced-motion: no-preference");
    expect(css).toContain("@supports");
    expect(css).toContain("data-kooch-icon-draw-trigger");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("cubic-bezier(.36,.08,.28,.98)");
    expect(css).toContain("7%, 83%");
    expect(css).not.toContain("infinite");
    expect(css).toContain("opacity: 0");
  });
});
