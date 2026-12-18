import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import IconsPreviewPage from "@/app/dev/icons/page";
import { parseIconGalleryPurposes, readIconGalleryPurposes } from "@/components/dev/icon-gallery-data";
import { PublicSiteShell } from "@/components/PublicSiteShell";

const mocks = vi.hoisted(() => ({ read: vi.fn(), pathname: "/dev/icons", surfaceLoaded: vi.fn() }));
vi.mock("node:fs/promises", async original => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual, default: { ...actual, readFile: mocks.read }, readFile: mocks.read };
});
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, usePathname: () => mocks.pathname }));
vi.mock("@/components/dev/IconGallerySurface", () => { mocks.surfaceLoaded(); return { IconGallerySurface: () => <div>gallery surface</div> }; });
vi.mock("@/components/Header", () => ({ Header: () => <div>public header</div> }));
vi.mock("@/components/Footer", () => ({ Footer: () => <div>public footer</div> }));
vi.mock("@/components/reviews/GuestReviewInvitation", () => ({ GuestReviewInvitation: () => null }));
vi.mock("@/components/auth/UserProfileAvatarProvider", () => ({ UserProfileAvatarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const inventory = '<!-- icons:inventory:start -->\n| `undo` | arrow-u-turn-up-left.svg | actions | true | Reverse **latest** `operation` &#124; test |\n<!-- icons:inventory:end -->';
afterEach(() => { vi.unstubAllEnvs(); mocks.read.mockReset(); mocks.pathname = "/dev/icons"; });

it.each(["production", "test", ""])("blocks %s before loading the gallery or reading the filesystem", async environment => {
  vi.stubEnv("NODE_ENV", environment);
  await expect(IconsPreviewPage()).rejects.toThrow("NEXT_NOT_FOUND");
  expect(mocks.surfaceLoaded).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
  expect(await readIconGalleryPurposes()).toEqual({ purposes: {}, unavailable: true });
});

it("uses the documented managed inventory for purpose prose in development", async () => {
  vi.stubEnv("NODE_ENV", "development"); mocks.read.mockResolvedValue(inventory);
  render(await IconsPreviewPage());
  expect(screen.getByText("gallery surface")).toBeTruthy();
  expect(await readIconGalleryPurposes()).toEqual({ purposes: { undo: "Reverse latest operation | test" }, unavailable: false });
  expect(mocks.read.mock.calls[0][0].replaceAll("\\", "/")).toMatch(/\/docs\/KoochIcons\.md$/);
  expect(() => parseIconGalleryPurposes("no managed inventory")).toThrow();
});

it("falls back safely when the purpose document cannot be read", async () => {
  vi.stubEnv("NODE_ENV", "development"); mocks.read.mockRejectedValue(new Error("missing"));
  expect(await readIconGalleryPurposes()).toEqual({ purposes: {}, unavailable: true });
});

it("reads purposes from the optional license-review column without creating another metadata source", () => {
  const table = '<!-- icons:inventory:start -->\n| `sample` | fixed.svg | actions | false | Sample purpose | License review |\n<!-- icons:inventory:end -->';
  expect(parseIconGalleryPurposes(table)).toEqual({ sample: "Sample purpose" });
});

it("keeps the gallery standalone only in development and preserves other public screens", () => {
  vi.stubEnv("NODE_ENV", "development");
  const view = render(<PublicSiteShell>preview content</PublicSiteShell>);
  expect(screen.queryByText("public header")).toBeNull();
  expect(screen.queryByText("public footer")).toBeNull();
  mocks.pathname = "/"; view.rerender(<PublicSiteShell>home content</PublicSiteShell>);
  expect(screen.getByText("public header")).toBeTruthy();
  expect(screen.getByText("public footer")).toBeTruthy();
  mocks.pathname = "/dev/icons"; vi.stubEnv("NODE_ENV", "production");
  view.rerender(<PublicSiteShell>blocked page content</PublicSiteShell>);
  expect(screen.getByText("public header")).toBeTruthy();
});
