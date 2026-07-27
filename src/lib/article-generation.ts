import "server-only";

import OpenAI from "openai";
import { and, eq, inArray } from "drizzle-orm";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import { getDb } from "@/lib/db";
import {
  articleImages,
  articlePackages,
  articleVariants,
  projects,
  type ArticleImageRole,
  type ArticlePlatform,
  type ArticleProductSnapshot,
} from "@/lib/db/schema";
import { createProvider } from "@/lib/providers";
import { getDataDir } from "@/lib/paths";
import { toRemoteUsableImage } from "@/lib/remote-image";
import {
  getArticleImageRuntimeConfig,
  getKieUploadBaseUrl,
  getProviderServerBaseUrl,
  getProviderServerKey,
  getServerLLMConfig,
} from "@/lib/server-runtime-config";

export interface ArticleVariantDraft {
  title: string;
  summary: string;
  body: string;
  tags: string[];
}

interface ImageSpec {
  platform: ArticlePlatform;
  role: ArticleImageRole;
  position: number;
  ratio: "3:4" | "2.35:1";
  width: number;
  height: number;
  prompt: string;
}

const PLATFORM_LABELS: Record<ArticlePlatform, string> = {
  xiaohongshu: "小红书",
  douyin: "抖音",
  wechat_official: "微信公众号",
};

const ROLE_LABELS: Record<ArticleImageRole, string> = {
  cover: "吸睛封面",
  selling_point: "核心卖点",
  detail_scene: "商品细节与使用场景",
  summary: "总结与行动引导",
};

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first === -1 || last <= first) throw new Error("LLM 未返回合法 JSON");
  return JSON.parse(trimmed.slice(first, last + 1));
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim().replace(/^#+/, ""))
    .filter(Boolean)
    .slice(0, 10);
}

function parseVariant(value: unknown, platform: ArticlePlatform): ArticleVariantDraft {
  if (!value || typeof value !== "object") {
    throw new Error(`${PLATFORM_LABELS[platform]}文案缺失`);
  }
  const raw = value as Record<string, unknown>;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  if (!title || !body) throw new Error(`${PLATFORM_LABELS[platform]}文案字段不完整`);
  return {
    title: title.slice(0, 120),
    summary: summary.slice(0, 300),
    body: body.slice(0, 6000),
    tags: cleanTags(raw.tags),
  };
}

async function generateCopy(
  snapshot: ArticleProductSnapshot,
  platforms: ArticlePlatform[]
): Promise<Record<ArticlePlatform, ArticleVariantDraft>> {
  const llm = getServerLLMConfig();
  if (!llm.apiKey || !llm.baseUrl || !llm.model) {
    throw new Error("LLM 未配置：请在服务端配置 CLIPFORGE_LLM_API_KEY（或 QWEN_API_KEY）");
  }

  const platformRules = platforms
    .map((platform) => {
      if (platform === "xiaohongshu") {
        return "xiaohongshu：标题自然有吸引力；正文分段、有真实体验感；5-8个标签；summary为一句摘要。";
      }
      if (platform === "douyin") {
        return "douyin：标题适合封面；正文为80-180字短文案；4-7个话题；summary为20-40字卖点。";
      }
      return "wechat_official：标题清晰可信；summary为60-100字摘要；正文为500-1000字、有小标题的公众号文章；3-5个关键词。";
    })
    .join("\n");

  const prompt = `你是电商内容编辑。请根据以下已经由用户确认的商品事实，生成多平台图文文案。

商品名称：${snapshot.name}
价格：${snapshot.price || "未提供"}
商品描述/卖点：${snapshot.description || "未提供"}
商品来源：${snapshot.sourceUrl || "未提供"}

硬性规则：
1. 只能使用上面的事实，不得虚构销量、功效、排名、认证、用户评价、赠品、折扣或品牌历史。
2. 不确定的信息不要写；价格为空时不要编造价格。
3. 避免“第一、最好、百分百、治愈”等绝对化或高风险广告表达。
4. 输出必须是严格 JSON，不要 Markdown，不要额外解释。

平台要求：
${platformRules}

返回结构：
{
  "variants": {
    "xiaohongshu": {"title":"","summary":"","body":"","tags":[]},
    "douyin": {"title":"","summary":"","body":"","tags":[]},
    "wechat_official": {"title":"","summary":"","body":"","tags":[]}
  }
}
只需要返回本次请求的平台：${platforms.join(", ")}。`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const client = new OpenAI({ baseURL: llm.baseUrl, apiKey: llm.apiKey });
      const response = await client.chat.completions.create({
        model: llm.model,
        messages: [
          { role: "system", content: "你只输出符合要求的 JSON 对象。" },
          { role: "user", content: prompt },
        ],
        temperature: 0.65,
        max_tokens: 4096,
        response_format: { type: "json_object" },
      });
      const parsed = extractJson(response.choices[0]?.message?.content || "") as Record<string, unknown>;
      const rawVariants = parsed.variants;
      if (!rawVariants || typeof rawVariants !== "object") throw new Error("LLM 返回缺少 variants");

      const result = {} as Record<ArticlePlatform, ArticleVariantDraft>;
      for (const platform of platforms) {
        result[platform] = parseVariant((rawVariants as Record<string, unknown>)[platform], platform);
      }
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`图文文案生成失败：${message}`);
}

