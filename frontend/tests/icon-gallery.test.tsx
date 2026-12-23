import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { IconGallerySurface } from "@/components/dev/IconGallerySurface";
import { koochIconRegistry } from "@/components/KoochIcon";

const purposes = { undo: "Reverse the latest operation", calendar: "Open calendar" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());
const show = () => render(<IconGallerySurface purposes={purposes} unavailable={false} />);

it("keeps animation opt-in and previews only supported icons with local bounded duration controls", async () => {
  const storageWrite = vi.spyOn(Storage.prototype, "setItem");
  const view = show();
  const toggle = screen.getByRole("switch", { name: "پیش‌نمایش رسم آیکون" }) as HTMLInputElement;
  const duration = screen.getByRole("slider", { name: /مدت انیمیشن/ }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(duration.value).toBe("640");
  expect(duration.disabled).toBe(true);
  expect(duration.min).toBe("200"); expect(duration.max).toBe("1500");
  expect(document.querySelector("[data-icon-preview] svg")).toBeNull();
  const supported = screen.getByRole("article", { name: "آیکون navLightDashboard" });
  const cardClass = supported.className;
  const preview = within(supported).getByRole("group", { name: "پیش‌نمایش navLightDashboard" });
  const previewClass = preview.className;
  fireEvent.click(toggle);
  await waitFor(() => expect(document.querySelectorAll("[data-icon-preview] mask")).toHaveLength(20));
  expect(duration.disabled).toBe(false);
  expect((preview.firstElementChild as HTMLElement).style.getPropertyValue("--draw-time")).toBe("640ms");
  expect(preview.getAttribute("tabindex")).toBe("0");
  expect(preview.hasAttribute("data-kooch-icon-draw-trigger")).toBe(true);
  preview.focus(); expect(document.activeElement).toBe(preview);
  for (const milliseconds of [200, 1500]) {
    fireEvent.change(duration, { target: { value: String(milliseconds) } });
    expect((preview.firstElementChild as HTMLElement).style.getPropertyValue("--draw-time")).toBe(`${milliseconds}ms`);
    expect(supported.querySelector("code")?.textContent).toContain(`animationDuration={${milliseconds}}`);
  }
  fireEvent.change(screen.getByRole("combobox", { name: "اندازه" }), { target: { value: "xl" } });
  expect((preview.firstElementChild as HTMLElement).style.width).toBe("32px");
  expect((preview.firstElementChild as HTMLElement).style.height).toBe("32px");
  expect(supported.className).toBe(cardClass); expect(preview.className).toBe(previewClass);
  const unsupported = screen.getByRole("article", { name: "آیکون undo" });
  expect(unsupported.querySelector("svg")).toBeNull();
  expect(unsupported.querySelector<HTMLElement>('[style*="mask"]')!.style.mask).toContain(koochIconRegistry.undo.src);
  for (const label of ["ویرایش undo", "فایل آیکون undo", "حذف آیکون undo", "کپی نمونهٔ undo"]) {
    expect(within(unsupported).getByRole("button", { name: label })).toBeTruthy();
  }
  expect(screen.getByRole("button", { name: "افزودن آیکون" })).toBeTruthy();
  fireEvent.click(toggle);
  expect(document.querySelector("[data-icon-preview] svg")).toBeNull();
  expect(preview.hasAttribute("data-kooch-icon-draw-trigger")).toBe(false);
  expect(preview.hasAttribute("tabindex")).toBe(false);
  expect(storageWrite).not.toHaveBeenCalled(); storageWrite.mockRestore();
  view.unmount(); show();
  expect((screen.getByRole("slider", { name: /مدت انیمیشن/ }) as HTMLInputElement).value).toBe("640");
  expect((screen.getByRole("switch", { name: "پیش‌نمایش رسم آیکون" }) as HTMLInputElement).checked).toBe(false);
});

it("keeps replacement assets static instead of replaying obsolete artwork for the semantic name", async () => {
  const original = Object.getOwnPropertyDescriptor(koochIconRegistry, "navLightDashboard")!;
  try {
    Object.defineProperty(koochIconRegistry, "navLightDashboard", { ...original,
      value: { ...original.value, src: "/svgs/icon-replacement-fixture.svg" } });
    show();
    fireEvent.click(screen.getByRole("switch", { name: "پیش‌نمایش رسم آیکون" }));
    await waitFor(() => expect(document.querySelectorAll("[data-icon-preview] mask")).toHaveLength(19));
    const replaced = screen.getByRole("article", { name: "آیکون navLightDashboard" });
    expect(replaced.querySelector("svg")).toBeNull();
    expect(replaced.querySelector<HTMLElement>('[style*="mask"]')!.style.mask).toContain("icon-replacement-fixture.svg");
  } finally { Object.defineProperty(koochIconRegistry, "navLightDashboard", original); }
});

it("shows all 20 Light navigation registrations through the existing gallery search and category", () => {
  show();
  fireEvent.change(screen.getByRole("searchbox", { name: "جست‌وجوی آیکون" }), { target: { value: "navLight" } });
  fireEvent.change(screen.getByRole("combobox", { name: "دسته‌بندی" }), { target: { value: "navigation" } });
  expect(screen.getAllByRole("article")).toHaveLength(20);
  for (const [name, definition] of Object.entries(koochIconRegistry).filter(([name]) => name.startsWith("navLight"))) {
    expect(screen.getByRole("article", { name: `آیکون ${name}` }).querySelector<HTMLElement>('[style*="mask"]')?.style.mask).toContain(definition.src);
  }
});

it("reports endpoint errors without claiming a clipboard failure or copying an unverified path", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "این عملیات فقط از مبدأ محلی همین صفحهٔ توسعه مجاز است." }, { status: 403 })));
  render(<IconGallerySurface purposes={purposes} unavailable={false} folderPaths={{ undo: "C:\\fixture\\svgs" }} />);
  const card = screen.getByRole("article", { name: "آیکون undo" });
  fireEvent.click(within(card).getByText("⋮"));
  fireEvent.click(within(card).getByRole("button", { name: "کپی آدرس پوشه" }));
  await waitFor(() => expect(screen.getByText("این عملیات فقط از مبدأ محلی همین صفحهٔ توسعه مجاز است.")).toBeTruthy());
  expect(writeText).not.toHaveBeenCalled();
});

