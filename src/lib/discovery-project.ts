export interface DiscoveryCandidateSnapshot {
  title: string;
  brand?: string | null;
  category?: string | null;
  priceText?: string | null;
  description?: string | null;
  sellingPoints?: string[];
}

export interface DiscoverySourceSnapshot {
  url: string;
}

const UNSUPPORTED_POPULARITY_CLAIM = /评论|评价|好评|销量|已售|回购|热销|畅销|榜单|排名|top\s*\d*/i;

export function buildDiscoveryProjectValues(
  candidate: DiscoveryCandidateSnapshot,
  sources: DiscoverySourceSnapshot[]
) {
  const sellingPoints = (candidate.sellingPoints ?? [])
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((item) => !UNSUPPORTED_POPULARITY_CLAIM.test(item))
    .slice(0, 8);
  const description = candidate.description?.replace(/\s+/g, " ").trim() || "";
  const sections = [
    description,
    sellingPoints.length ? `核心卖点：${sellingPoints.join("；")}` : "",
  ].filter(Boolean);
  return {
    name: candidate.title.slice(0, 60),
    workflow: "article" as const,
    contentType: "product" as const,
    productName: candidate.title,
    productCategory: candidate.category || null,
    productPrice: candidate.priceText || null,
    productDescription: sections.join("\n\n") || null,
    productImages: [] as string[],
    shopUrl: sources[0]?.url || null,
  };
}
