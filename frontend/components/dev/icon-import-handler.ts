import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { IconImportService, createIconImportService } from "@/scripts/icon-import-server.mjs";

const cookieName = "kooch_dev_icon_import";
const requestLimit = 3 * 1024 * 1024;
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const respond = (body: object, status = 200, headers?: HeadersInit) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

export function iconImportAccess(request: Request): Response | null {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const url = new URL(request.url);
  const host = request.headers.get("host");
  let browserUrl: URL;
  try { browserUrl = new URL(`${url.protocol}//${host}`); }
  catch { return respond({ error: "مبدأ درخواست معتبر نیست." }, 403); }
  // NextRequest normalizes 127.0.0.1 / [::1] to localhost in .url, but not in Host/Origin.
  // Compare Origin to the exact browser Host; only allow this known internal alias change.
  const sameHost = url.hostname === browserUrl.hostname || url.hostname === "localhost" && ["127.0.0.1", "[::1]"].includes(browserUrl.hostname);
  if (!localHosts.has(url.hostname) || !localHosts.has(browserUrl.hostname) || !["http:", "https:"].includes(url.protocol) ||
    !host || browserUrl.host.toLowerCase() !== host.toLowerCase() || !sameHost || url.port !== browserUrl.port ||
    request.headers.get("origin") !== browserUrl.origin || request.headers.get("x-kooch-icon-import") !== "1" ||
    request.headers.has("forwarded") ||
    // Next fills these headers from the incoming socket when absent. Reject remote/chain values.
    request.headers.has("x-forwarded-host") && request.headers.get("x-forwarded-host")?.toLowerCase() !== browserUrl.host.toLowerCase() ||
    request.headers.has("x-forwarded-for") && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.headers.get("x-forwarded-for")!) ||
    request.headers.has("x-forwarded-proto") && request.headers.get("x-forwarded-proto") !== url.protocol.slice(0, -1) ||
    request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") {
    return respond({ error: "این عملیات فقط از مبدأ محلی همین صفحهٔ توسعه مجاز است." }, 403);
  }
  return null;
}

async function loadService(): Promise<IconImportService> {
  // Native Node import keeps the existing CLI's compiler/jsdom outside browser/production bundles.
  const location = pathToFileURL(path.resolve(process.cwd(), "scripts/icon-import-server.mjs")).href;
  const module = await import(/* webpackIgnore: true */ location) as { createIconImportService: typeof createIconImportService };
  return module.createIconImportService({ root: path.resolve(process.cwd(), "..") });
}

export async function boundedJson(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new Error("content-type");
  if (Number(request.headers.get("content-length")) > requestLimit) throw new Error("too-large");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("body");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const result = await reader.read(); if (result.done) break;
      size += result.value.byteLength;
      if (size > requestLimit) { await reader.cancel(); throw new Error("too-large"); }
      chunks.push(result.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function handleIconImportRequest(request: Request, loader: () => Promise<IconImportService> = loadService): Promise<Response> {
  const denied = iconImportAccess(request); if (denied) return denied;
  if (request.method !== "POST") return new Response(null, { status: 405 });
  let payload: unknown;
  try { payload = await boundedJson(request); }
  catch (error) { return respond({ error: "درخواست نامعتبر یا بیش از اندازهٔ مجاز است." }, error instanceof Error && error.message === "too-large" ? 413 : 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return respond({ error: "درخواست معتبر نیست." }, 400);
  const data = payload as Record<string, unknown>;
  const contracts = {
    stage: ["action", "files"], apply: ["action", "sessionId", "entries", "confirmed"],
    metadata: ["action", "name"], stageEdit: ["action", "originalName", "choice"], applyEdit: ["action", "sessionId", "reviewHash", "confirmed"],
    replacementInfo: ["action", "name"], stageReplacement: ["action", "name", "file", "licenseReview"], stageRollback: ["action", "name"], applyAsset: ["action", "sessionId", "reviewHash", "confirmed"],
    stageDeletion: ["action", "name"], stageAssetDeletion: ["action", "sessionId"], applyDeletion: ["action", "sessionId", "reviewHash", "confirmed"],
  };
  if (typeof data.action !== "string" || !Object.hasOwn(contracts, data.action)) return respond({ error: "عملیات مجاز نیست." }, 400);
  const keys = contracts[data.action as keyof typeof contracts];
  if (Object.keys(data).length !== keys.length || Object.keys(data).some(key => !keys.includes(key))) return respond({ error: "فیلد اضافی یا مسیر فایل مجاز نیست." }, 400);
  const owners = (request.headers.get("cookie") ?? "").split(";").map(value => value.trim()).filter(value => value.startsWith(`${cookieName}=`));
  const savedOwner = owners.length === 1 ? owners[0].slice(cookieName.length + 1) : "";
  const validOwner = /^[a-f0-9]{64}$/.test(savedOwner);
  if (["apply", "applyEdit", "applyAsset", "stageRollback", "stageAssetDeletion", "applyDeletion"].includes(data.action) && !validOwner) return respond({ error: "نشست واردکردن معتبر نیست؛ دوباره بارگذاری کنید." }, 403);
  const owner = validOwner ? savedOwner : crypto.randomBytes(32).toString("hex");
  try {
    const service = await loader();
    let result: object;
    switch (data.action) {
      case "stageDeletion": result = service.stageDeletion(data.name as string, owner); break;
      case "stageAssetDeletion": result = service.stageAssetDeletion(data.sessionId as string, owner); break;
      case "applyDeletion": result = service.applyDeletion(data.sessionId as string, data.reviewHash as string, data.confirmed as boolean, owner); break;
      case "replacementInfo": result = service.replacementInfo(data.name as string, owner); break;
      case "stageReplacement": result = service.stageReplacement(data.name as string, data.file as Parameters<IconImportService["stageReplacement"]>[1], data.licenseReview as string, owner); break;
      case "stageRollback": result = service.stageRollback(data.name as string, owner); break;
      case "applyAsset": result = service.applyAsset(data.sessionId as string, data.reviewHash as string, data.confirmed as boolean, owner); break;
      case "metadata": result = service.metadata(data.name as string); break;
      case "stageEdit": result = service.stageEdit(data.originalName as string, data.choice as Parameters<IconImportService["stageEdit"]>[1], owner); break;
      case "applyEdit": result = service.applyEdit(data.sessionId as string, data.reviewHash as string, data.confirmed as boolean, owner); break;
      case "stage": result = service.stage(data.files as Parameters<IconImportService["stage"]>[0], owner); break;
      default: result = service.apply(data.sessionId as string, data.entries as Parameters<IconImportService["apply"]>[1], data.confirmed as boolean, owner);
    }
    return respond(result, 200, { "Set-Cookie": `${cookieName}=${owner}; HttpOnly; SameSite=Strict; Path=/dev/icons; Max-Age=1800${new URL(request.url).protocol === "https:" ? "; Secure" : ""}` });
  } catch (error) {
    const failure = error as { name?: string; status?: number; message?: string };
    if (failure?.name === "IconImportError" && typeof failure.status === "number") return respond({ error: failure.message ?? "عملیات انجام نشد." }, failure.status);
    return respond({ error: "واردکردن انجام نشد؛ وضعیت فایل‌ها و ابزار توسعه را بررسی کنید." }, 500);
  }
}
