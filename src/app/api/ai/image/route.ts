import { NextRequest, NextResponse } from "next/server";
import { createProvider } from "@/lib/providers";
import { toRemoteUsableImage } from "@/lib/remote-image";
import { apiError, errText } from "@/lib/api-error";
import { resolveProviderApiKey, resolveProviderBaseUrl } from "@/lib/server-runtime-config";

// AI image generation
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { provider: providerName, model, prompt, imageUrl, mode, apiKey, baseUrl, options } = body;
  const resolvedApiKey = resolveProviderApiKey(providerName, apiKey);
  const resolvedBaseUrl = resolveProviderBaseUrl(providerName, baseUrl);

  if (!providerName || !model || !prompt) {
    return apiError(req, "缺少必要参数", "Missing required parameters");
  }

  if (!resolvedApiKey) {
    return apiError(req, "缺少 API Key，请先在设置中配置对应平台", "Missing API Key, please configure the corresponding platform in settings first");
  }

  try {
    const provider = createProvider({ name: providerName, apiKey: resolvedApiKey, baseUrl: resolvedBaseUrl });

    // For image-to-image mode, convert the local reference image to a data URI
    const referenceImageUrl = await toRemoteUsableImage(imageUrl);

    const result = await provider.generateImage({
      modelId: model,
      mode: mode || "text-to-image",
      prompt,
      referenceImageUrl,
      ...options,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("生图失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : errText(req, "生图失败", "Image generation failed") },
      { status: 500 }
    );
  }
}