it("keeps folder actions disabled without a verified path and copies an authoritative refreshed directory", async () => {
  const folder = "C:\\fixture\\frontend\\public\\svgs";
  const writeText = vi.fn().mockResolvedValue(undefined);
  const fetch = vi.fn().mockResolvedValue(Response.json({ folderPath: folder }));
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  vi.stubGlobal("fetch", fetch);
  render(<IconGallerySurface purposes={purposes} unavailable={false} folderPaths={{ undo: folder }} />);
  fireEvent.click(screen.getByRole("switch", { name: "پیش‌نمایش رسم آیکون" }));
  const calendar = screen.getByRole("article", { name: "آیکون calendar" });
  fireEvent.click(within(calendar).getByText("⋮"));
  for (const label of ["کپی آدرس پوشه", "باز کردن پوشه"]) expect((within(calendar).getByRole("button", { name: label }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("searchbox", { name: "جست‌وجوی آیکون" }), { target: { value: "undo" } });
  const card = screen.getByRole("article", { name: "آیکون undo" });
  fireEvent.click(within(card).getByText("⋮"));
  fireEvent.click(within(card).getByRole("button", { name: "کپی آدرس پوشه" }));
  await waitFor(() => expect(screen.getByText("آدرس پوشه کپی شد")).toBeTruthy());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(folder);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ name: "undo", action: "copy" });
});

it("opens via the guarded endpoint, falls back to copying on failure and reports clipboard errors in Persian", async () => {
  const folder = "C:\\fixture\\frontend\\public\\svgs";
  const writeText = vi.fn().mockResolvedValue(undefined);
  const fetch = vi.fn().mockResolvedValue(Response.json({ folderPath: folder, opened: true }));
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } })); vi.stubGlobal("fetch", fetch);
  render(<IconGallerySurface purposes={purposes} unavailable={false} folderPaths={{ undo: folder }} />);
  const card = screen.getByRole("article", { name: "آیکون undo" });
  const open = () => { fireEvent.click(within(card).getByText("⋮")); fireEvent.click(within(card).getByRole("button", { name: "باز کردن پوشه" })); };
  open();
  await waitFor(() => expect(screen.getByText("درخواست باز کردن پوشه ارسال شد.")).toBeTruthy());
  expect(writeText).not.toHaveBeenCalled();
  fetch.mockImplementation(async () => Response.json({ folderPath: folder, opened: false }));
  open();
  await waitFor(() => expect(screen.getByText("باز کردن پوشه ممکن نشد؛ آدرس پوشه کپی شد.")).toBeTruthy());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(folder);
  writeText.mockRejectedValueOnce(new Error("denied")); open();
  await waitFor(() => expect(screen.getByText("عملیات انجام نشد؛ دسترسی کلیپ‌بورد و محیط محلی را بررسی کنید.")).toBeTruthy());
});

