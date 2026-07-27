import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { readFile } from "fs/promises";
import { extname } from "path";
import { getDb } from "@/lib/db";
import { articleImages, articlePackages, articleVariants } from "@/lib/db/schema";
import { resolveUploadFilePath } from "@/lib/remote-image";
import { buildStoredZip, type ZipEntry } from "@/lib/zip-store";
import { apiError, errText } from "@/lib/api-error";

const PLATFORM_DIR: Record<string, string> = {
  xiaohongshu: "xiaohongshu",
  douyin: "douyin",
  wechat_official: "wechat-official",
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; packageId: string }> }
) {
  try {
    const { id, packageId } = await params;
    const db = getDb();
    const [pkg] = await db.select().from(articlePackages)
      .where(and(eq(articlePackages.id, packageId), eq(articlePackages.projectId, id)));
    if (!pkg) return apiError(req, "图文包不存在", "Article package not found", 404);

    const [variants, images] = await Promise.all([
      db.select().from(articleVariants).where(eq(articleVariants.packageId, packageId)),
      db.select().from(articleImages).where(eq(articleImages.packageId, packageId))
        .orderBy(asc(articleImages.platform), asc(articleImages.position)),
    ]);
    const entries: ZipEntry[] = [];
    for (const variant of variants) {
      const markdown = `# ${variant.title}\n\n${variant.summary ? `> ${variant.summary}\n\n` : ""}${variant.body}\n\n${variant.tags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ")}\n`;
      entries.push({
        name: `${PLATFORM_DIR[variant.platform] || variant.platform}/copy.md`,
        data: Buffer.from(markdown, "utf8"),
      });
    }
    for (const image of images) {
      if (image.status !== "done" || !image.filePath) continue;
      const filePath = resolveUploadFilePath(image.filePath);
      if (!filePath) continue;
      const extension = extname(filePath) || ".jpg";
      entries.push({
        name: `${PLATFORM_DIR[image.platform] || image.platform}/${String(image.position + 1).padStart(2, "0")}-${image.role}${extension}`,
        data: await readFile(filePath),
      });
    }
    entries.push({
      name: "manifest.json",
      data: Buffer.from(JSON.stringify({ package: pkg, variants, images }, null, 2), "utf8"),
    });
    const zip = buildStoredZip(entries);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="clipforge-article-${packageId}.zip"`,
        "Content-Length": String(zip.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "打包下载失败", "Failed to build download") },
      { status: 500 }
    );
  }
}
