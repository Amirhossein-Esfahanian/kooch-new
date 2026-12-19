import { notFound } from "next/navigation";

export default async function IconsPreviewPage() {
  if (process.env.NODE_ENV === "development") {
    // The development branch owns both imports, allowing production dead-code elimination.
    const [{ IconGallerySurface }, { readIconGalleryPurposes }, { readIconFolderPaths }] = await Promise.all([
      import("@/components/dev/IconGallerySurface"),
      import("@/components/dev/icon-gallery-data"),
      import("@/components/dev/icon-asset-location"),
    ]);
    return <IconGallerySurface {...await readIconGalleryPurposes()} folderPaths={await readIconFolderPaths()} />;
  }
  notFound();
}