it("lists actual registry metadata and renders the real KoochIcon mask without another registry", () => {
  show();
  expect(screen.getAllByRole("article")).toHaveLength(Object.keys(koochIconRegistry).length);
  const undo = screen.getByRole("article", { name: "آیکون undo" });
  expect(within(undo).getByText("arrow-u-turn-up-left.svg")).toBeTruthy();
  expect(within(undo).getByText("Reverse the latest operation")).toBeTruthy();
  expect(undo.textContent).toContain("عملیات · آینه‌سازی در RTL");
  const icon = undo.querySelector<HTMLElement>('[style*="mask"]')!;
  expect(icon.style.mask).toContain(koochIconRegistry.undo.src);
  expect(icon.className).toContain("mirrorInRtl");
  expect(icon.getAttribute("aria-hidden")).toBe("true");
});

it("searches names, filenames and documented purpose, intersects categories and handles empty/cleared searches", () => {
  show();
  const search = screen.getByRole("searchbox", { name: "جست‌وجوی آیکون" });
  for (const value of ["UNDO", "arrow-u-turn-up-left.svg", "latest operation"]) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("article", { name: "آیکون undo" })).toBeTruthy();
  }
  fireEvent.change(screen.getByRole("combobox", { name: "دسته‌بندی" }), { target: { value: "files" } });
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  expect(screen.getByText("آیکونی مطابق جست‌وجو پیدا نشد.")).toBeTruthy();
  fireEvent.change(search, { target: { value: "" } });
  expect(screen.getAllByRole("article")).toHaveLength(Object.values(koochIconRegistry).filter(icon => icon.category === "files").length);
  fireEvent.change(screen.getByRole("combobox", { name: "دسته‌بندی" }), { target: { value: "all" } });
  expect(screen.getAllByRole("article")).toHaveLength(Object.keys(koochIconRegistry).length);
});

it("supports every actual named size and updates the copyable component example", () => {
  show();
  expect((screen.getByRole("combobox", { name: "اندازه" }) as HTMLSelectElement).value).toBe("lg");
  const articleClass = screen.getByRole("article", { name: "آیکون undo" }).className;
  const previewClass = screen.getByRole("article", { name: "آیکون undo" }).querySelector("[data-icon-preview]")!.className;
  for (const [size, dimension, pixels] of [["xs", "0.75rem", "12px"], ["sm", "1rem", "16px"], ["md", "1.25rem", "20px"], ["lg", "1.5rem", "24px"], ["xl", "2rem", "32px"]]) {
    fireEvent.change(screen.getByRole("combobox", { name: "اندازه" }), { target: { value: size } });
    const article = screen.getByRole("article", { name: "آیکون undo" });
    expect(article.querySelector<HTMLElement>('[style*="mask"]')?.style.getPropertyValue("--kooch-icon-size")).toBe(dimension);
    const icon = article.querySelector<HTMLElement>('[style*="mask"]')!;
    expect(getComputedStyle(icon).width).toBe(pixels); expect(getComputedStyle(icon).height).toBe(pixels);
    expect(article.className).toBe(articleClass); expect(article.querySelector("[data-icon-preview]")!.className).toBe(previewClass);
    expect(previewClass).toContain("h-16"); expect(previewClass).toContain("place-items-center");
    expect(article.querySelector("code")?.textContent).toContain(`size="${size}"`);
  }
});

it("groups every filtered icon once in compact responsive grids and keeps all management controls visible", () => {
  show();
  const names: string[] = [];
  for (const category of new Set(Object.values(koochIconRegistry).map(icon => icon.category))) {
    const labels = { actions: "عملیات", controls: "کنترل‌ها", navigation: "ناوبری", status: "وضعیت", files: "فایل‌ها" };
    const group = screen.getByRole("region", { name: `دستهٔ ${labels[category]}` });
    const articles = within(group).getAllByRole("article");
    expect(articles).toHaveLength(Object.values(koochIconRegistry).filter(icon => icon.category === category).length);
    const grid = articles[0].parentElement!;
    expect(grid.className).toContain("xl:grid-cols-6"); expect(grid.className).toContain("2xl:grid-cols-8");
    for (const article of articles) {
      const name = article.getAttribute("aria-label")!.replace("آیکون ", ""); names.push(name);
      expect(within(article).getByRole("heading", { level: 3, name }).className).toContain("h-10");
      for (const label of [`کپی نمونهٔ ${name}`, `ویرایش ${name}`, `فایل آیکون ${name}`, `حذف آیکون ${name}`]) {
        const button = within(article).getByRole("button", { name: label });
        expect(button.closest("details")).toBeNull();
      }
    }
  }
  expect(new Set(names).size).toBe(Object.keys(koochIconRegistry).length);
});

