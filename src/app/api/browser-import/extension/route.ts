import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { join } from "path";
import { buildStoredZip, type ZipEntry } from "@/lib/zip-store";

const EXTENSION_FILES = [
  "manifest.json",
  "popup.html",
  "popup.css",
  "popup.js",
  "extractor.js",
  "background.js",
  "bridge.js",
  "README.txt",
];

export async function GET() {
  try {
    const root = join(process.cwd(), "public", "browser-importer");
    const entries: ZipEntry[] = await Promise.all(
      EXTENSION_FILES.map(async (name) => ({
        name: `clipforge-browser-importer/${name}`,
        data: await readFile(join(root, name)),
      }))
    );
    const zip = buildStoredZip(entries);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="clipforge-browser-importer.zip"',
        "Content-Length": String(zip.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "导入助手打包失败" },
      { status: 500 }
    );
  }
}
