import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IconEditDialog } from "@/components/dev/IconEditDialog";
import { IconGallerySurface } from "@/components/dev/IconGallerySurface";
import type { IconMetadata, IconEditReview } from "@/scripts/icon-import-server.mjs";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
const fetcher = vi.fn();
const before: IconMetadata = { name: "turnBack", src: "/svgs/fixed.svg", category: "actions", usage: "Old purpose", mirrorInRtl: false, licenseReview: "" };
const after: IconMetadata = { ...before, name: "returnLast", category: "controls", usage: "New purpose", mirrorInRtl: true, licenseReview: "MIT; fixture reviewed" };
const review = (extra: Partial<IconEditReview> = {}): IconEditReview => ({
  sessionId: "private-session", reviewHash: "server-hash", expiresAt: "later", before, after, preview: "data:image/svg+xml;base64,PHN2Zy8+", blockers: [],
  affectedFiles: ["frontend/components/KoochIcon.tsx", "frontend/Usage.tsx", "docs/KoochIcons.md"],
  references: [{ file: "frontend/Usage.tsx", line: 12, kind: "static icon name", text: '"turnBack"' }], ...extra,
});
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
function show() {
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockResolvedValueOnce(json({ metadata: before, preview: review().preview }));
  const onClose = vi.fn(), onSaved = vi.fn();
  return { ...render(<IconEditDialog name="turnBack" onClose={onClose} onSaved={onSaved} />), onClose, onSaved };
}
async function fill() {
  await screen.findByLabelText(/^نام معنایی turnBack/);
  fireEvent.change(screen.getByLabelText(/^نام معنایی turnBack/), { target: { value: after.name } });
  fireEvent.change(screen.getByLabelText("دسته‌بندی turnBack"), { target: { value: after.category } });
  fireEvent.change(screen.getByLabelText(/^کاربرد turnBack/), { target: { value: after.usage } });
  fireEvent.change(screen.getByLabelText(/^بررسی مجوز turnBack/), { target: { value: after.licenseReview } });
  fireEvent.click(screen.getByRole("checkbox", { name: "آینه‌سازی در RTL — turnBack" }));
}
async function stage(result = review()) {
  fetcher.mockResolvedValueOnce(json(result));
  fireEvent.click(screen.getByRole("button", { name: "بررسی تغییرات" }));
  await screen.findByRole("region", { name: "مقایسهٔ قبل و بعد" });
}

it("loads authoritative metadata, keeps unknown license blank and previews RTL edits before any plan/apply", async () => {
  show(); await screen.findByLabelText(/^نام معنایی turnBack/);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "metadata", name: "turnBack" });
  expect((screen.getByLabelText(/^بررسی مجوز turnBack/) as HTMLTextAreaElement).value).toBe("");
  expect((screen.getByRole("button", { name: "بررسی تغییرات" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "آینه‌سازی در RTL — turnBack" }));
  const preview = screen.getByLabelText("پیش‌نمایش تغییر جهت در RTL");
  expect(preview.getAttribute("dir")).toBe("rtl");
  const icons = preview.querySelectorAll<HTMLElement>('[style*="mask"]');
  expect(icons[0].className).not.toContain("mirrorInRtl"); expect(icons[1].className).toContain("mirrorInRtl");
  expect(fetcher).toHaveBeenCalledTimes(1); expect(screen.queryByLabelText("src")).toBeNull();
});

it("shows before/after and affected references, then applies the frozen server plan only after explicit confirmation", async () => {
  const view = show(); await fill(); await stage();
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ action: "stageEdit", originalName: "turnBack", choice: {
    name: after.name, category: after.category, usage: after.usage, mirrorInRtl: after.mirrorInRtl, licenseReview: after.licenseReview,
  } });
  const diff = screen.getByRole("region", { name: "مقایسهٔ قبل و بعد" });
  expect(within(diff).getByText("Old purpose")).toBeTruthy(); expect(within(diff).getByText("New purpose")).toBeTruthy();
  expect(screen.getByText("frontend/Usage.tsx:12")).toBeTruthy(); expect(screen.getByText("frontend/components/KoochIcon.tsx")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(2);
  let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const button = screen.getByRole("button", { name: "تأیید و اعمال" }); fireEvent.click(button); fireEvent.click(button);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: "applyEdit", sessionId: "private-session", reviewHash: "server-hash", confirmed: true });
  resolve(json({ changed: 3, idempotent: false }));
  await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1)); expect(view.onClose).toHaveBeenCalledTimes(1);
});

it("blocks confirmation for unresolved references and preserves edits when returning to the form", async () => {
  show(); await fill(); await stage(review({ blockers: [{ file: "frontend/Unknown.tsx", line: 7, reason: "نام پویا قابل حل نیست." }] }));
  expect((screen.getByRole("button", { name: "تأیید و اعمال" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("frontend/Unknown.tsx:7")).toBeTruthy(); expect(screen.getByText(/تغییر نام ایمن نیست/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت به ویرایش" }));
  expect((screen.getByLabelText(/^نام معنایی turnBack/) as HTMLInputElement).value).toBe(after.name);
  expect((screen.getByLabelText(/^بررسی مجوز turnBack/) as HTMLTextAreaElement).value).toBe(after.licenseReview);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("preserves a stale review error without retrying or claiming success", async () => {
  const view = show(); await fill(); await stage();
  fetcher.mockResolvedValueOnce(json({ error: "طرح کهنه شده است؛ دوباره بررسی کنید." }, false));
  fireEvent.click(screen.getByRole("button", { name: "تأیید و اعمال" }));
  expect((await screen.findByRole("alert")).textContent).toContain("طرح کهنه");
  expect(fetcher).toHaveBeenCalledTimes(3); expect(view.onSaved).not.toHaveBeenCalled(); expect(view.onClose).not.toHaveBeenCalled();
});

it("ignores late metadata from a previous icon scope", async () => {
  vi.stubGlobal("fetch", fetcher);
  let resolve!: (value: unknown) => void; fetcher.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const props = { onClose: vi.fn(), onSaved: vi.fn() };
  const view = render(<IconEditDialog name="turnBack" {...props} />);
  fetcher.mockResolvedValueOnce(json({ metadata: { ...before, name: "different" }, preview: review().preview }));
  view.rerender(<IconEditDialog name="different" {...props} />);
  await screen.findByLabelText(/^نام معنایی different/);
  resolve(json({ metadata: before, preview: review().preview }));
  await waitFor(() => expect((screen.getByLabelText(/^نام معنایی different/) as HTMLInputElement).value).toBe("different"));
  expect(screen.queryByLabelText(/^نام معنایی turnBack/)).toBeNull();
});

it("opens editing on demand from the real gallery and refreshes it only after successful apply", async () => {
  vi.stubGlobal("fetch", fetcher); render(<IconGallerySurface purposes={{}} unavailable={false} />);
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(json({ metadata: before, preview: review().preview }));
  fireEvent.click(screen.getByRole("button", { name: "ویرایش undo" }));
  await screen.findByLabelText(/^نام معنایی undo/);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "metadata", name: "undo" });
  fireEvent.change(screen.getByLabelText(/^بررسی مجوز undo/), { target: { value: "MIT reviewed" } });
  fetcher.mockResolvedValueOnce(json(review()));
  fireEvent.click(screen.getByRole("button", { name: "بررسی تغییرات" })); await screen.findByText("frontend/Usage.tsx:12");
  expect(mocks.refresh).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(json({ changed: 2, idempotent: false }));
  fireEvent.click(screen.getByRole("button", { name: "تأیید و اعمال" }));
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
});
