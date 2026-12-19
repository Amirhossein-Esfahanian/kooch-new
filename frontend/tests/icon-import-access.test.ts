import { afterEach, expect, it, vi } from "vitest";
import { handleIconImportRequest } from "@/components/dev/icon-import-handler";
import { POST } from "@/app/dev/icons/import/route";
import type { IconImportService } from "@/scripts/icon-import-server.mjs";
import { NextRequest } from "next/server";

const stage = vi.fn<IconImportService["stage"]>(), apply = vi.fn<IconImportService["apply"]>();
const metadata = vi.fn<IconImportService["metadata"]>(), stageEdit = vi.fn<IconImportService["stageEdit"]>(), applyEdit = vi.fn<IconImportService["applyEdit"]>();
const replacementInfo = vi.fn<IconImportService["replacementInfo"]>(), stageReplacement = vi.fn<IconImportService["stageReplacement"]>();
const stageRollback = vi.fn<IconImportService["stageRollback"]>(), applyAsset = vi.fn<IconImportService["applyAsset"]>();
const stageDeletion = vi.fn<IconImportService["stageDeletion"]>(), stageAssetDeletion = vi.fn<IconImportService["stageAssetDeletion"]>(), applyDeletion = vi.fn<IconImportService["applyDeletion"]>();
const loader = vi.fn(async () => ({ stage, apply, metadata, stageEdit, applyEdit, replacementInfo, stageReplacement, stageRollback, applyAsset, stageDeletion, stageAssetDeletion, applyDeletion }));
function req(payload: unknown = { action: "stage", files: [] }, headers: Record<string, string> = {}, url = "http://localhost:3001/dev/icons/import") {
  return new Request(url, { method: "POST", headers: {
    host: new URL(url).host, origin: new URL(url).origin, "content-type": "application/json", "x-kooch-icon-import": "1", ...headers,
  }, body: JSON.stringify(payload) });
}
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it.each(["127.0.0.1", "[::1]"])("accepts real NextRequest loopback normalization for %s without allowing cross-origin aliases", async hostname => {
  vi.stubEnv("NODE_ENV", "development");
  const host = `${hostname}:3000`, origin = `http://${host}`;
  const headers = { host, origin, "content-type": "application/json", "x-kooch-icon-import": "1", "sec-fetch-site": "same-origin", "x-forwarded-host": host, "x-forwarded-proto": "http", "x-forwarded-for": "127.0.0.1" };
  const actual = new NextRequest(`${origin}/dev/icons/import`, { method: "POST", headers, body: JSON.stringify({ action: "metadata", name: "undo" }) });
  expect(new URL(actual.url).hostname).toBe("localhost");
  metadata.mockReturnValue({ metadata: { name: "undo", src: "/svgs/fixture.svg", category: "actions", usage: "Fixture", mirrorInRtl: false, licenseReview: "" }, preview: "validated" });
  expect((await handleIconImportRequest(actual, loader)).status).toBe(200);
  expect(metadata).toHaveBeenCalledWith("undo");
  for (const bad of ["http://localhost:3000", "http://127.0.0.1:3001", "https://127.0.0.1:3000", "null"]) {
    expect((await handleIconImportRequest(new NextRequest(`${origin}/dev/icons/import`, { method: "POST", headers: { ...headers, origin: bad }, body: "{}" }), loader)).status).toBe(403);
  }
});

it.each(["production", "test", ""])("returns 404 in %s before parsing or loading the engine", async env => {
  vi.stubEnv("NODE_ENV", env);
  expect((await handleIconImportRequest(req(), loader)).status).toBe(404);
  expect((await POST(req())).status).toBe(404); expect(loader).not.toHaveBeenCalled();
});

const deniedHeaders: Record<string, string>[] = [
  { origin: "https://evil.example" }, { host: "evil.example" }, { "x-kooch-icon-import": "" },
  { "sec-fetch-site": "cross-site" }, { forwarded: "for=127.0.0.1" }, { "x-forwarded-host": "evil.example" },
  { "x-forwarded-for": "192.168.1.10" }, { "x-forwarded-for": "127.0.0.1, 192.168.1.10" }, { "x-forwarded-proto": "https" },
];
it.each(deniedHeaders)("rejects unsafe origin/forwarding headers %j", async headers => {
  vi.stubEnv("NODE_ENV", "development");
  expect((await handleIconImportRequest(req(undefined, headers), loader)).status).toBe(403);
  expect(loader).not.toHaveBeenCalled();
});

