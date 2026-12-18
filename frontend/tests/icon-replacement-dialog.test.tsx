import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IconReplacementDialog } from "@/components/dev/IconReplacementDialog";
import { IconGallerySurface } from "@/components/dev/IconGallerySurface";
import type { IconAssetReview, IconMetadata, IconReplacementInfo } from "@/scripts/icon-import-server.mjs";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
const fetcher = vi.fn();
const before: IconMetadata = { name: "undo", src: "/svgs/previous.svg", category: "actions", usage: "Original purpose", mirrorInRtl: true, licenseReview: "Original review" };
const preview = "data:image/svg+xml;base64,PHN2Zy8+";
const info = (extra: Partial<IconReplacementInfo> = {}): IconReplacementInfo => ({ metadata: before, preview, rollbackAvailable: true, assetLicenseReview: null, ...extra });
const review = (extra: Partial<IconAssetReview> = {}): IconAssetReview => ({
  sessionId: "owned-session", reviewHash: "server-hash", expiresAt: "later", kind: "replacement", before, after: { ...before, src: "/svgs/icon-contenthash.svg" },
  operationId: "op", noChange: false, licenseReview: "MIT replacement reviewed", beforePreview: preview, afterPreview: preview,
  references: [{ file: "frontend/Usage.tsx", line: 12, kind: "static icon name", text: 'name="undo"' }, { file: "frontend/Direct.tsx", line: 2, kind: "unchanged asset path", text: before.src }],
  sharedAssets: ["sharedUndo"], unresolved: [{ file: "frontend/Dynamic.tsx", line: 6, reason: "Dynamic name" }], ...extra,
});
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
function show() {
  vi.stubGlobal("fetch", fetcher); fetcher.mockResolvedValueOnce(json(info()));
  const onClose = vi.fn(), onSaved = vi.fn();
  return { ...render(<IconReplacementDialog name="undo" onClose={onClose} onSaved={onSaved} />), onClose, onSaved };
}
async function choose() {
  await screen.findByLabelText("فایل SVG جایگزین");
  fireEvent.change(screen.getByLabelText("فایل SVG جایگزین"), { target: { files: [new File(['<svg/>'], "new.svg", { type: "image/svg+xml" })] } });
  fireEvent.change(screen.getByLabelText(/^بررسی مجوز فایل جایگزین/), { target: { value: "MIT replacement reviewed" } });
}
async function stage(result = review()) {
  await choose(); fetcher.mockResolvedValueOnce(json(result));
  fireEvent.click(screen.getByRole("button", { name: "بررسی جایگزینی" }));
  await screen.findByRole("checkbox", { name: /مجوز و اثر جایگزینی/ });
}

it("keeps raw uploads out of previews and requires both file and license before server review", async () => {
  show(); await screen.findByLabelText("فایل SVG جایگزین");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "replacementInfo", name: "undo" });
  expect((screen.getByRole("button", { name: "بررسی جایگزینی" }) as HTMLButtonElement).disabled).toBe(true);
  const comparison = screen.getByRole("region", { name: "مقایسهٔ فایل‌ها" });
  expect(comparison.querySelectorAll('[style*="mask"]')).toHaveLength(5);
  await choose();
  expect(comparison.querySelectorAll('[style*="mask"]')).toHaveLength(5);
  expect(comparison.querySelector("svg")).toBeNull(); expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(json(review()));
  fireEvent.click(screen.getByRole("button", { name: "بررسی جایگزینی" })); await screen.findByText("frontend/Usage.tsx:12");
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "stageReplacement", name: "undo", file: { filename: "new.svg", base64: btoa("<svg/>") }, licenseReview: "MIT replacement reviewed" });
});

it("compares validated masks at all sizes with semantic color, theme and direction controls and reviews dependencies", async () => {
  show(); await stage();
  const comparison = screen.getByRole("region", { name: "مقایسهٔ فایل‌ها" });
  const icons = comparison.querySelectorAll<HTMLElement>('[style*="mask"]'); expect(icons).toHaveLength(10);
  expect([...icons].slice(0, 5).map(icon => icon.style.getPropertyValue("--kooch-icon-size"))).toEqual(["0.75rem", "1rem", "1.25rem", "1.5rem", "2rem"]);
  expect([...icons].every(icon => icon.className.includes("mirrorInRtl"))).toBe(true);
  fireEvent.change(screen.getByLabelText("رنگ مقایسه"), { target: { value: "warning" } });
  expect(comparison.querySelector(".text-warning")).not.toBeNull();
  fireEvent.change(screen.getByLabelText("جهت مقایسه"), { target: { value: "ltr" } }); expect(comparison.dir).toBe("ltr");
  fireEvent.change(screen.getByLabelText("پوستهٔ مقایسه"), { target: { value: "dark" } });
  expect(comparison.closest(".dark")).not.toBeNull();
  expect(within(screen.getByRole("region", { name: "دارایی مشترک" })).getByText("sharedUndo")).toBeTruthy();
  expect(screen.getByText(/مسیر مستقیم؛ فایل قبلی/)).toBeTruthy();
  expect(screen.getByText("frontend/Dynamic.tsx:6")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("requires explicit confirmation and applies only the frozen owned server plan once while pending", async () => {
  const view = show(); await stage();
  const button = screen.getByRole("button", { name: "تأیید و اعمال" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true); fireEvent.click(button); expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("checkbox", { name: /مجوز و اثر جایگزینی/ }));
  let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  fireEvent.click(button); fireEvent.click(button);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: "applyAsset", sessionId: "owned-session", reviewHash: "server-hash", confirmed: true });
  expect(view.onSaved).not.toHaveBeenCalled(); resolve(json({ changed: 4, idempotent: false }));
  await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1)); expect(view.onClose).toHaveBeenCalledTimes(1);
});

