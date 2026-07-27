import { after, NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { productSearches, type ProductSearchFilters } from "@/lib/db/schema";
import { normalizeDiscoveryQuery, runProductDiscovery } from "@/lib/product-discovery";
import { apiError } from "@/lib/api-error";

export const maxDuration = 120;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function number(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function filtersFrom(value: unknown): ProductSearchFilters {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const timeRange = ["30d", "90d", "1y", "all"].includes(String(raw.timeRange))
    ? raw.timeRange as ProductSearchFilters["timeRange"]
    : "90d";
  return {
    audience: text(raw.audience, 160) || undefined,
    priceMin: number(raw.priceMin),
    priceMax: number(raw.priceMax),
    timeRange,
    platforms: Array.isArray(raw.platforms)
      ? [...new Set(raw.platforms.map((item) => text(item, 40)).filter(Boolean))].slice(0, 8)
      : ["web"],
  };
}

export async function GET() {
  const db = getDb();
  const rows = await db.select().from(productSearches)
    .orderBy(desc(productSearches.createdAt))
    .limit(20);
  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError(req, "请求体不是合法 JSON", "Request body is not valid JSON");
  }
  const query = text(body.query, 200);
  if (query.length < 2) return apiError(req, "请输入至少2个字符的商品名称", "Enter at least 2 characters");
  const normalizedQuery = normalizeDiscoveryQuery(query);
  const filters = filtersFrom(body.filters);
  const forceRefresh = body.forceRefresh === true;
  const db = getDb();

  if (!forceRefresh) {
    const cutoff = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const [cached] = await db.select().from(productSearches)
      .where(and(
        eq(productSearches.normalizedQuery, normalizedQuery),
        inArray(productSearches.status, ["completed", "partial"]),
        gt(productSearches.createdAt, cutoff)
      ))
      .orderBy(desc(productSearches.createdAt))
      .limit(1);
    if (cached) {
      return NextResponse.json({ searchId: cached.id, status: cached.status, cached: true });
    }
  }

  const [search] = await db.insert(productSearches).values({
    query,
    normalizedQuery,
    filters,
    status: "queued",
  }).returning();
  after(() => runProductDiscovery(search.id));
  return NextResponse.json({ searchId: search.id, status: search.status, cached: false }, { status: 202 });
}