it("collapses verbose metadata by default and preserves examples and management state on disclosure", () => {
  show(); const article = screen.getByRole("article", { name: "آیکون undo" });
  const details = article.querySelector<HTMLDetailsElement>('details[dir="rtl"]')!;
  expect(details.open).toBe(false);
  expect(details.textContent).toContain("arrow-u-turn-up-left.svg");
  expect(details.textContent).toContain("Reverse the latest operation");
  fireEvent.click(within(article).getByText("جزئیات")); expect(details.open).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "اندازه" }), { target: { value: "xl" } });
  expect(details.open).toBe(true); expect(details.querySelector("code")!.textContent).toContain('size="xl"');
  fireEvent.click(within(article).getByText("جزئیات")); expect(details.open).toBe(false);
});

it("scopes Light/Dark, semantic colors and RTL/LTR locally without persisting user preferences", () => {
  const rootClass = document.documentElement.className;
  const storageWrite = vi.spyOn(Storage.prototype, "setItem");
  show();
  expect(screen.getByRole("main").classList.contains("dark")).toBe(false);
  fireEvent.change(screen.getByRole("combobox", { name: "پوسته" }), { target: { value: "dark" } });
  expect(screen.getByRole("main").classList.contains("dark")).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "رنگ معنایی" }), { target: { value: "success" } });
  expect(screen.getByRole("article", { name: "آیکون undo" }).querySelector<HTMLElement>('[style*="mask"]')?.className).toContain("text-[var(--theme-success)]");
  fireEvent.change(screen.getByRole("combobox", { name: "جهت پیش‌نمایش" }), { target: { value: "ltr" } });
  expect(screen.getByRole("region", { name: "پیش‌نمایش آیکون‌ها" }).getAttribute("dir")).toBe("ltr");
  fireEvent.change(screen.getByRole("combobox", { name: "پوسته" }), { target: { value: "light" } });
  expect(screen.getByRole("main").classList.contains("dark")).toBe(false);
  expect(document.documentElement.className).toBe(rootClass);
  expect(storageWrite).not.toHaveBeenCalled(); storageWrite.mockRestore();
  const css = readFileSync("app/globals.css", "utf8");
  expect(css).toMatch(/:root\s*\{[^}]*--theme-success:/);
  expect(css).toMatch(/\.dark,[^}]*--theme-success:/);
  expect(css).toMatch(/\.dark,[^}]*--background: var\(--dashboard-dark-background\)/);
});

it("copies the exact displayed API example and reports clipboard unavailability without hiding it", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  show();
  const article = screen.getByRole("article", { name: "آیکون undo" });
  fireEvent.click(within(article).getByRole("button", { name: "کپی نمونهٔ undo" }));
  await waitFor(() => expect(screen.getByText("نمونهٔ undo کپی شد.")).toBeTruthy());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(article.querySelector("code")?.textContent);
  writeText.mockRejectedValueOnce(new Error("unavailable"));
  fireEvent.click(within(article).getByRole("button", { name: "کپی نمونهٔ undo" }));
  await waitFor(() => expect(screen.getByText("کپی ممکن نیست؛ نمونه را دستی انتخاب و کپی کنید.")).toBeTruthy());
  expect(article.querySelector("code")?.className).toContain("select-text");
});

it("automatically includes newly registered names and identifies undocumented purposes", () => {
  Object.defineProperty(koochIconRegistry, "futureSample", { configurable: true, enumerable: true, value: { src: "/svgs/check.svg", category: "status" } });
  try {
    show();
    const article = screen.getByRole("article", { name: "آیکون futureSample" });
    expect(article.querySelector<HTMLElement>('[style*="mask"]')?.style.mask).toContain("/svgs/check.svg");
    expect(within(article).getByText("کاربرد این آیکون هنوز مستند نشده است.")).toBeTruthy();
  } finally { Reflect.deleteProperty(koochIconRegistry, "futureSample"); }
});

it("keeps icons usable when the optional documentation source is unavailable", () => {
  render(<IconGallerySurface purposes={{}} unavailable />);
  expect(screen.getByText("توضیحات کاربرد در دسترس نیست؛ خود آیکون‌ها از رجیستری نمایش داده می‌شوند.")).toBeTruthy();
  expect(screen.getAllByRole("article")).toHaveLength(Object.keys(koochIconRegistry).length);
});
