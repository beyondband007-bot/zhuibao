import "server-only";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  productCandidateImages,
  productCandidateSources,
  productCandidates,
  productSearches,
  type ProductSearchFilters,
} from "@/lib/db/schema";
import { getServerLLMConfig } from "@/lib/server-runtime-config";
import { safeFetch } from "@/lib/ssrf-guard";

const DEFAULT_ENDPOINT =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation";
const HOT_TERMS = /爆款|热销|畅销|推荐|榜单|人气|销量|回购|趋势|必买|top|best/i;
const COMMERCE_TERMS = /￥|¥|价格|优惠|折扣|券|销量|评价|已售|购买/i;
const QUANTIFIED_POPULARITY = /\d[\d,.万亿]*\s*(?:人|条|件|台)?\s*(?:评论|评价|好评|销量|已售|回购)|top\s*\d+|排名第?\s*\d+/i;
const POPULARITY_CLAIM = /评论|评价|好评|销量|已售|回购|热销|畅销|榜单|排名|top\s*\d*/i;
const MAX_SOURCE_HTML_BYTES = 2 * 1024 * 1024;
const SEARCH_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";

export interface ProductDiscoveryInput {
  query: string;
  filters: ProductSearchFilters;
}

export interface DiscoverySource {
  index: number;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  imageUrl?: string;
}

export interface DiscoveryCandidateDraft {
  title: string;
  brand?: string;
  category?: string;
  priceText?: string;
  description?: string;
  sellingPoints: string[];
  popularityReason?: string;
  sourceIndexes: number[];
  imageUrls: string[];
  imageSourceUrls: string[];
}

export interface ScoredDiscoveryCandidate extends DiscoveryCandidateDraft {
  normalizedTitle: string;
  popularityScore: number;
  confidenceScore: number;
  sources: DiscoverySource[];
}

interface QwenSearchResult {
  candidates: ScoredDiscoveryCandidate[];
  sources: DiscoverySource[];
  warnings: string[];
  model: string;
  requestId?: string;
}

type Fetcher = typeof fetch;

function cleanText(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cleanStringArray(value: unknown, maxItems = 8, maxLength = 500): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .map((item) => cleanText(item, maxLength))
      .filter(Boolean)
  )].slice(0, maxItems);
}

function cleanNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item >= 0)
  )].slice(0, 8);
}

function cleanImageUrls(value: unknown): string[] {
  return cleanStringArray(value, 8, 2000).filter((url) => /^https?:\/\//i.test(url));
}

export function extractPageImageUrl(html: string, pageUrl: string): string | undefined {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const priorities = ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"];
  const found = new Map<string, string>();
  for (const tag of metaTags.slice(0, 300)) {
    const attributes = new Map<string, string>();
    for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes.set(match[1].toLowerCase(), match[2] ?? match[3] ?? "");
    }
    const key = (attributes.get("property") || attributes.get("name") || "").toLowerCase();
    const content = attributes.get("content")?.trim();
    if (key && content && priorities.includes(key)) found.set(key, content);
  }
  let candidate = priorities.map((key) => found.get(key)).find(Boolean);
  if (!candidate) {
    candidate = html.match(/"image"\s*:\s*(?:"([^"]+)"|\[\s*"([^"]+)")/i)?.slice(1).find(Boolean);
  }
  if (!candidate) return undefined;
  try {
    const resolved = new URL(candidate.replace(/&amp;/g, "&"), pageUrl);
    return ["http:", "https:"].includes(resolved.protocol) ? resolved.href : undefined;
  } catch {
    return undefined;
  }
}

