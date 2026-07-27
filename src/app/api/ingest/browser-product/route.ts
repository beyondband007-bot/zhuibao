import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import { basename, join } from "path";
import { eq } from "drizzle-orm";
import { consumeBrowserImportToken } from "@/lib/browser-import-session";
import { getDb } from "@/lib/db";
import { projects } from "@/lib/db/schema";
import { getUploadsDir } from "@/lib/paths";
import { inferExtension, MAX_DOWNLOAD_BYTES } from "@/lib/providers/stock-types";
import { safeFetch } from "@/lib/ssrf-guard";

const ALLOWED_PAGE_HOSTS = new Set([
  "item.taobao.com",
  "detail.tmall.com",
  "detail.1688.com",
]);
const MAX_IMAGES = 8;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";

function cors(origin: string | null): Record<string, string> {
  const allowed =
    origin?.startsWith("chrome-extension://") ||
    origin?.startsWith("moz-extension://") ||
    origin === "http://127.0.0.1:3000" ||
    origin === "http://localhost:3000";
  return {
    "Access-Control-Allow-Origin": allowed ? origin! : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-ClipForge-Import-Token",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function normalizeImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const candidate = item.trim();
    if (!/^https?:\/\//i.test(candidate) || seen.has(candidate)) continue;
    seen.add(candidate);
    result.push(candidate);
    if (result.length >= MAX_IMAGES) break;
  }
  return result;
}

async function downloadProductImage(
  imageUrl: string,
  sourceUrl: string,
  destination: string,
  index: number
): Promise<string> {
  const response = await safeFetch(imageUrl, {
    headers: { "User-Agent": UA, Referer: sourceUrl },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = response.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().startsWith("image/")) throw new Error("响应不是图片");
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared && declared > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const filePath = join(
    destination,
    `browser_import_${Date.now()}_${index}.${inferExtension(imageUrl, contentType, "image")}`
  );
  await writeFile(filePath, buffer);
  return filePath;
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get("origin")) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const headers = cors(origin);
  const extensionOrigin = origin?.startsWith("chrome-extension://") || origin?.startsWith("moz-extension://");
  const pageOrigin = origin === "http://127.0.0.1:3000" || origin === "http://localhost:3000";
  if (!extensionOrigin && !pageOrigin) {
    return NextResponse.json({ error: "仅允许本机 ClipForge 页面或浏览器导入助手调用" }, { status: 403, headers });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "导入数据不是合法 JSON" }, { status: 400, headers });
  }
  const sourceUrl = cleanText(body.sourceUrl, 2000);
  let source: URL;
  try {
    source = new URL(sourceUrl);
  } catch {
    return NextResponse.json({ error: "商品来源链接无效" }, { status: 400, headers });
  }
  if (source.protocol !== "https:" || !ALLOWED_PAGE_HOSTS.has(source.hostname)) {
    return NextResponse.json({ error: "当前仅支持淘宝、天猫和1688公开商品详情页" }, { status: 400, headers });
  }

  const title = cleanText(body.title, 200);
  const price = cleanText(body.price, 100);
  const description = cleanText(body.description, 5000);
  const imageUrls = normalizeImages(body.images);
  if (!title) {
    return NextResponse.json({ error: "没有读取到商品标题，请确认商品详情已经加载完成" }, { status: 422, headers });
  }

  const token = req.headers.get("x-clipforge-import-token")?.trim() || "";
  if (token && !consumeBrowserImportToken(token)) {
    return NextResponse.json({ error: "连接码无效、已使用或已过期，请回到 ClipForge 重新获取" }, { status: 401, headers });
  }

  try {
    const db = getDb();
    const [project] = await db.insert(projects).values({
      name: title.slice(0, 60),
      workflow: "article",
      contentType: "product",
      productName: title,
      productPrice: price || null,
      productDescription: description || null,
      productImages: [],
      shopUrl: sourceUrl,
    }).returning();

    const destination = join(getUploadsDir(), project.id);
    await mkdir(destination, { recursive: true });
    const saved: string[] = [];
    const warnings: string[] = [];
    for (const [index, imageUrl] of imageUrls.entries()) {
      try {
        const filePath = await downloadProductImage(imageUrl, sourceUrl, destination, index);
        saved.push(`/api/files/${project.id}/${basename(filePath)}`);
      } catch (error) {
        warnings.push(`第${index + 1}张图片下载失败：${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await db.update(projects).set({
      productImages: saved,
      updatedAt: new Date(),
    }).where(eq(projects.id, project.id));

    return NextResponse.json({
      projectId: project.id,
      imported: {
        title: Boolean(title),
        price: Boolean(price),
        description: Boolean(description),
        imageCount: saved.length,
      },
      warnings,
    }, { status: 201, headers });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "创建图文项目失败" },
      { status: 500, headers }
    );
  }
}
