import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KoochIcon, koochIconRegistry, type KoochIconName } from "@/components/KoochIcon";

const imported = [
  "arrow-rotate-forward.svg", "arrow-rotate-left.svg", "arrow-square-left.svg",
  "arrow-square-right.svg", "arrow-u-turn-up-left.svg", "arrow-u-turn-up-right.svg",
  "bolt.svg", "check-square.svg", "check.svg", "circle-check.svg", "compress.svg",
  "copy.svg", "download.svg", "eraser.svg", "expand-alt.svg", "external-link.svg",
  "eye-slash.svg", "filter-slash.svg", "link.svg", "lock-keyhole.svg", "lock-open-alt.svg",
  "long-arrow-left.svg", "long-arrow-right.svg", "print.svg", "refresh.svg", "save.svg",
  "sort-up-down.svg", "upload.svg",
];

function parse(source: string) {
  return new DOMParser().parseFromString(source, "image/svg+xml");
}

function allSvgPaths(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? allSvgPaths(path) : entry.name.endsWith(".svg") ? [path] : [];
  });
}

// Conservative structural equivalence, not a proof of arbitrary path equivalence.
// Keep transforms, opacity, fill rules, viewBox and element ordering significant.
function geometry(element: Element): string {
  const attributes = Array.from(element.attributes)
    .filter(({ name }) => {
      if (["class", "id"].includes(name)) return false;
      return element.localName !== "svg" || !["width", "height", "xmlns"].includes(name);
    })
    .map(({ name, value }) => {
      const normalized = name === "d"
        ? (value.match(/[a-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? []).map((token) => Number.isFinite(Number(token)) ? String(Number(token)) : token).join(" ")
        : value.trim().replace(/\s+/g, " ");
      return `${name}=${normalized}`;
    }).sort();
  return `${element.localName}[${attributes.join(";")}](${Array.from(element.children).map(geometry).join("")})`;
}

describe("6F-18B canonical icon registry and assets", () => {
  it("preserves source geometry and all embedded text/comments without modifying candidates", () => {
    for (const filename of imported) {
      const source = readFileSync(`../icon-candidates/${filename}`, "utf8");
      const destination = readFileSync(`public/svgs/${filename}`, "utf8");
      // Text patching may normalize line endings and the final newline only.
      expect(destination.replace(/\r\n/g, "\n").trimEnd()).toBe(source.replace(/\r\n/g, "\n").trimEnd());
      expect(geometry(parse(destination).documentElement)).toBe(geometry(parse(source).documentElement));
    }
  });

  it("records the source inspection: 29 valid candidates, no exact duplicates, one different same-name history", () => {
    const sources = [...imported, "history.svg"].map((filename) => readFileSync(`../icon-candidates/${filename}`, "utf8"));
    expect(sources).toHaveLength(29);
    expect(new Set(sources).size).toBe(29);
    for (const source of sources) {
      const doc = parse(source);
      expect(doc.querySelector("parsererror")).toBeNull();
      expect(doc.documentElement.localName).toBe("svg");
    }
    expect(geometry(parse(sources[sources.length - 1]).documentElement)).not.toBe(geometry(parse(readFileSync("public/svgs/history.svg", "utf8")).documentElement));
  });

  it.each(imported)("validates imported monochrome SVG %s", (filename) => {
    const source = readFileSync(`public/svgs/${filename}`, "utf8");
    const doc = parse(source);
    expect(doc.querySelector("parsererror")).toBeNull();
    const svg = doc.documentElement;
    expect(svg.localName).toBe("svg");
    expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
    const size = ["download.svg", "upload.svg"].includes(filename) ? 48 : 640;
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${size} ${size}`);
    expect(svg.getAttribute("width")).toBe(String(size));
    expect(svg.getAttribute("height")).toBe(String(size));
    expect(svg.querySelectorAll("path").length).toBeGreaterThan(0);
    expect(svg.querySelector("script,foreignObject,image,style,use,animate,set,linearGradient,radialGradient")).toBeNull();
    for (const element of [svg, ...Array.from(svg.querySelectorAll("*"))]) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.name).not.toMatch(/^on|href$|style$/i);
        expect(attribute.value).not.toMatch(/url\(/i);
        if (["fill", "stroke"].includes(attribute.name)) expect(["#212121", "none"]).toContain(attribute.value);
      }
    }
    expect(Object.values(koochIconRegistry).some(({ src }) => src === `/svgs/${filename}`)).toBe(true);
  });

  it("resolves every semantic name through the same renderer with a valid category and existing asset", () => {
    const names = Object.keys(koochIconRegistry) as KoochIconName[];
    expect(names).toHaveLength(77);
    const { container } = render(<>{names.map((name) => <KoochIcon key={name} name={name} />)}</>);
    names.forEach((name, index) => {
      const definition = koochIconRegistry[name];
      expect(["actions", "controls", "navigation", "status", "files"]).toContain(definition.category);
      expect(definition.src).toMatch(/^\/svgs\/(?:navigation\/light\/)?[a-z0-9-]+\.svg$/);
      expect(parse(readFileSync(`public${definition.src}`, "utf8")).querySelector("parsererror")).toBeNull();
      expect((container.children[index] as HTMLElement).style.mask).toContain(definition.src);
    });
  });

  it("does not introduce exact or structurally equivalent asset duplicates", () => {
    const assets = allSvgPaths("public/svgs").map((path) => {
      const source = readFileSync(path, "utf8");
      return { path, source, geometry: geometry(parse(source).documentElement) };
    });
    for (const filename of imported) {
      const asset = assets.find(({ path }) => path === join("public/svgs", filename))!;
      expect(assets.filter((other) => other.source === asset.source).map(({ path }) => path)).toEqual([asset.path]);
      expect(assets.filter((other) => other.geometry === asset.geometry).map(({ path }) => path)).toEqual([asset.path]);
    }
  });

  it("keeps Undo, Redo, Refresh, Reset and History distinct and reuses approved history geometry", () => {
    const paths = ["undo", "redo", "refresh", "reset", "history"].map((name) => koochIconRegistry[name as KoochIconName].src);
    expect(new Set(paths).size).toBe(5);
    expect(koochIconRegistry.history.src).toBe("/svgs/history.svg");
    const history = parse(readFileSync("public/svgs/history.svg", "utf8"));
    expect(history.querySelectorAll("path")).toHaveLength(2);
    expect(history.querySelector('path[opacity=".4"]')).not.toBeNull();
    expect(koochIconRegistry.reset.src).toBe("/svgs/repeat-3.svg");
  });

  it("mirrors logical directional additions but retains physical direction and all legacy defaults", () => {
    const names: KoochIconName[] = ["undo", "redo", "previous", "next", "arrowLeft", "arrowRight", "rotateLeft", "rotateRight", "externalLink", "history", "reset", "logout"];
    const { container } = render(<div dir="rtl">{names.map((name) => <KoochIcon key={name} name={name} />)}<KoochIcon name="undo" mirrorInRtl={false} /></div>);
    const icons = container.querySelectorAll("span");
    names.forEach((name, index) => expect(icons[index].className.includes("mirrorInRtl")).toBe(["undo", "redo", "previous", "next"].includes(name)));
    expect(icons[names.length].className).not.toContain("mirrorInRtl");
  });
});

describe("6F-18D1 independently registered Light navigation icons", () => {
  const lightIcons = [
    ["navLightDashboard", "gauge-high"], ["navLightProperties", "hotel"],
    ["navLightAdministrators", "user-gear"], ["navLightPropertyMembers", "building-user"],
    ["navLightGuests", "user-group-simple"], ["navLightReviews", "comments-alt"],
    ["navLightAmenities", "concierge-bell"], ["navLightSiteSettings", "gear-complex-code"],
    ["navLightBookingSettings", "folder-gear"], ["navLightReservations", "calendar-circle-user"],
    ["navLightTasks", "tasks"], ["navLightPromotions", "gift-card"],
    ["navLightReports", "pie-chart"], ["navLightActivity", "history"],
    ["navLightSettlements", "receipt"], ["navLightWithdrawals", "money-bill-transfer"],
    ["navLightSettings", "screwdriver-wrench"], ["navLightGifts", "gifts"],
    ["navLightHouseBuilding", "house-building"], ["navLightUserBeardBolt", "user-beard-bolt"],
  ] as const;

  it("keeps exactly 20 new independent navigation meanings and 57 legacy mappings", () => {
    expect(Object.keys(koochIconRegistry).filter(name => name.startsWith("navLight")).sort()).toEqual(lightIcons.map(([name]) => name).sort());
    expect(Object.keys(koochIconRegistry).filter(name => !name.startsWith("navLight"))).toHaveLength(57);
    expect(koochIconRegistry.history.src).toBe("/svgs/history.svg");
  });

  it.each(lightIcons)("validates and renders %s using the original nested %s.svg", (name, filename) => {
    const definition = koochIconRegistry[name];
    expect(definition).toEqual({ src: `/svgs/navigation/light/${filename}.svg`, category: "navigation", mirrorInRtl: false });
    const svg = parse(readFileSync(`public${definition.src}`, "utf8"));
    expect(svg.querySelector("parsererror")).toBeNull();
    expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 640 640");
    expect(svg.querySelector("script,foreignObject,image,style,use,animate,set,linearGradient,radialGradient")).toBeNull();
    const { container } = render(<div dir="rtl"><KoochIcon name={name} size="sm" /></div>);
    const icon = container.querySelector<HTMLElement>('[style*="mask"]')!;
    expect(icon.style.mask).toContain(definition.src);
    expect(icon.className).not.toContain("mirrorInRtl");
  });
});
