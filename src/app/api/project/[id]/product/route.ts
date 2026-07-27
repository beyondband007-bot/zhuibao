import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { projects } from "@/lib/db/schema";
import { apiError, errText } from "@/lib/api-error";

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const images = Array.isArray(body.productImages)
      ? body.productImages.filter((value: unknown): value is string => typeof value === "string" && value.length > 0).slice(0, 8)
      : [];
    const productName = cleanText(body.productName, 200);
    if (!productName) return apiError(req, "请填写商品名称", "Product name is required");

    const db = getDb();
    const rows = await db.update(projects).set({
      name: productName.slice(0, 60),
      workflow: "article",
      contentType: "product",
      productName,
      productPrice: cleanText(body.productPrice, 100) || null,
      productDescription: cleanText(body.productDescription, 5000) || null,
      productImages: images,
      updatedAt: new Date(),
    }).where(eq(projects.id, id)).returning();
    if (!rows[0]) return apiError(req, "项目不存在", "Project not found", 404);
    return NextResponse.json(rows[0]);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "保存商品信息失败", "Failed to save product details") },
      { status: 500 }
    );
  }
}