function decodeHtmlAttribute(value: string): string {
  return value
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

export function extractBingImageResult(
  html: string
): { imageUrl: string; sourceUrl?: string } | undefined {
  for (const match of html.matchAll(/\bm=(["'])([\s\S]*?)\1/gi)) {
    try {
      const meta = JSON.parse(decodeHtmlAttribute(match[2])) as Record<string, unknown>;
      const imageUrl = cleanImageUrls([meta.turl || meta.murl])[0];
      const sourceUrl = cleanImageUrls([meta.purl])[0];
      if (imageUrl) return { imageUrl, sourceUrl };
    } catch {}
  }
  return undefined;
}

export function normalizeDiscoveryQuery(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function normalizeCandidateTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/官方旗舰店|品牌旗舰店|旗舰店|官方店|官方|同款|爆款|热销|推荐|新款|正品/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 240);
}

function extractJsonObject(content: string): Record<string, unknown> {
  const stripped = content
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("搜索模型没有返回可解析的 JSON");
  return JSON.parse(stripped.slice(start, end + 1)) as Record<string, unknown>;
}

function extractMessageContent(payload: Record<string, unknown>): string {
  const output = payload.output as Record<string, unknown> | undefined;
  const choices = output?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const message = (choices[0] as Record<string, unknown>)?.message as Record<string, unknown> | undefined;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => typeof part === "string" ? part : cleanText((part as Record<string, unknown>)?.text, 20000))
      .join("\n");
  }
  return "";
}

function extractSources(payload: Record<string, unknown>): DiscoverySource[] {
  const output = payload.output as Record<string, unknown> | undefined;
  const searchInfo = output?.search_info as Record<string, unknown> | undefined;
  const rawResults = searchInfo?.search_results;
  if (!Array.isArray(rawResults)) return [];
  const seen = new Set<string>();
  const sources: DiscoverySource[] = [];
  for (const [position, raw] of rawResults.entries()) {
    const item = raw as Record<string, unknown>;
    const url = cleanText(item.url || item.link, 2000);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    let domain = "";
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch {}
    const rawIndex = Number(item.index);
    sources.push({
      index: Number.isInteger(rawIndex) ? rawIndex : position + 1,
      title: cleanText(item.title, 300) || domain || `来源 ${position + 1}`,
      url,
      domain,
      snippet: cleanText(item.snippet || item.description || item.content, 1200),
      publishedAt: cleanText(item.published_time || item.publish_time || item.date, 100) || undefined,
      imageUrl: cleanImageUrls([item.image_url || item.image || item.thumbnail])[0],
    });
  }
  return sources.slice(0, 40);
}

function keywordOverlap(query: string, title: string): number {
  const queryTokens = normalizeDiscoveryQuery(query).split(" ").filter((token) => token.length >= 2);
  if (queryTokens.length === 0) return 50;
  const normalizedTitle = normalizeDiscoveryQuery(title);
  const hits = queryTokens.filter((token) => normalizedTitle.includes(token)).length;
  return Math.round((hits / queryTokens.length) * 100);
}

function sourceMatchesTitle(source: DiscoverySource, title: string): boolean {
  const compact = normalizeCandidateTitle(title);
  if (!compact) return false;
  const haystack = normalizeCandidateTitle(`${source.title} ${source.snippet}`);
  if (haystack.includes(compact) || compact.includes(haystack)) return true;
  const tokens = normalizeDiscoveryQuery(title).split(" ").filter((token) => token.length >= 2);
  return tokens.some((token) => haystack.includes(token));
}

function scoreCandidate(
  query: string,
  draft: DiscoveryCandidateDraft,
  sources: DiscoverySource[]
): Pick<ScoredDiscoveryCandidate, "popularityScore" | "confidenceScore"> {
  const relevance = keywordOverlap(query, draft.title);
  const sourceSignal = Math.min(100, sources.length * 28);
  const hasRecentSource = sources.some((source) => Boolean(source.publishedAt));
  const recency = hasRecentSource ? 75 : 40;
  const completenessFields = [
    draft.title,
    draft.brand,
    draft.category,
    draft.priceText,
    draft.description,
    draft.imageUrls[0],
  ].filter(Boolean).length;
  const completeness = Math.round((completenessFields / 6) * 100);
  const sourceText = sources.map((source) => `${source.title} ${source.snippet}`).join(" ");
  const contentHeat = HOT_TERMS.test(sourceText) ? 80 : 35;
  const commerce = COMMERCE_TERMS.test(sourceText) || Boolean(draft.priceText) ? 75 : 30;
  const popularityScore = Math.max(0, Math.min(100, Math.round(
    relevance * 0.3 +
    sourceSignal * 0.2 +
    recency * 0.15 +
    completeness * 0.15 +
    contentHeat * 0.1 +
    commerce * 0.1
  )));
  const confidenceScore = Math.max(0, Math.min(100, Math.round(
    Math.min(100, sources.length * 32) * 0.5 +
    completeness * 0.35 +
    (draft.sellingPoints.length > 0 ? 100 : 0) * 0.15
  )));
  return { popularityScore, confidenceScore };
}

function evidenceSafePopularityReason(
  reason: string | undefined,
  sources: DiscoverySource[]
): string | undefined {
  const cleaned = cleanText(reason, 500) || undefined;
  if (!cleaned) return undefined;
  const evidence = sources.map((source) => `${source.title} ${source.snippet}`).join(" ");
  const hasDetailedEvidence = sources.some((source) => Boolean(source.snippet));
  if (!hasDetailedEvidence || (QUANTIFIED_POPULARITY.test(cleaned) && !QUANTIFIED_POPULARITY.test(evidence))) {
    return sources.length > 1
      ? `该商品出现在 ${sources.length} 个公开商品页或榜单来源中，具体热度数据请打开来源复核。`
      : "该商品出现在公开商品页或榜单来源中，具体热度数据请打开来源复核。";
  }
  return cleaned;
}

function evidenceSafeSellingPoints(
  value: unknown,
  sources: DiscoverySource[]
): string[] {
  const points = cleanStringArray(value, 8, 300);
  const evidence = sources.map((source) => `${source.title} ${source.snippet}`).join(" ");
  return points
    .filter((point) => !POPULARITY_CLAIM.test(point) || evidence.includes(point))
    .slice(0, 5);
}

function evidenceSafeDescription(
  value: unknown,
  sources: DiscoverySource[]
): string | undefined {
  const description = cleanText(value, 1800);
  if (!description || !POPULARITY_CLAIM.test(description)) return description || undefined;
  const evidence = sources.map((source) => `${source.title} ${source.snippet}`).join(" ");
  const sanitized = description
    .split(/(?<=[。！？；;])/)
    .filter((sentence) => !POPULARITY_CLAIM.test(sentence) || evidence.includes(sentence.trim()))
    .join("")
    .trim();
  return sanitized || undefined;
}

async function sourcePageImage(source: DiscoverySource): Promise<string | undefined> {
  const response = await safeFetch(source.url, {
    headers: {
      "User-Agent": SEARCH_UA,
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!response.ok) return undefined;
  const contentType = response.headers.get("content-type")?.toLowerCase() || "";
  if (contentType && !contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
    return undefined;
  }
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > MAX_SOURCE_HTML_BYTES) return undefined;
  const html = (await response.text()).slice(0, MAX_SOURCE_HTML_BYTES);
  return extractPageImageUrl(html, source.url);
}

async function bingImageFor(title: string): Promise<{ imageUrl: string; sourceUrl?: string } | undefined> {
  const searchUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(title)}&form=HDRSC2&first=1`;
  const response = await safeFetch(searchUrl, {
    headers: {
      "User-Agent": SEARCH_UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    },
  });
  if (!response.ok) return undefined;
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > MAX_SOURCE_HTML_BYTES) return undefined;
  const html = (await response.text()).slice(0, MAX_SOURCE_HTML_BYTES);
  return extractBingImageResult(html);
}

async function enrichCandidateImages(candidates: ScoredDiscoveryCandidate[]): Promise<number> {
  const cache = new Map<string, Promise<string | undefined>>();
  let missing = 0;
  for (const candidate of candidates) {
    if (candidate.imageUrls.length > 0) continue;
    for (const source of candidate.sources.slice(0, 2)) {
      let pending = cache.get(source.url);
      if (!pending) {
        pending = sourcePageImage(source).catch(() => undefined);
        cache.set(source.url, pending);
      }
      const imageUrl = await pending;
      if (imageUrl) {
        candidate.imageUrls = [imageUrl];
        candidate.imageSourceUrls = [source.url];
        break;
      }
    }
    if (candidate.imageUrls.length === 0) {
      const fallback = await bingImageFor(candidate.title).catch(() => undefined);
      if (fallback?.imageUrl) {
        candidate.imageUrls = [fallback.imageUrl];
        candidate.imageSourceUrls = [fallback.sourceUrl || ""];
      }
    }
    if (candidate.imageUrls.length === 0) missing += 1;
  }
  return missing;
}

export function parseQwenDiscoveryResponse(
  payload: Record<string, unknown>,
  query: string,
  model = "qwen-plus"
): QwenSearchResult {
  const sources = extractSources(payload);
  const content = extractMessageContent(payload);
  const warnings: string[] = [];
  let rawCandidates: unknown[] = [];
  try {
    const parsed = extractJsonObject(content);
    rawCandidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }

  if (rawCandidates.length === 0 && sources.length > 0) {
    rawCandidates = sources.slice(0, 12).map((source) => ({
      title: source.title,
      description: source.snippet,
      sourceIndexes: [source.index],
      sellingPoints: [],
      imageUrls: source.imageUrl ? [source.imageUrl] : [],
      popularityReason: "来自联网搜索结果，需用户进一步校对",
    }));
    warnings.push("模型结构化候选为空，已使用搜索来源生成基础候选");
  }

  const dedup = new Map<string, ScoredDiscoveryCandidate>();
  for (const raw of rawCandidates.slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const title = cleanText(item.title, 240);
    const normalizedTitle = normalizeCandidateTitle(title);
    if (!title || !normalizedTitle) continue;
    const requestedIndexes = cleanNumberArray(item.sourceIndexes || item.source_indexes || item.sources);
    let matchedSources = sources.filter((source) => requestedIndexes.includes(source.index));
    if (matchedSources.length === 0) matchedSources = sources.filter((source) => sourceMatchesTitle(source, title)).slice(0, 4);
    if (matchedSources.length === 0) matchedSources = sources.slice(0, 2);
    const sourceImages = matchedSources.map((source) => source.imageUrl).filter((url): url is string => Boolean(url));
    const draft: DiscoveryCandidateDraft = {
      title,
      brand: cleanText(item.brand, 120) || undefined,
      category: cleanText(item.category, 120) || undefined,
      priceText: cleanText(item.priceText || item.price, 120) || undefined,
      description: evidenceSafeDescription(item.description, matchedSources),
      sellingPoints: evidenceSafeSellingPoints(item.sellingPoints || item.selling_points, matchedSources),
      popularityReason: evidenceSafePopularityReason(
        cleanText(item.popularityReason || item.popularity_reason, 500) || undefined,
        matchedSources
      ),
      sourceIndexes: matchedSources.map((source) => source.index),
      imageUrls: [...new Set([...cleanImageUrls(item.imageUrls || item.images), ...sourceImages])].slice(0, 8),
      imageSourceUrls: [],
    };
    draft.imageSourceUrls = draft.imageUrls.map(() => matchedSources[0]?.url || "");
    const scores = scoreCandidate(query, draft, matchedSources);
    const candidate: ScoredDiscoveryCandidate = {
      ...draft,
      ...scores,
      normalizedTitle,
      sources: matchedSources,
    };
    const existing = dedup.get(normalizedTitle);
    if (!existing || candidate.confidenceScore > existing.confidenceScore) dedup.set(normalizedTitle, candidate);
  }

  const requestId = cleanText(
    (payload.request_id as string | undefined) ||
    ((payload.output as Record<string, unknown> | undefined)?.request_id as string | undefined),
    200
  ) || undefined;
  return {
    candidates: [...dedup.values()]
      .sort((a, b) => b.popularityScore - a.popularityScore || b.confidenceScore - a.confidenceScore)
      .slice(0, 12),
    sources,
    warnings,
    model,
    requestId,
  };
}

function discoveryPrompt(input: ProductDiscoveryInput): string {
  const { filters } = input;
  const constraints = [
    filters.audience ? `目标人群：${filters.audience}` : "",
    filters.priceMin != null || filters.priceMax != null
      ? `价格范围：${filters.priceMin ?? "不限"}～${filters.priceMax ?? "不限"}元`
      : "",
    filters.timeRange && filters.timeRange !== "all" ? `关注时间：${filters.timeRange}` : "",
  ].filter(Boolean).join("；");
  return [
    "你是电商商品发现引擎。请联网搜索公开商品页、榜单、测评和行业内容，找出与用户需求相关的8到12个热门商品候选。",
    `用户需求：${input.query}${constraints ? `；${constraints}` : ""}`,
    "只使用搜索结果中能找到依据的事实。不得虚构销量、评价数、排名、功效、认证、价格或品牌。",
    "同一商品的不同链接必须合并。商品名应具体到品牌/系列/型号；如果证据不足，宁可返回较少候选。",
    "sourceIndexes 必须填写联网搜索来源序号；imageUrls 只能填写搜索来源中明确出现的公开图片地址。",
    "仅输出严格 JSON，不要 Markdown，不要解释。结构如下：",
    '{"candidates":[{"title":"商品名称","brand":"","category":"","priceText":"","description":"","sellingPoints":[""],"popularityReason":"","sourceIndexes":[1,2],"imageUrls":["https://..."]}]}',
  ].join("\n");
}

export function getProductDiscoveryConfig() {
  const llm = getServerLLMConfig();
  return {
    endpoint: process.env.CLIPFORGE_DISCOVERY_BASE_URL?.trim() || DEFAULT_ENDPOINT,
    apiKey: process.env.CLIPFORGE_DISCOVERY_API_KEY?.trim() || llm.apiKey,
    model: process.env.CLIPFORGE_DISCOVERY_MODEL?.trim() || "qwen-plus",
  };
}

export function qwenFreshnessFor(timeRange: ProductSearchFilters["timeRange"]): 30 | 180 | 365 | undefined {
  if (timeRange === "30d") return 30;
  // DashScope does not accept 90; 180 is the nearest supported window that
  // still includes the user's requested last-90-day evidence.
  if (timeRange === "90d") return 180;
  if (timeRange === "1y") return 365;
  return undefined;
}

export async function searchWithQwen(
  input: ProductDiscoveryInput,
  fetcher: Fetcher = fetch
): Promise<QwenSearchResult> {
  const config = getProductDiscoveryConfig();
  if (!config.apiKey) throw new Error("Qwen 联网搜索未配置：缺少服务端 DashScope API Key");
  const freshness = qwenFreshnessFor(input.filters.timeRange);
  const response = await fetcher(config.endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      input: {
        messages: [
          { role: "system", content: "你负责发现可追溯的商品候选并输出严格 JSON。" },
          { role: "user", content: discoveryPrompt(input) },
        ],
      },
      parameters: {
        result_format: "message",
        enable_search: true,
        search_options: {
          forced_search: true,
          enable_source: true,
          search_strategy: "turbo",
          ...(freshness ? { freshness } : {}),
        },
      },
    }),
    signal: AbortSignal.timeout(60000),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const message = cleanText(
      (payload.message as string | undefined) ||
      ((payload.error as Record<string, unknown> | undefined)?.message as string | undefined),
      1000
    );
    throw new Error(`Qwen 联网搜索失败（HTTP ${response.status}）：${message || "未知错误"}`);
  }
  return parseQwenDiscoveryResponse(payload, input.query, config.model);
}

export async function runProductDiscovery(searchId: string): Promise<void> {
  const db = getDb();
  const startedAt = Date.now();
  const [search] = await db.select().from(productSearches).where(eq(productSearches.id, searchId));
  if (!search) return;
  const config = getProductDiscoveryConfig();
  await db.update(productSearches).set({
    status: "searching",
    model: config.model,
    updatedAt: new Date(),
    error: null,
  }).where(eq(productSearches.id, searchId));
  try {
    const result = await searchWithQwen({ query: search.query, filters: search.filters });
    const candidatesWithoutImages = await enrichCandidateImages(result.candidates);
    if (candidatesWithoutImages > 0) {
      result.warnings.push(`${candidatesWithoutImages} 个候选未能从公开来源提取商品图片，可在确认页手动补充`);
    }
    await db.update(productSearches).set({
      status: "normalizing",
      providerRequestId: result.requestId || null,
      warnings: result.warnings,
      updatedAt: new Date(),
    }).where(eq(productSearches.id, searchId));
    await db.delete(productCandidates).where(eq(productCandidates.searchId, searchId));

    for (const candidate of result.candidates) {
      const [row] = await db.insert(productCandidates).values({
        searchId,
        title: candidate.title,
        normalizedTitle: candidate.normalizedTitle,
        brand: candidate.brand || null,
        category: candidate.category || null,
        priceText: candidate.priceText || null,
        description: candidate.description || null,
        sellingPoints: candidate.sellingPoints,
        popularityScore: candidate.popularityScore,
        confidenceScore: candidate.confidenceScore,
        popularityReason: candidate.popularityReason || null,
      }).returning();
      if (candidate.sources.length > 0) {
        await db.insert(productCandidateSources).values(candidate.sources.map((source, index) => ({
          candidateId: row.id,
          title: source.title,
          url: source.url,
          domain: source.domain,
          snippet: source.snippet || null,
          publishedAt: source.publishedAt || null,
          sourceRank: index,
        })));
      }
      if (candidate.imageUrls.length > 0) {
        await db.insert(productCandidateImages).values(candidate.imageUrls.map((url, index) => ({
          candidateId: row.id,
          url,
          sourceUrl: candidate.imageSourceUrls[index] || candidate.sources[index]?.url || candidate.sources[0]?.url || null,
          position: index,
        })));
      }
    }

    if (result.candidates.length === 0) throw new Error("联网搜索完成，但没有生成可用的商品候选");
    await db.update(productSearches).set({
      status: result.warnings.length > 0 ? "partial" : "completed",
      resultCount: result.candidates.length,
      durationMs: Date.now() - startedAt,
      warnings: result.warnings,
      updatedAt: new Date(),
      expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
    }).where(eq(productSearches.id, searchId));
  } catch (error) {
    await db.update(productSearches).set({
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
      updatedAt: new Date(),
    }).where(eq(productSearches.id, searchId));
  }
}
