import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import { basename, join } from "path";
import { and, eq, inArray } from "drizzle-orm";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import {
  productCandidateImages,
  productCandidateSources,
  productCandidates,
  projects,
} from "@/lib/db/schema";
import { buildDiscoveryProjectValues } from "@/lib/discovery-project";
import { getUploadsDir } from "@/lib/paths";
import { inferExtension, MAX_DOWNLOAD_BYTES } from "@/lib/providers/stock-types";
import { safeFetch } from "@/lib/ssrf-guard";

const MAX_IMAGES = 8;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";

async function downloadImage(
  imageUrl: string,
  referer: string | null,
  destination: string,
  index: number
): Promise<string> {
  const response = await safeFetch(imageUrl, {
    headers: {
      "User-Agent": UA,
      ...(referer ? { Referer: referer } : {}),
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = response.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().startsWith("image/")) {
    throw new Error("响应不是图片");
  }
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize && declaredSize > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const filePath = join(
    destination,
    `discovery_${Date.now()}_${index}.${inferExtension(imageUrl, contentType, "image")}`
  );
  await writeFile(filePath, buffer);
  return filePath;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: searchId } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError(req, "请求体不是合法 JSON", "Request body is not valid JSON");
  }
  const candidateId = typeof body.candidateId === "string" ? body.candidateId.trim() : "";
  if (!candidateId) return apiError(req, "请选择一个商品候选", "Choose a product candidate");
  const requestedImageIds = Array.isArray(body.imageIds)
    ? [...new Set(body.imageIds.filter((item): item is string => typeof item === "string"))].slice(0, MAX_IMAGES)
    : [];
  const db = getDb();

  const [candidate] = await db.select().from(productCandidates)
    .where(and(eq(productCandidates.id, candidateId), eq(productCandidates.searchId, searchId)));
  if (!candidate) return apiError(req, "商品候选不存在或不属于当前搜索", "Candidate not found", 404);

  if (candidate.selectedProjectId) {
    const [existing] = await db.select({ id: projects.id }).from(projects)
      .where(eq(projects.id, candidate.selectedProjectId));
    if (existing) {
      return NextResponse.json({
        projectId: existing.id,
        reused: true,
        warnings: [],
      });
    }
  }

  const [sources, allImages] = await Promise.all([
    db.select().from(productCandidateSources)
      .where(eq(productCandidateSources.candidateId, candidateId))
      .orderBy(productCandidateSources.sourceRank),
    db.select().from(productCandidateImages)
      .where(eq(productCandidateImages.candidateId, candidateId))
      .orderBy(productCandidateImages.position),
  ]);
  const selectedImages = (
    requestedImageIds.length
      ? allImages.filter((image) => requestedImageIds.includes(image.id))
      : allImages.filter((image) => image.selected)
  ).slice(0, MAX_IMAGES);

  const [project] = await db.insert(projects)
    .values(buildDiscoveryProjectValues(candidate, sources))
    .returning();
  await db.update(productCandidates).set({
    selected: true,
    selectedProjectId: project.id,
    updatedAt: new Date(),
  }).where(eq(productCandidates.id, candidateId));

  const destination = join(getUploadsDir(), project.id);
  await mkdir(destination, { recursive: true });
  const saved: string[] = [];
  const warnings: string[] = [];
  for (const [index, image] of selectedImages.entries()) {
    if (image.localPath) {
      saved.push(image.localPath);
      continue;
    }
    try {
      const filePath = await downloadImage(
        image.url,
        image.sourceUrl || sources[0]?.url || null,
        destination,
        index
      );
      const localPath = `/api/files/${project.id}/${basename(filePath)}`;
      saved.push(localPath);
      await db.update(productCandidateImages).set({
        localPath,
        status: "downloaded",
        error: null,
      }).where(eq(productCandidateImages.id, image.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(`图片 ${index + 1} 下载失败：${message}`);
      await db.update(productCandidateImages).set({
        status: "failed",
        error: message.slice(0, 500),
      }).where(eq(productCandidateImages.id, image.id));
    }
  }

  if (requestedImageIds.length) {
    await db.update(productCandidateImages).set({ selected: false })
      .where(eq(productCandidateImages.candidateId, candidateId));
    if (requestedImageIds.length) {
      await db.update(productCandidateImages).set({ selected: true })
        .where(inArray(productCandidateImages.id, requestedImageIds));
    }
  }
  await db.update(projects).set({
    productImages: saved,
    updatedAt: new Date(),
  }).where(eq(projects.id, project.id));

  return NextResponse.json({
    projectId: project.id,
    reused: false,
    imported: {
      title: true,
      price: Boolean(candidate.priceText),
      description: Boolean(candidate.description || candidate.sellingPoints.length),
      sourceCount: sources.length,
      imageCount: saved.length,
    },
    warnings,
    needsImages: saved.length === 0,
  }, { status: 201 });
}
