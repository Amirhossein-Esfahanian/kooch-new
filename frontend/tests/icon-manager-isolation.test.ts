import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loaded: vi.fn(), handle: vi.fn(async () => new Response(null, { status: 418 })) }));
vi.mock("@/components/dev/icon-import-handler", () => { mocks.loaded(); return { handleIconImportRequest: mocks.handle }; });
import * as route from "@/app/dev/icons/import/route";
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
it.each(["production", "test", ""])("all exported endpoint methods reject %s without importing the handler or parsing requests", async environment => {
  vi.stubEnv("NODE_ENV", environment);
  for (const method of methods) {
    const response = await route[method](new Request("http://localhost/dev/icons/import", { method }));
    expect(response.status).toBe(404);
  }
  expect(mocks.loaded).not.toHaveBeenCalled(); expect(mocks.handle).not.toHaveBeenCalled();
});

it("imports and forwards the exact request only after the Development branch", async () => {
  vi.stubEnv("NODE_ENV", "development"); const request = new Request("http://localhost/dev/icons/import", { method: "POST" });
  expect((await route.POST(request)).status).toBe(418);
  expect(mocks.loaded).toHaveBeenCalledTimes(1); expect(mocks.handle).toHaveBeenCalledExactlyOnceWith(request);
});

function files(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(item => item.isDirectory() ? item.name === "node_modules" ? [] : files(path.join(directory, item.name)) : /\.[cm]?[jt]sx?$/.test(item.name) ? [path.join(directory, item.name)] : []);
}
const normalize = (file: string) => file.replaceAll("\\", "/");
const manager = /(?:components\/dev\/(?:Icon(?:Gallery|Import|Edit|Delete|Replacement|Metadata)|icon-(?:gallery|import))|scripts\/(?:icons\.mjs|icon-(?:import|edit|references|replacement|delete)))/;
it("keeps value imports of manager code inside its dev entry points and dev components (source boundary, not bundle proof)", () => {
  const violations: string[] = [];
  for (const filename of [...files("app"), ...files("components"), ...files("lib")]) {
    const relative = normalize(filename), source = fs.readFileSync(filename, "utf8"), file = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true);
    const inspect = (node: ts.Node) => {
      let specifier: string | undefined;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const typeOnly = ts.isExportDeclaration(node) ? node.isTypeOnly : node.importClause?.isTypeOnly || !node.importClause?.name && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) && node.importClause.namedBindings.elements.length > 0 && node.importClause.namedBindings.elements.every(item => item.isTypeOnly);
        if (!typeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) specifier = node.moduleSpecifier.text;
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === "require") && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) specifier = node.arguments[0].text;
      if (specifier) {
        const target = normalize(specifier.startsWith("@/") ? specifier.slice(2) : path.join(path.dirname(filename), specifier));
        if (manager.test(target) && !relative.startsWith("components/dev/") && !relative.startsWith("app/dev/icons/")) violations.push(`${relative}: ${specifier}`);
      }
      ts.forEachChild(node, inspect);
    };
    inspect(file);
  }
  expect(violations).toEqual([]);
  const endpoint = fs.readFileSync("app/dev/icons/import/route.ts", "utf8");
  const parsed = ts.createSourceFile("route.ts", endpoint, ts.ScriptTarget.Latest, true);
  expect(parsed.statements.some(ts.isImportDeclaration)).toBe(false);
  expect(endpoint).toContain('if (process.env.NODE_ENV === "development")');
  expect(fs.readFileSync("components/dev/icon-import-handler.ts", "utf8")).toContain('import "server-only"');
  expect(fs.readFileSync("components/dev/icon-gallery-data.ts", "utf8")).toContain('import "server-only"');
});

it("keeps private manager storage outside public assets and excludes command/database execution in manager modules", () => {
  const publicNames: string[] = [];
  const walk = (directory: string) => {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      if (/^(?:\.kooch-dev-icons|\.icon-import.*|kooch-dev-icons.*|replacements\.json|session\.json|plan\.json|apply\.lock)$/.test(item.name)) publicNames.push(path.join(directory, item.name));
      if (item.isDirectory()) walk(path.join(directory, item.name));
    }
  };
  walk("public"); expect(publicNames).toEqual([]);
  const names = ["icons", "icon-import-server", "icon-edit", "icon-references", "icon-replacement", "icon-replacement-history", "icon-delete"];
  for (const name of names) {
    const source = fs.readFileSync(`scripts/${name}.mjs`, "utf8"), file = ts.createSourceFile(name + ".mjs", source, ts.ScriptTarget.Latest, true);
    const unsafe: string[] = [];
    const inspect = (node: ts.Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && /child_process|node:vm|(?:^|\/)(?:mssql|mysql|pg|prisma)(?:\/|$)/.test(node.moduleSpecifier.text)) unsafe.push(node.moduleSpecifier.text);
      if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && ts.isIdentifier(node.expression) && ["eval", "Function", "fetch", "exec", "execSync", "spawn", "spawnSync"].includes(node.expression.text)) unsafe.push(node.expression.text);
      ts.forEachChild(node, inspect);
    };
    inspect(file); expect(unsafe, name).toEqual([]);
  }
  const server = fs.readFileSync("scripts/icon-import-server.mjs", "utf8");
  expect(server).toContain("path.join(os.tmpdir()");
  expect(fs.readFileSync("scripts/icon-replacement-history.mjs", "utf8")).toContain("path.join(ctx.root, '.kooch-dev-icons'");
});

it("defaults development to loopback without modifying production startup or adding manager startup work", () => {
  const { scripts } = JSON.parse(fs.readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  expect(scripts.dev).toBe("next dev --hostname 127.0.0.1");
  expect(scripts.start).toBe("next start"); expect(scripts.build).toBe("next build");
  expect(scripts.predev).toBeUndefined(); expect(scripts.prestart).toBeUndefined();
});