function commonVisualRules(snapshot: ArticleProductSnapshot, style: string): string {
  const styleText =
    style === "lifestyle"
      ? "真实生活方式摄影，温暖自然光，有使用场景和空间层次"
      : style === "minimal"
        ? "极简高级电商视觉，大面积留白，克制配色，编辑感排版"
        : "现代电商海报，干净明亮，清晰信息层级，具有社交媒体传播感";
  return `${styleText}。商品“${snapshot.name}”是画面绝对主体。严格保持参考图中商品外观、包装、颜色、Logo、标签和已有文字不变，不改变规格，不杜撰配件。画面内如需中文标题，必须清晰、简短、可读；不得加入未提供的价格、销量、功效、认证或促销信息。`;
}

function createImageSpecs(
  snapshot: ArticleProductSnapshot,
  variants: Partial<Record<ArticlePlatform, ArticleVariantDraft>>,
  platforms: ArticlePlatform[],
  style: string
): ImageSpec[] {
  const rules = commonVisualRules(snapshot, style);
  const specs: ImageSpec[] = [];
  if (platforms.includes("xiaohongshu")) {
    const copy = variants.xiaohongshu!;
    const roles: ArticleImageRole[] = ["cover", "selling_point", "detail_scene", "summary"];
    roles.forEach((role, index) => {
      const focus =
        role === "cover"
          ? `封面主标题围绕“${copy.title}”，视觉冲击强，商品完整清晰`
          : role === "selling_point"
            ? `把已知核心卖点做成简洁信息卡：${copy.summary || snapshot.description}`
            : role === "detail_scene"
              ? `展示商品细节和合理使用场景，不添加参考图中没有的配件`
              : `用简洁总结卡收束内容，行动引导只表达“了解更多/查看商品”，不虚构优惠`;
      specs.push({
        platform: "xiaohongshu",
        role,
        position: index,
        ratio: "3:4",
        width: 1728,
        height: 2304,
        prompt: `小红书3:4图文卡第${index + 1}张，${ROLE_LABELS[role]}。${focus}。${rules}`,
      });
    });
  }
  if (platforms.includes("douyin")) {
    const copy = variants.douyin!;
    specs.push({
      platform: "douyin",
      role: "cover",
      position: 0,
      ratio: "3:4",
      width: 1728,
      height: 2304,
      prompt: `抖音3:4商品封面。标题围绕“${copy.title}”，主体位于视觉中心，顶部和底部保留安全区，适合信息流缩略图。${rules}`,
    });
  }
  if (platforms.includes("wechat_official")) {
    const copy = variants.wechat_official!;
    specs.push({
      platform: "wechat_official",
      role: "cover",
      position: 0,
      ratio: "2.35:1",
      width: 3072,
      height: 1307,
      prompt: `微信公众号2.35:1文章头图。主题围绕“${copy.title}”，横向构图，商品置于中央安全区域，四周保留裁切空间，专业可信。${rules}`,
    });
  }
  return specs;
}

