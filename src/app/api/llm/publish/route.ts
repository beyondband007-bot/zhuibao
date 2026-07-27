import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { extractJSON } from "@/lib/script-engine/generator";
import { buildPublishPrompt } from "@/lib/publish-pack";
import { apiError, errText } from "@/lib/api-error";
import { resolveLLMConfig } from "@/lib/server-runtime-config";

/**
 * Generate publish copy: 3 titles, #hashtags, and a one-line promotional caption.
 * Used for copy-pasting when publishing commerce videos to Douyin/Kuaishou/Xiaohongshu.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { productName, productDescription, category, platform, llmConfig, locale } = body;
    const resolvedLLMConfig = resolveLLMConfig(llmConfig);

    if (!productName) {
      return apiError(req, "缺少商品名称", "Missing product name");
    }
    if (!resolvedLLMConfig.baseUrl || !resolvedLLMConfig.apiKey || !resolvedLLMConfig.model) {
      return apiError(req, "请先配置 LLM", "Please configure the LLM first");
    }

    const client = new OpenAI({ baseURL: resolvedLLMConfig.baseUrl, apiKey: resolvedLLMConfig.apiKey });
    const en = locale === "en";
    const prompt = buildPublishPrompt({ productName, category, productDescription, platform }, en ? "en" : "zh");

    const resp = await client.chat.completions.create({
      model: resolvedLLMConfig.model,
      messages: [
        { role: "system", content: en ? "You only output JSON, no explanation." : "你只输出 JSON，不输出任何解释。" },
        { role: "user", content: prompt },
      ],
      temperature: 0.9,
      max_tokens: 1200,
    });

    const content = resp.choices[0]?.message?.content;
    if (!content) throw new Error("LLM 未返回内容");

    const parsed = JSON.parse(extractJSON(content)) as {
      titles?: string[];
      hashtags?: string[];
      caption?: string;
    };

    return NextResponse.json({
      titles: Array.isArray(parsed.titles) ? parsed.titles.slice(0, 3) : [],
      hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : [],
      caption: parsed.caption ?? "",
    });
  } catch (error) {
    console.error("生成发布文案失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "生成失败", "Generation failed") },
      { status: 500 }
    );
  }
}
