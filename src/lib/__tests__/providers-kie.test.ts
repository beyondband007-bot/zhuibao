import { afterEach, describe, expect, it, vi } from "vitest";
import {
  collectKieResultUrls,
  KieProvider,
  toKieAspectRatio,
} from "@/lib/providers/kie";

describe("KieProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uploads a local reference, creates GPT Image 2 i2i task and maps result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 200,
        data: { downloadUrl: "https://uploads.example.com/reference.png" },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 200,
        data: { taskId: "kie-task-123" },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 200,
        data: {
          state: "success",
          resultJson: JSON.stringify({
            resultUrls: ["https://results.example.com/generated.png"],
          }),
        },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new KieProvider({
      name: "kie",
      apiKey: "test-key",
      baseUrl: "https://api.kie.ai",
      extra: { uploadBaseUrl: "https://kieai.redpandaai.co" },
    });
    const result = await provider.generateImage({
      modelId: "gpt-image-2-image-to-image",
      mode: "image-to-image",
      prompt: "保持商品外观，生成简洁电商海报",
      referenceImageUrl: "data:image/png;base64,aGVsbG8=",
      width: 1728,
      height: 2304,
      extra: { resolution: "1K" },
    });

    expect(result).toEqual({
      taskId: "kie-task-123",
      imageUrls: ["https://results.example.com/generated.png"],
      modelId: "gpt-image-2-image-to-image",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/file-base64-upload");
    expect(String(fetchMock.mock.calls[1][0])).toContain("/api/v1/jobs/createTask");
    const createBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(createBody).toEqual({
      model: "gpt-image-2-image-to-image",
      input: {
        prompt: "保持商品外观，生成简洁电商海报",
        input_urls: ["https://uploads.example.com/reference.png"],
        aspect_ratio: "3:4",
        resolution: "1K",
      },
    });
  });

  it("maps ClipForge ratios and nested KIE result payloads", () => {
    expect(toKieAspectRatio(1728, 2304)).toBe("3:4");
    expect(toKieAspectRatio(3072, 1307)).toBe("16:9");
    expect(collectKieResultUrls(JSON.stringify({
      outputMediaUrls: [{ mediaUrl: "https://example.com/a.jpg" }],
    }))).toEqual(["https://example.com/a.jpg"]);
  });
});