async function persistGeneratedImage(
  projectId: string,
  packageId: string,
  imageId: string,
  sourceUrl: string
): Promise<string> {
  if (!/^[a-zA-Z0-9-]+$/.test(projectId) || !/^[a-zA-Z0-9-]+$/.test(packageId)) {
    throw new Error("无效的图文项目标识");
  }
  let buffer: Buffer;
  let mime = "image/jpeg";
  if (sourceUrl.startsWith("data:")) {
    const comma = sourceUrl.indexOf(",");
    if (comma < 0) throw new Error("无法解析生图结果");
    const meta = sourceUrl.slice(5, comma);
    mime = meta.split(";")[0] || mime;
    buffer = /;base64/i.test(meta)
      ? Buffer.from(sourceUrl.slice(comma + 1), "base64")
      : Buffer.from(decodeURIComponent(sourceUrl.slice(comma + 1)));
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    const response = await fetch(sourceUrl, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!response.ok) throw new Error(`下载生图结果失败：HTTP ${response.status}`);
    mime = response.headers.get("content-type") || mime;
    buffer = Buffer.from(await response.arrayBuffer());
  }
  if (buffer.byteLength > 30 * 1024 * 1024) throw new Error("生图结果超过 30MB 限制");
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  const dir = join(getDataDir(), "uploads", projectId, "article", packageId);
  await mkdir(dir, { recursive: true });
  const fileName = `${imageId}.${ext}`;
  await writeFile(join(dir, fileName), buffer);
  return `/api/files/${projectId}/article/${packageId}/${fileName}`;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function generateImageRows(
  projectId: string,
  packageId: string,
  rows: Array<typeof articleImages.$inferSelect>,
  primaryImage: string
): Promise<void> {
  const imageConfig = getArticleImageRuntimeConfig();
  const providerName = imageConfig.provider;
  const apiKey = getProviderServerKey(providerName);
  const model = imageConfig.model;
  if (!apiKey) {
    const expected = providerName === "kie"
      ? "KIE_API_KEY（或 CLIPFORGE_KIE_API_KEY）"
      : `${providerName} 对应的服务端 API Key`;
    throw new Error(`生图服务未配置：请配置 ${expected}`);
  }
  const provider = createProvider({
    name: providerName,
    apiKey,
    baseUrl: getProviderServerBaseUrl(providerName),
    extra: providerName === "kie"
      ? { uploadBaseUrl: getKieUploadBaseUrl() }
      : undefined,
  });
  const referenceImageUrl = await toRemoteUsableImage(primaryImage);
  if (!referenceImageUrl) throw new Error("缺少商品主图，无法保持商品一致性");
  const db = getDb();

  await runWithConcurrency(rows, 2, async (row) => {
    await db.update(articleImages).set({
      status: "generating",
      error: null,
      provider: providerName,
      model,
      updatedAt: new Date(),
    }).where(eq(articleImages.id, row.id));
    try {
      const width = row.ratio === "2.35:1" ? 3072 : 1728;
      const height = row.ratio === "2.35:1" ? 1307 : 2304;
      const result = await provider.generateImage({
        modelId: model,
        mode: "image-to-image",
        prompt: row.prompt,
        referenceImageUrl,
        width,
        height,
        count: 1,
        extra: providerName === "kie"
          ? { resolution: imageConfig.resolution }
          : undefined,
      });
      const sourceUrl = result.imageUrls[0];
      if (!sourceUrl) throw new Error("生图完成但没有返回图片");
      const filePath = await persistGeneratedImage(projectId, packageId, row.id, sourceUrl);
      await db.update(articleImages).set({
        status: "done",
        taskId: result.taskId,
        sourceUrl,
        filePath,
        provider: providerName,
        model: result.modelId || model,
        error: null,
        updatedAt: new Date(),
      }).where(eq(articleImages.id, row.id));
    } catch (error) {
      await db.update(articleImages).set({
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        updatedAt: new Date(),
      }).where(eq(articleImages.id, row.id));
    }
  });
}

async function updatePackageTerminalStatus(packageId: string): Promise<void> {
  const db = getDb();
  const rows = await db.select().from(articleImages).where(eq(articleImages.packageId, packageId));
  const done = rows.filter((row) => row.status === "done").length;
  const failed = rows.filter((row) => row.status === "failed").length;
  const status = failed === 0 && done === rows.length
    ? "completed"
    : done > 0
      ? "partial"
      : "failed";
  const error = failed > 0 ? `${failed} 张图片生成失败，可仅重试失败项` : null;
  await db.update(articlePackages).set({ status, error, updatedAt: new Date() })
    .where(eq(articlePackages.id, packageId));
}

export async function generateArticlePackage(packageId: string): Promise<void> {
  const db = getDb();
  await db.update(articlePackages).set({ status: "generating", error: null, updatedAt: new Date() })
    .where(eq(articlePackages.id, packageId));
  try {
    const [pkg] = await db.select().from(articlePackages).where(eq(articlePackages.id, packageId));
    if (!pkg) throw new Error("图文包不存在");
    const [project] = await db.select().from(projects).where(eq(projects.id, pkg.projectId));
    if (!project) throw new Error("项目不存在");
    const platforms = pkg.platforms as ArticlePlatform[];
    const snapshot = pkg.productSnapshot as ArticleProductSnapshot;
    const variants = await generateCopy(snapshot, platforms);

    await db.delete(articleImages).where(eq(articleImages.packageId, packageId));
    await db.delete(articleVariants).where(eq(articleVariants.packageId, packageId));
    await db.insert(articleVariants).values(platforms.map((platform) => ({
      packageId,
      platform,
      ...variants[platform],
    })));

    const specs = createImageSpecs(snapshot, variants, platforms, pkg.style);
    const imageConfig = getArticleImageRuntimeConfig();
    const inserted = await db.insert(articleImages).values(specs.map((spec) => ({
      packageId,
      platform: spec.platform,
      role: spec.role,
      position: spec.position,
      ratio: spec.ratio,
      prompt: spec.prompt,
      provider: imageConfig.provider,
      model: imageConfig.model,
      status: "pending" as const,
    }))).returning();

    await db.update(articlePackages).set({
      provider: imageConfig.provider,
      model: imageConfig.model,
      updatedAt: new Date(),
    }).where(eq(articlePackages.id, packageId));
    await generateImageRows(project.id, packageId, inserted, snapshot.primaryImage);
    await updatePackageTerminalStatus(packageId);
  } catch (error) {
    await db.update(articlePackages).set({
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      updatedAt: new Date(),
    }).where(eq(articlePackages.id, packageId));
  }
}

export async function regenerateArticleImages(
  packageId: string,
  options: { imageId?: string; failedOnly?: boolean }
): Promise<void> {
  const db = getDb();
  const [pkg] = await db.select().from(articlePackages).where(eq(articlePackages.id, packageId));
  if (!pkg) throw new Error("图文包不存在");
  const snapshot = pkg.productSnapshot as ArticleProductSnapshot;
  let rows = await db.select().from(articleImages).where(eq(articleImages.packageId, packageId));
  if (options.imageId) rows = rows.filter((row) => row.id === options.imageId);
  if (options.failedOnly) rows = rows.filter((row) => row.status === "failed");
  if (rows.length === 0) throw new Error("没有需要重新生成的图片");

  await db.update(articlePackages).set({ status: "generating", error: null, updatedAt: new Date() })
    .where(eq(articlePackages.id, packageId));
  await db.update(articleImages).set({
    status: "pending",
    error: null,
    updatedAt: new Date(),
  }).where(and(eq(articleImages.packageId, packageId), inArray(articleImages.id, rows.map((row) => row.id))));

  await generateImageRows(pkg.projectId, packageId, rows, snapshot.primaryImage);
  await updatePackageTerminalStatus(packageId);
}