it("reviews rollback separately, without another upload, and requires confirmation before restoring", async () => {
  const view = show(); await screen.findByRole("button", { name: "بررسی بازگردانی فایل قبلی" });
  fetcher.mockResolvedValueOnce(json(review({ kind: "rollback" })));
  fireEvent.click(screen.getByRole("button", { name: "بررسی بازگردانی فایل قبلی" }));
  await screen.findByRole("checkbox", { name: "بازگردانی نگاشت قبلی را تأیید می‌کنم." });
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "stageRollback", name: "undo" });
  expect((screen.getByRole("button", { name: "تأیید و اعمال" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "بازگردانی نگاشت قبلی را تأیید می‌کنم." }));
  fetcher.mockResolvedValueOnce(json({ changed: 3, idempotent: false })); fireEvent.click(screen.getByRole("button", { name: "تأیید و اعمال" }));
  await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1));
});

it("preserves file/license on back, rejects oversize files locally and blocks same-asset apply", async () => {
  show(); await stage(); fireEvent.click(screen.getByRole("button", { name: "بازگشت به بررسی" }));
  expect((screen.getByLabelText(/^بررسی مجوز فایل جایگزین/) as HTMLTextAreaElement).value).toBe("MIT replacement reviewed");
  expect(screen.getByText("new.svg")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("فایل SVG جایگزین"), { target: { files: [new File(["x".repeat(256 * 1024 + 1)], "big.svg")] } });
  expect(screen.getByRole("alert").textContent).toContain("۲۵۶"); expect(fetcher).toHaveBeenCalledTimes(2);
  await stage(review({ noChange: true }));
  expect((screen.getByRole("button", { name: "تأیید و اعمال" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("checkbox", { name: /مجوز و اثر جایگزینی/ }) as HTMLInputElement).disabled).toBe(true);
});

it("preserves a stale review error without automatic retry, mutation or success callbacks", async () => {
  const view = show(); await stage(); fireEvent.click(screen.getByRole("checkbox", { name: /مجوز و اثر جایگزینی/ }));
  fetcher.mockResolvedValueOnce(json({ error: "طرح کهنه شده است؛ دوباره بررسی کنید." }, false));
  fireEvent.click(screen.getByRole("button", { name: "تأیید و اعمال" }));
  expect((await screen.findByRole("alert")).textContent).toContain("طرح کهنه");
  expect(fetcher).toHaveBeenCalledTimes(3); expect(view.onSaved).not.toHaveBeenCalled(); expect(view.onClose).not.toHaveBeenCalled();
});

it("ignores late responses after the selected icon changes", async () => {
  vi.stubGlobal("fetch", fetcher);
  let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const props = { onClose: vi.fn(), onSaved: vi.fn() };
  const view = render(<IconReplacementDialog name="undo" {...props} />);
  fetcher.mockResolvedValueOnce(json(info({ metadata: { ...before, name: "other", src: "/svgs/other.svg" }, rollbackAvailable: false })));
  view.rerender(<IconReplacementDialog name="other" {...props} />);
  await screen.findByText("/svgs/other.svg"); resolve(json(info()));
  await waitFor(() => expect(screen.queryByText("/svgs/previous.svg")).toBeNull());
  expect(screen.queryByRole("button", { name: "بررسی بازگردانی فایل قبلی" })).toBeNull();
});

it("opens replacement on demand in the gallery and refreshes only after an approved successful apply", async () => {
  vi.stubGlobal("fetch", fetcher); render(<IconGallerySurface purposes={{}} unavailable={false} />);
  expect(fetcher).not.toHaveBeenCalled(); fetcher.mockResolvedValueOnce(json(info()));
  fireEvent.click(screen.getByRole("button", { name: "فایل آیکون undo" })); await stage();
  expect(mocks.refresh).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("checkbox", { name: /مجوز و اثر جایگزینی/ }));
  fetcher.mockResolvedValueOnce(json({ changed: 4, idempotent: false })); fireEvent.click(screen.getByRole("button", { name: "تأیید و اعمال" }));
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
});
