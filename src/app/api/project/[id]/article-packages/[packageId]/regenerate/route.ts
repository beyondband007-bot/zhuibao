import { after, NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { articleImages, articlePackages } from "@/lib/db/schema";
import { regenerateArticleImages } from "@/lib/article-generation";
import { apiError, errText } from "@/lib/api-error";

export const maxDuration = 600;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; packageId: string }> }
) {
  try {
    const { id, packageId } = await params;
    const body = await req.json().catch(() => ({}));
    const db = getDb();
    const [pkg] = await db.select().from(articlePackages)
      .where(and(eq(articlePackages.id, packageId), eq(articlePackages.projectId, id)));
    if (!pkg) return apiError(req, "图文包不存在", "Article package not found", 404);

    const imageId = typeof body.imageId === "string" ? body.imageId : undefined;
    if (imageId) {
      const [image] = await db.select().from(articleImages)
        .where(and(eq(articleImages.id, imageId), eq(articleImages.packageId, packageId)));
      if (!image) return apiError(req, "图片不存在", "Image not found", 404);
    }
    const failedOnly = body.failedOnly === true;
    after(() => regenerateArticleImages(packageId, { imageId, failedOnly }).catch(async (error) => {
      await db.update(articlePackages).set({
        status: "partial",
        error: error instanceof Error ? error.message : String(error),
        updatedAt: new Date(),
      }).where(eq(articlePackages.id, packageId));
    }));
    return NextResponse.json({ packageId, status: "generating" }, { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "重新生成失败", "Regeneration failed") },
      { status: 500 }
    );
  }
}