it("rejects non-loopback hosts even with matching origin and custom header", async () => {
  vi.stubEnv("NODE_ENV", "development");
  expect((await handleIconImportRequest(req(undefined, {}, "http://192.168.1.5:3000/dev/icons/import"), loader)).status).toBe(403);
  expect(loader).not.toHaveBeenCalled();
});

it.each(["localhost", "127.0.0.1", "[::1]"])("accepts exact loopback origin %s and sets a private session cookie", async host => {
  vi.stubEnv("NODE_ENV", "development");
  stage.mockReturnValue({ sessionId: "s", expiresAt: "later", entries: [] });
  const url = `http://${host}:3001/dev/icons/import`;
  const response = await handleIconImportRequest(req({ action: "stage", files: [] }, {
    "x-forwarded-host": `${host}:3001`, "x-forwarded-for": "::ffff:127.0.0.1", "x-forwarded-proto": "http", "sec-fetch-site": "same-origin",
  }, url), loader);
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("set-cookie")).toMatch(/kooch_dev_icon_import=[a-f0-9]{64}; HttpOnly; SameSite=Strict; Path=\/dev\/icons; Max-Age=1800/);
  expect(stage.mock.calls[0][1]).toMatch(/^[a-f0-9]{64}$/);
});

it("binds apply to the server session and forwards only the approved transport contract", async () => {
  vi.stubEnv("NODE_ENV", "development"); apply.mockReturnValue({ imported: 1, idempotent: false });
  const payload = { action: "apply", sessionId: "server-issued", entries: [], confirmed: true };
  expect((await handleIconImportRequest(req(payload), loader)).status).toBe(403);
  expect(apply).not.toHaveBeenCalled();
  const owner = "a".repeat(64);
  const response = await handleIconImportRequest(req(payload, { cookie: `kooch_dev_icon_import=${owner}` }), loader);
  expect(response.status).toBe(200); expect(apply).toHaveBeenCalledExactlyOnceWith("server-issued", [], true, owner);
  expect((await handleIconImportRequest(req(payload, { cookie: `kooch_dev_icon_import=${owner}; kooch_dev_icon_import=${owner}` }), loader)).status).toBe(403);
});

it("rejects command/path payloads, oversized JSON and malformed requests before the loader", async () => {
  vi.stubEnv("NODE_ENV", "development");
  for (const payload of [{ action: "shell", command: "anything" }, { action: "stage", files: [], path: "E:/anything" }, [], null]) {
    expect((await handleIconImportRequest(req(payload), loader)).status).toBe(400);
  }
  expect((await handleIconImportRequest(req(undefined, { "content-length": "4000000" }), loader)).status).toBe(413);
  expect((await handleIconImportRequest(req({ action: "stage", files: "x".repeat(3 * 1024 * 1024) }), loader)).status).toBe(413);
  expect((await handleIconImportRequest(req(undefined, { "content-type": "text/plain" }), loader)).status).toBe(400);
  expect(loader).not.toHaveBeenCalled();
});

it("returns safe engine conflicts without exposing filesystem paths or arbitrary exceptions", async () => {
  vi.stubEnv("NODE_ENV", "development");
  stage.mockImplementationOnce(() => { throw Object.assign(new Error("طرح کهنه شده است."), { name: "IconImportError", status: 409 }); });
  const conflict = await handleIconImportRequest(req(), loader);
  expect(conflict.status).toBe(409); expect(await conflict.json()).toEqual({ error: "طرح کهنه شده است." });
  loader.mockRejectedValueOnce(new Error("E:/private/secret.js"));
  const failure = await handleIconImportRequest(req(), loader);
  expect(failure.status).toBe(500); expect(await failure.text()).not.toContain("secret");
});

it("loads the actual Node adapter through the route without treating Next context as a loader; empty batch writes nothing", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const response = await POST(req());
  expect(response.status).toBe(400);
  expect(await response.text()).toContain("SVG");
});

