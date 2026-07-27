import "server-only";

import { SERVER_CONFIG_REF, isServerConfigRef } from "@/lib/server-config-ref";
import type { TTSConfig } from "@/lib/tts";

export interface RuntimeLLMConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  visionModel?: string;
}

export interface PublicRuntimeConfig {
  llm: {
    configured: boolean;
    provider: string;
    baseUrl: string;
    model: string;
    visionModel: string;
  };
  providers: Record<string, {
    configured: boolean;
    baseUrl: string;
  }>;
  tts: {
    configured: boolean;
    enabled: boolean;
    provider: "minimax";
    baseUrl: string;
    model: string;
    voice: string;
    speed: number;
    groupId?: string;
  };
  defaults: {
    imageModel: string;
    videoModel: string;
  };
  articleImage: {
    configured: boolean;
    provider: string;
    model: string;
    resolution: string;
  };
}

const PROVIDER_ENV_KEYS: Record<string, string[]> = {
  "atlas-cloud": ["CLIPFORGE_ATLAS_API_KEY", "ATLAS_API_KEY"],
  "fal-ai": ["CLIPFORGE_FAL_API_KEY", "FAL_API_KEY"],
  replicate: ["CLIPFORGE_REPLICATE_API_KEY", "REPLICATE_API_TOKEN"],
  volcengine: ["CLIPFORGE_VOLCENGINE_API_KEY", "ARK_API_KEY"],
  alibaba: ["CLIPFORGE_ALIBABA_API_KEY", "DASHSCOPE_API_KEY", "QWEN_API_KEY"],
  siliconflow: ["CLIPFORGE_SILICONFLOW_API_KEY", "SILICONFLOW_API_KEY"],
  openai: ["CLIPFORGE_OPENAI_API_KEY", "OPENAI_API_KEY"],
  kie: ["CLIPFORGE_KIE_API_KEY", "KIE_API_KEY", "KIE_KEY"],
};

const PROVIDER_BASE_URLS: Record<string, string> = {
  "atlas-cloud": "https://api.atlascloud.ai/api/v1",
  "fal-ai": "https://queue.fal.run",
  replicate: "https://api.replicate.com/v1",
  volcengine: "https://ark.cn-beijing.volces.com/api/v3",
  alibaba: "https://dashscope.aliyuncs.com/api/v1",
  siliconflow: "https://api.siliconflow.cn/v1",
  openai: "https://api.openai.com/v1",
  kie: "https://api.kie.ai",
};

function firstEnv(names: string[]): string {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}

function minimaxBaseUrl(): string {
  const configured = firstEnv(["CLIPFORGE_TTS_BASE_URL", "MINIMAX_BASE_URL"]);
  const base = (configured || "https://api.minimaxi.com/v1").replace(/\/$/, "");
  return /\/v1$/i.test(base) ? base : `${base}/v1`;
}

export function getProviderServerKey(name: string): string {
  return firstEnv(PROVIDER_ENV_KEYS[name] ?? []);
}

export function getProviderServerBaseUrl(name: string): string {
  const envName = `CLIPFORGE_${name.replace(/-/g, "_").toUpperCase()}_BASE_URL`;
  return firstEnv([envName]) || PROVIDER_BASE_URLS[name] || "";
}

export function getKieUploadBaseUrl(): string {
  return firstEnv(["CLIPFORGE_KIE_UPLOAD_BASE_URL"]) || "https://kieai.redpandaai.co";
}

export function getArticleImageRuntimeConfig(): {
  provider: string;
  model: string;
  resolution: "1K" | "2K" | "4K";
  configured: boolean;
} {
  const provider =
    firstEnv(["CLIPFORGE_ARTICLE_IMAGE_PROVIDER"]) ||
    (getProviderServerKey("kie") ? "kie" : "volcengine");
  const defaultModel = provider === "kie"
    ? "gpt-image-2-image-to-image"
    : firstEnv(["CLIPFORGE_DEFAULT_IMAGE_MODEL"]) || "doubao-seedream-5-0-260128";
  const requestedResolution = firstEnv(["CLIPFORGE_ARTICLE_IMAGE_RESOLUTION", "CLIPFORGE_KIE_IMAGE_RESOLUTION"]);
  const resolution = ["1K", "2K", "4K"].includes(requestedResolution)
    ? requestedResolution as "1K" | "2K" | "4K"
    : "1K";
  return {
    provider,
    model: firstEnv(["CLIPFORGE_ARTICLE_IMAGE_MODEL"]) || defaultModel,
    resolution,
    configured: Boolean(getProviderServerKey(provider)),
  };
}

