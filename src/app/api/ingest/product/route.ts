import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { projects } from "@/lib/db/schema";
import { getUploadsDir } from "@/lib/paths";
import { mkdir, writeFile } from "fs/promises";
import { join, basename } from "path";
import { parseProductFromHtml } from "@/lib/product-ingest";
import { inferExtension, MAX_DOWNLOAD_BYTES } from "@/lib/providers/stock-types";
import { safeFetch } from "@/lib/ssrf-guard";
import { apiError, errText } from "@/lib/api-error";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const HTML_HEADERS = {
  "User-Agent": UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_IMAGES = 8;

/** Download a single product image to local disk with SSRF protection (safeFetch validates each redirect hop to block og:image pointing to internal addresses). */
async function safeDownloadImage(url: string, destDir: string, base: string): Promise<string> {
  const res = await safeFetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`图片下载失败 ${res.status}`);
  const ct = res.headers.get("content-type");
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared && declared > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("图片体积超限");
  const filePath = join(destDir, `${base}.${inferExtension(url, ct, "image")}`);
  await writeFile(filePath, buf);
  return filePath;
}

/**
 * POST /api/ingest/product — one-click product link import.
 * body: { url, createProject? } (createProject defaults to true: create an article project + download product images)
 * Fetch product page → parse title/price/description/images → (optionally) persist as a project for user review.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError(req, "请求体不是合法 JSON", "Request body is not valid JSON");
  }

  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!/^https?:\/\/.+/i.test(url)) {
    return apiError(req, "请填写合法的商品链接（http/https）", "Please provide a valid product link (http/https)");
  }
  const createProject = body.createProject !== false;

  // Fetch HTML (descriptive UA + timeout + size cap)
  let html: string;
  let fetchedUrl = url;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    // safeFetch: blocks internal/metadata addresses + validates each redirect hop (SSRF prevention)
    const res = await safeFetch(url, {
      headers: HTML_HEADERS,
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return apiError(req, `抓取商品页失败：HTTP ${res.status}`, `Failed to fetch product page: HTTP ${res.status}`, 502);
    fetchedUrl = res.url || url;
    const ct = res.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml/i.test(ct)) {
      return apiError(req, "该链接不是网页（非 HTML），无法解析", "This link is not a web page (not HTML) and cannot be parsed", 415);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    html = buf.subarray(0, MAX_HTML_BYTES).toString("utf8");
  } catch (e) {
    const msg = e instanceof Error && e.name === "AbortError" ? errText(req, "抓取超时", "Fetch timed out") : e instanceof Error ? e.message : String(e);
    return apiError(req, `抓取商品页失败：${msg}`, `Failed to fetch product page: ${msg}`, 502);
  }

  try {
    const requestedPath = new URL(url).pathname;
    const fetchedPath = new URL(fetchedUrl).pathname;
    if (/\/products\//i.test(requestedPath) && !/\/products\//i.test(fetchedPath)) {
      return apiError(
        req,
        "商品链接已跳转到非商品页，商品可能已下架",
        "The product link redirected to a non-product page; the product may no longer be available",
        422
      );
    }
  } catch {
    // URL syntax was already validated above; keep parsing if a non-standard URL still reaches here.
  }

  const product = parseProductFromHtml(html, fetchedUrl);
  if (!product.title && product.images.length === 0) {
    return NextResponse.json({ error: errText(req, "没能从该链接解析出商品信息，请改用手动填写", "Could not parse product info from this link; please fill it in manually"), product }, { status: 422 });
  }

  if (!createProject) return NextResponse.json({ product });

  // Create a commerce project + download the first few product images and persist them
  const db = getDb();
  const name = (product.title || "导入的商品").slice(0, 60);
  const [proj] = await db
    .insert(projects)
    .values({
      name,
      workflow: "article",
      contentType: "product",
      productName: name,
      productDescription: product.description ?? null,
      productPrice: product.priceText ?? null,
      // Preserve the storefront link so it can flow into publish copy (UTM-tagged) and an end-card QR code
      shopUrl: url,
      productImages: [],
    })
    .returning();

  const destDir = join(getUploadsDir(), proj.id);
  await mkdir(destDir, { recursive: true });
  const saved: string[] = [];
  for (const [i, img] of product.images.slice(0, MAX_IMAGES).entries()) {
    try {
      const filePath = await safeDownloadImage(img, destDir, `ingest_${Date.now()}_${i}`);
      saved.push(`/api/files/${proj.id}/${basename(filePath)}`);
    } catch {
      /* Skip images that fail to download or are blocked by SSRF protection */
    }
  }
  if (saved.length > 0) {
    await db.update(projects).set({ productImages: saved, updatedAt: new Date() }).where(eq(projects.id, proj.id));
  }

  return NextResponse.json({ projectId: proj.id, product, productImages: saved });
}
