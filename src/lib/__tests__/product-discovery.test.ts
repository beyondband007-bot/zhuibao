import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/server-runtime-config", () => ({
  getServerLLMConfig: () => ({
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: "test-key",
    model: "qwen-plus",
  }),
}));

import {
  extractBingImageResult,
  extractPageImageUrl,
  normalizeCandidateTitle,
  normalizeDiscoveryQuery,
  parseQwenDiscoveryResponse,
  qwenFreshnessFor,
} from "@/lib/product-discovery";

describe("product discovery normalization", () => {
  it("normalizes user queries and candidate marketing words", () => {
    expect(normalizeDiscoveryQuery("  便携  榨汁杯 100-200元 ")).toBe("便携 榨汁杯 100 200元");
    expect(normalizeCandidateTitle("官方旗舰店 爆款 便携榨汁杯 X2")).toBe("便携榨汁杯x2");
    expect(qwenFreshnessFor("30d")).toBe(30);
    expect(qwenFreshnessFor("90d")).toBe(180);
    expect(qwenFreshnessFor("1y")).toBe(365);
    expect(qwenFreshnessFor("all")).toBeUndefined();
    expect(extractPageImageUrl(
      '<meta property="og:image" content="/images/product.jpg">',
      "https://shop.example.com/item/1"
    )).toBe("https://shop.example.com/images/product.jpg");
    expect(extractBingImageResult(
      '<a class="iusc" m="{&quot;turl&quot;:&quot;https://img.example.com/thumb.jpg&quot;,&quot;purl&quot;:&quot;https://shop.example.com/item&quot;}"></a>'
    )).toEqual({
      imageUrl: "https://img.example.com/thumb.jpg",
      sourceUrl: "https://shop.example.com/item",
    });
  });

  it("parses Qwen candidates, attaches evidence and produces bounded scores", () => {
    const result = parseQwenDiscoveryResponse({
      request_id: "req-test",
      output: {
        search_info: {
          search_results: [
            {
              index: 1,
              title: "随行榨汁杯 X2 热销推荐",
              url: "https://example.com/x2",
              snippet: "价格¥99，近期热门便携榨汁杯。",
              publish_time: "2026-07-20",
              image_url: "https://example.com/x2.jpg",
            },
            {
              index: 2,
              title: "便携榨汁杯对比测评",
              url: "https://review.example.com/x2",
              snippet: "X2适合通勤使用。",
            },
          ],
        },
        choices: [{
          message: {
            content: JSON.stringify({
              candidates: [{
                title: "随行榨汁杯 X2",
                brand: "随行",
                category: "便携榨汁杯",
                priceText: "¥99",
                description: "适合通勤使用",
                sellingPoints: ["便携", "易清洗", "已获500000人评论"],
                popularityReason: "已有500000人评论，榜单TOP3",
                sourceIndexes: [1, 2],
                imageUrls: [],
              }],
            }),
          },
        }],
      },
    }, "便携榨汁杯");

    expect(result.requestId).toBe("req-test");
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].sources).toHaveLength(2);
    expect(result.candidates[0].imageUrls).toEqual(["https://example.com/x2.jpg"]);
    expect(result.candidates[0].popularityScore).toBeGreaterThanOrEqual(0);
    expect(result.candidates[0].popularityScore).toBeLessThanOrEqual(100);
    expect(result.candidates[0].confidenceScore).toBeGreaterThan(50);
    expect(result.candidates[0].sellingPoints).toEqual(["便携", "易清洗"]);
    expect(result.candidates[0].popularityReason).toContain("公开商品页或榜单来源");
    expect(result.candidates[0].popularityReason).not.toMatch(/500000|TOP3/i);
  });

  it("falls back to traceable source candidates when model JSON is invalid", () => {
    const result = parseQwenDiscoveryResponse({
      output: {
        search_info: {
          search_results: [{
            index: 1,
            title: "桌面制冰机推荐",
            url: "https://example.com/ice",
            description: "公开测评来源",
          }],
        },
        choices: [{ message: { content: "not-json" } }],
      },
    }, "桌面制冰机");

    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].title).toBe("桌面制冰机推荐");
    expect(result.candidates[0].sources[0].url).toBe("https://example.com/ice");
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});
