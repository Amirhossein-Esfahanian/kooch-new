export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handle(request: Request) {
  if (process.env.NODE_ENV === "development") {
    const { handleIconFolderRequest } = await import("@/components/dev/icon-folder-handler");
    return handleIconFolderRequest(request);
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