export function resolveProviderApiKey(name: string, supplied?: string): string {
  if (supplied && !isServerConfigRef(supplied)) return supplied;
  return getProviderServerKey(name);
}

export function resolveProviderBaseUrl(name: string, supplied?: string): string {
  return supplied || getProviderServerBaseUrl(name);
}

export function getServerLLMConfig(): RuntimeLLMConfig {
  return {
    baseUrl:
      firstEnv(["CLIPFORGE_LLM_BASE_URL", "QWEN_BASE_URL"]) ||
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: firstEnv([
      "CLIPFORGE_LLM_API_KEY",
      "QWEN_API_KEY",
      "DASHSCOPE_API_KEY",
      "DEEPSEEK_API_KEY",
    ]),
    model: firstEnv(["CLIPFORGE_LLM_MODEL", "QWEN_MODEL"]) || "qwen-vl-plus",
    visionModel:
      firstEnv(["CLIPFORGE_LLM_VISION_MODEL", "QWEN_VISION_MODEL", "QWEN_MODEL"]) ||
      "qwen-vl-plus",
  };
}

export function resolveLLMConfig(input?: Partial<RuntimeLLMConfig>): RuntimeLLMConfig {
  const server = getServerLLMConfig();
  return {
    baseUrl: input?.baseUrl || server.baseUrl,
    apiKey:
      input?.apiKey && !isServerConfigRef(input.apiKey)
        ? input.apiKey
        : server.apiKey,
    model: input?.model || server.model,
    visionModel: input?.visionModel || server.visionModel,
  };
}

export function getServerTTSConfig(): TTSConfig {
  return {
    provider: "minimax",
    baseUrl: minimaxBaseUrl(),
    apiKey: firstEnv(["CLIPFORGE_TTS_API_KEY", "MINIMAX_API_KEY"]),
    model: firstEnv(["CLIPFORGE_TTS_MODEL"]) || "speech-2.6-turbo",
    voice: firstEnv(["CLIPFORGE_TTS_VOICE"]) || "female-tianmei",
    speed: Number(firstEnv(["CLIPFORGE_TTS_SPEED"]) || "1"),
    groupId: firstEnv(["CLIPFORGE_TTS_GROUP_ID", "MINIMAX_GROUP_ID"]) || undefined,
  };
}

export function resolveTTSConfig(input?: Partial<TTSConfig>): TTSConfig {
  const server = getServerTTSConfig();
  return {
    provider: input?.provider || server.provider,
    baseUrl: input?.baseUrl || server.baseUrl,
    apiKey:
      input?.apiKey && !isServerConfigRef(input.apiKey)
        ? input.apiKey
        : server.apiKey,
    model: input?.model || server.model,
    voice: input?.voice || server.voice,
    speed: input?.speed ?? server.speed,
    groupId: input?.groupId || server.groupId,
  };
}

export function getPublicRuntimeConfig(): PublicRuntimeConfig {
  const llm = getServerLLMConfig();
  const tts = getServerTTSConfig();
  const articleImage = getArticleImageRuntimeConfig();
  const providers = Object.fromEntries(
    Object.keys(PROVIDER_ENV_KEYS).map((name) => [
      name,
      {
        configured: Boolean(getProviderServerKey(name)),
        baseUrl: getProviderServerBaseUrl(name),
      },
    ])
  );

  return {
    llm: {
      configured: Boolean(llm.apiKey),
      provider: "Qwen",
      baseUrl: llm.baseUrl,
      model: llm.model,
      visionModel: llm.visionModel || llm.model,
    },
    providers,
    tts: {
      configured: Boolean(tts.apiKey),
      enabled: Boolean(tts.apiKey),
      provider: "minimax",
      baseUrl: tts.baseUrl,
      model: tts.model,
      voice: tts.voice,
      speed: tts.speed ?? 1,
      groupId: tts.groupId,
    },
    defaults: {
      imageModel:
        firstEnv(["CLIPFORGE_DEFAULT_IMAGE_MODEL"]) ||
        "doubao-seedream-5-0-260128",
      videoModel:
        firstEnv(["CLIPFORGE_DEFAULT_VIDEO_MODEL"]) ||
        "doubao-seedance-2-0-260128",
    },
    articleImage,
  };
}

export { SERVER_CONFIG_REF };
