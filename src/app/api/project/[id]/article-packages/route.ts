import { after, NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  articlePackages,
  projects,
  type ArticlePlatform,
  type ArticleProductSnapshot,
} from "@/lib/db/schema";
import { generateArticlePackage } from "@/lib/article-generation";
import { apiError, errText } from "@/lib/api-error";

export const maxDuration = 600;

const ALLOWED_PLATFORMS = new Set<ArticlePlatform>(["xiaohongshu", "douyin", "wechat_official"]);
const ALLOWED_STYLES = new Set(["clean_commerce", "lifestyle", "minimal"]);

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const db = getDb();
    const rows = await db.select().from(articlePackages)
      .where(eq(articlePackages.projectId, id))
      .orderBy(desc(articlePackages.createdAt));
    return NextResponse.json(rows);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "获取图文历史失败", "Failed to load article history") },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const db = getDb();
    const [project] = await db.select().from(projects).where(eq(projects.id, id));
    if (!project) return apiError(req, "项目不存在", "Project not found", 404);

    const requested = Array.isArray(body.platforms) ? body.platforms : [];
    const platforms: ArticlePlatform[] = [...new Set<ArticlePlatform>(
      requested.filter((value: unknown): value is ArticlePlatform =>
        typeof value === "string" && ALLOWED_PLATFORMS.has(value as ArticlePlatform)
      )
    )];
    if (platforms.length === 0) {
      return apiError(req, "请至少选择一个发布平台", "Select at least one publishing platform");
    }
    const images = Array.isArray(project.productImages) ? project.productImages.filter(Boolean).slice(0, 8) : [];
    const primaryImage = text(body.primaryImage, 2000) || images[0] || "";
    if (!project.productName) return apiError(req, "请先填写商品名称", "Product name is required");
    if (!primaryImage) return apiError(req, "请至少选择一张商品主图", "Select at least one product image");
    if (!images.includes(primaryImage)) images.unshift(primaryImage);

    const snapshot: ArticleProductSnapshot = {
      name: project.productName,
      price: project.productPrice || "",
      description: project.productDescription || "",
      sourceUrl: project.shopUrl || "",
      images,
      primaryImage,
    };
    const style = ALLOWED_STYLES.has(body.style) ? body.style : "clean_commerce";
    const [pkg] = await db.insert(articlePackages).values({
      projectId: id,
      status: "queued",
      platforms,
      productSnapshot: snapshot,
      style,
    }).returning();
    await db.update(projects).set({ workflow: "article", updatedAt: new Date() }).where(eq(projects.id, id));

    after(() => generateArticlePackage(pkg.id));
    return NextResponse.json({ packageId: pkg.id, status: pkg.status }, { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "创建图文任务失败", "Failed to create article task") },
      { status: 500 }
    );
  }
}