it("keeps metadata/edit actions behind the same environment, origin and ownership guards", async () => {
  const choice = { name: "fresh", category: "actions", usage: "Example", mirrorInRtl: true, licenseReview: "Fixture" };
  const actions = [{ action: "metadata", name: "fresh" }, { action: "stageEdit", originalName: "fresh", choice }, { action: "applyEdit", sessionId: "s", reviewHash: "h", confirmed: true }];
  vi.stubEnv("NODE_ENV", "production");
  for (const action of actions) expect((await handleIconImportRequest(req(action), loader)).status).toBe(404);
  vi.stubEnv("NODE_ENV", "development");
  for (const action of actions) expect((await handleIconImportRequest(req(action, { origin: "https://bad.example" }), loader)).status).toBe(403);
  expect(loader).not.toHaveBeenCalled();
  expect((await handleIconImportRequest(req(actions[2]), loader)).status).toBe(403);
  const cookie = `kooch_dev_icon_import=${"a".repeat(64)}`;
  applyEdit.mockReturnValue({ changed: 2, idempotent: false });
  expect((await handleIconImportRequest(req(actions[2], { cookie }), loader)).status).toBe(200);
  expect(applyEdit).toHaveBeenCalledExactlyOnceWith("s", "h", true, "a".repeat(64));
  metadata.mockReturnValue({ metadata: { ...choice, category: "actions", src: "/svgs/fixed.svg" }, preview: "validated" });
  expect((await handleIconImportRequest(req(actions[0]), loader)).status).toBe(200);
  expect(metadata).toHaveBeenCalledWith("fresh");
  expect((await handleIconImportRequest(req({ ...actions[1], path: "../arbitrary" }), loader)).status).toBe(400);
});

it("keeps replacement/rollback behind Development, local origin, strict transport and owned session guards", async () => {
  const file = { filename: "fixture.svg", base64: "c3Zn" }, licenseReview = "MIT fixture reviewed";
  const actions = [
    { action: "replacementInfo", name: "fresh" }, { action: "stageReplacement", name: "fresh", file, licenseReview },
    { action: "stageRollback", name: "fresh" }, { action: "applyAsset", sessionId: "s", reviewHash: "h", confirmed: true },
  ];
  vi.stubEnv("NODE_ENV", "production");
  for (const action of actions) expect((await handleIconImportRequest(req(action), loader)).status).toBe(404);
  vi.stubEnv("NODE_ENV", "development");
  for (const action of actions) {
    expect((await handleIconImportRequest(req(action, { origin: "https://bad.example" }), loader)).status).toBe(403);
    expect((await handleIconImportRequest(req({ ...action, path: "../private" }), loader)).status).toBe(400);
  }
  for (const action of actions.slice(2)) expect((await handleIconImportRequest(req(action), loader)).status).toBe(403);
  expect(loader).not.toHaveBeenCalled();
  const owner = "a".repeat(64), headers = { cookie: `kooch_dev_icon_import=${owner}` };
  const info: ReturnType<IconImportService["replacementInfo"]> = { metadata: { name: "fresh", src: "/svgs/fixed.svg", category: "actions", usage: "Example", mirrorInRtl: false, licenseReview: "" }, preview: "validated", rollbackAvailable: true, assetLicenseReview: null };
  replacementInfo.mockReturnValue(info);
  const review = { sessionId: "s", reviewHash: "h", expiresAt: "later", kind: "replacement" as const, before: info.metadata, after: info.metadata, beforePreview: info.preview, afterPreview: info.preview, operationId: "id", noChange: false, licenseReview, references: [], unresolved: [], sharedAssets: [] };
  stageReplacement.mockReturnValue(review); stageRollback.mockReturnValue({ ...review, kind: "rollback" });
  applyAsset.mockReturnValue({ operationId: "id", changed: 3, idempotent: false });
  for (const action of actions) expect((await handleIconImportRequest(req(action, headers), loader)).status).toBe(200);
  expect(replacementInfo).toHaveBeenCalledExactlyOnceWith("fresh", owner);
  expect(stageReplacement).toHaveBeenCalledExactlyOnceWith("fresh", file, licenseReview, owner);
  expect(stageRollback).toHaveBeenCalledExactlyOnceWith("fresh", owner);
  expect(applyAsset).toHaveBeenCalledExactlyOnceWith("s", "h", true, owner);
});

