import { NextRequest, NextResponse } from "next/server";
import { createProvider } from "@/lib/providers";
import { toRemoteUsableImage } from "@/lib/remote-image";
import { apiError, errText } from "@/lib/api-error";
import { resolveProviderApiKey, resolveProviderBaseUrl } from "@/lib/server-runtime-config";

// AI video generation
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { provider: providerName, model, prompt, imageUrl, mode, apiKey, baseUrl, options } = body;
  const resolvedApiKey = resolveProviderApiKey(providerName, apiKey);
  const resolvedBaseUrl = resolveProviderBaseUrl(providerName, baseUrl);

  if (!providerName || !model) {
    return apiError(req, "缺少必要参数", "Missing required parameters");
  }

  if (!resolvedApiKey) {
    return apiError(req, "缺少 API Key，请先在设置中配置对应平台", "Missing API Key, please configure the corresponding platform in settings first");
  }

  try {
    const provider = createProvider({ name: providerName, apiKey: resolvedApiKey, baseUrl: resolvedBaseUrl });

    const firstFrameUrl = await toRemoteUsableImage(imageUrl);

    const result = await provider.generateVideo({
      modelId: model,
      mode: mode || (imageUrl ? "image-to-video" : "text-to-video"),
      prompt: prompt || "",
      firstFrameUrl,
      ...options,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("生视频失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "生视频失败", "Video generation failed") },
      { status: 500 }
    );
  }
}
