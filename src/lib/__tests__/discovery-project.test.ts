import { describe, expect, it } from "vitest";
import { buildDiscoveryProjectValues } from "@/lib/discovery-project";

describe("buildDiscoveryProjectValues", () => {
  it("builds a factual article project snapshot from a candidate", () => {
    const result = buildDiscoveryProjectValues({
      title: "便携榨汁杯 X2",
      category: "小家电",
      priceText: "¥99-129",
      description: "  适合通勤携带的无线榨汁杯。 ",
      sellingPoints: ["无线便携", "食品接触级杯体", "已获500000人评论"],
    }, [{ url: "https://example.com/product" }]);

    expect(result.workflow).toBe("article");
    expect(result.productName).toBe("便携榨汁杯 X2");
    expect(result.productDescription).toBe("适合通勤携带的无线榨汁杯。\n\n核心卖点：无线便携；食品接触级杯体");
    expect(result.shopUrl).toBe("https://example.com/product");
  });

  it("does not copy popularity language into the product description", () => {
    const result = buildDiscoveryProjectValues({
      title: "露营灯",
      description: null,
      sellingPoints: [],
    }, []);

    expect(result.productDescription).toBeNull();
    expect(result.shopUrl).toBeNull();
  });
});
