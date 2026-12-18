export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Next supplies a route-context second argument, not the injectable test loader.
async function handle(request: Request) {
  if (process.env.NODE_ENV === "development") {
    const { handleIconImportRequest } = await import("@/components/dev/icon-import-handler");
    return handleIconImportRequest(request);
  }
  return new Response(null, { status: 404 });
}
export const POST = handle;
export const GET = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
