import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { articleImages, articlePackages, articleVariants, projects } from "@/lib/db/schema";
import { apiError, errText } from "@/lib/api-error";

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
    const [project, variants, images] = await Promise.all([
      db.select().from(projects).where(eq(projects.id, id)).then((rows) => rows[0] ?? null),
      db.select().from(articleVariants).where(eq(articleVariants.packageId, packageId)),
      db.select().from(articleImages).where(eq(articleImages.packageId, packageId))
        .orderBy(asc(articleImages.platform), asc(articleImages.position)),
    ]);
    return NextResponse.json({ package: pkg, project, variants, images });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "获取图文包失败", "Failed to load article package") },
      { status: 500 }
    );
  }
}