it("keeps semantic/physical deletion behind the same access guards and never accepts a browser asset path", async () => {
  const actions = [{ action: "stageDeletion", name: "fresh" }, { action: "stageAssetDeletion", sessionId: "s" }, { action: "applyDeletion", sessionId: "s", reviewHash: "h", confirmed: true }];
  vi.stubEnv("NODE_ENV", "production");
  for (const action of actions) expect((await handleIconImportRequest(req(action), loader)).status).toBe(404);
  vi.stubEnv("NODE_ENV", "development");
  for (const action of actions) {
    expect((await handleIconImportRequest(req(action, { origin: "https://bad.example" }), loader)).status).toBe(403);
    expect((await handleIconImportRequest(req({ ...action, src: "/svgs/anything.svg" }), loader)).status).toBe(400);
  }
  for (const action of actions.slice(1)) expect((await handleIconImportRequest(req(action), loader)).status).toBe(403);
  expect(loader).not.toHaveBeenCalled();
  const owner = "a".repeat(64), headers = { cookie: `kooch_dev_icon_import=${owner}` };
  const review = { sessionId: "s", reviewHash: "h", expiresAt: "later", kind: "deleteSemantic" as const, name: "fresh", src: "/svgs/fixed.svg", sharedAssets: [], references: [], blockers: [], historyDependencies: [] };
  stageDeletion.mockReturnValue(review); stageAssetDeletion.mockReturnValue({ ...review, kind: "deleteAsset" });
  applyDeletion.mockReturnValue({ changed: 2, idempotent: false });
  for (const action of actions) expect((await handleIconImportRequest(req(action, headers), loader)).status).toBe(200);
  expect(stageDeletion).toHaveBeenCalledExactlyOnceWith("fresh", owner);
  expect(stageAssetDeletion).toHaveBeenCalledExactlyOnceWith("s", owner);
  expect(applyDeletion).toHaveBeenCalledExactlyOnceWith("s", "h", true, owner);
});

const managerActions = [
  { action: "stage", files: [] }, { action: "apply", sessionId: "s", entries: [], confirmed: true },
  { action: "metadata", name: "fresh" }, { action: "stageEdit", originalName: "fresh", choice: {} },
  { action: "applyEdit", sessionId: "s", reviewHash: "h", confirmed: true }, { action: "replacementInfo", name: "fresh" },
  { action: "stageReplacement", name: "fresh", file: {}, licenseReview: "review" }, { action: "stageRollback", name: "fresh" },
  { action: "applyAsset", sessionId: "s", reviewHash: "h", confirmed: true }, { action: "stageDeletion", name: "fresh" },
  { action: "stageAssetDeletion", sessionId: "s" }, { action: "applyDeletion", sessionId: "s", reviewHash: "h", confirmed: true },
];
it.each(managerActions)("rejects unsafe access for $action before loading its implementation", async action => {
  for (const environment of ["production", "test", ""]) {
    vi.stubEnv("NODE_ENV", environment);
    expect((await handleIconImportRequest(req(action), loader)).status).toBe(404);
  }
  vi.stubEnv("NODE_ENV", "development");
  const denied: Record<string, string>[] = [{ origin: "" }, { origin: "null" }, { origin: "http://localhost:3002" }, { origin: "https://evil.example" }, { "x-kooch-icon-import": "" }, { "x-forwarded-for": "203.0.113.1" }, { "sec-fetch-site": "same-site" }];
  for (const headers of denied) {
    expect((await handleIconImportRequest(req(action, headers), loader)).status).toBe(403);
  }
  expect((await handleIconImportRequest(req(action, {}, "http://192.168.1.1:3001/dev/icons/import"), loader)).status).toBe(403);
  for (const field of ["path", "root", "stagingRoot", "command", "src"]) expect((await handleIconImportRequest(req({ ...action, [field]: "../not-allowed" }), loader)).status).toBe(400);
  expect(loader).not.toHaveBeenCalled();
});

it("keeps cookies secure on HTTPS and rejects unsupported methods without loading the engine", async () => {
  vi.stubEnv("NODE_ENV", "development"); stage.mockReturnValue({ sessionId: "s", expiresAt: "later", entries: [] });
  const response = await handleIconImportRequest(req(undefined, {}, "https://localhost:3001/dev/icons/import"), loader);
  expect(response.headers.get("set-cookie")).toContain("; Secure");
  loader.mockClear();
  const get = new Request("http://localhost:3001/dev/icons/import", { method: "GET", headers: { host: "localhost:3001", origin: "http://localhost:3001", "x-kooch-icon-import": "1" } });
  expect((await handleIconImportRequest(get, loader)).status).toBe(405); expect(loader).not.toHaveBeenCalled();
});
