function extractProductFromPage() {
  const absoluteUrl = (value) => {
    if (!value) return "";
    try {
      return new URL(value, location.href).href;
    } catch {
      return "";
    }
  };
  const visible = (element) => {
    if (!element) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  };
  const clean = (value, max = 5000) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  const meta = (...selectors) => {
    for (const selector of selectors) {
      const value = document.querySelector(selector)?.getAttribute("content");
      if (value?.trim()) return clean(value);
    }
    return "";
  };
  const firstVisibleText = (selectors, min = 2, max = 300) => {
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        const value = clean(element.textContent, max);
        if (visible(element) && value.length >= min && value.length <= max) return value;
      }
    }
    return "";
  };

  let jsonProduct = null;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const raw = JSON.parse(script.textContent || "{}");
      const candidates = Array.isArray(raw) ? raw : raw["@graph"] || [raw];
      const found = candidates.find((item) => item && (item["@type"] === "Product" || item["@type"]?.includes?.("Product")));
      if (found) {
        jsonProduct = found;
        break;
      }
    } catch {}
  }

  const title =
    clean(jsonProduct?.name, 200) ||
    meta('meta[property="og:title"]', 'meta[name="twitter:title"]') ||
    firstVisibleText([
      '[class*="ItemHeader--mainTitle"]',
      '[class*="mainTitle"]',
      '[class*="titleText"]',
      '[class*="Title"] h1',
      "h1",
    ], 3, 200) ||
    clean(document.title.replace(/[-_｜|]\s*(淘宝网|天猫|1688).*$/i, ""), 200);

  const offer = Array.isArray(jsonProduct?.offers) ? jsonProduct.offers[0] : jsonProduct?.offers;
  const priceCandidate =
    clean(offer?.price, 100) ||
    meta('meta[property="product:price:amount"]', 'meta[itemprop="price"]') ||
    firstVisibleText([
      '[class*="Price--priceText"]',
      '[class*="priceText"]',
      '[class*="Price"]',
      '[class*="price"]',
    ], 1, 100);
  const priceMatch = priceCandidate.match(/[¥￥$]?\s*\d[\d,.]*(?:\s*[-~]\s*[¥￥$]?\s*\d[\d,.]*)?/);
  const price = clean(priceMatch?.[0] || priceCandidate, 100);

  const description =
    clean(jsonProduct?.description, 5000) ||
    meta('meta[property="og:description"]', 'meta[name="description"]') ||
    firstVisibleText([
      '[class*="ItemDesc"]',
      '[class*="description"]',
      '[class*="Description"]',
      '[class*="detail-content"]',
    ], 10, 5000);

  const imageCandidates = [];
  const jsonImages = jsonProduct?.image ? (Array.isArray(jsonProduct.image) ? jsonProduct.image : [jsonProduct.image]) : [];
  imageCandidates.push(...jsonImages.map((item) => typeof item === "string" ? item : item?.url));
  imageCandidates.push(meta('meta[property="og:image"]', 'meta[name="twitter:image"]'));
  const preferredSelectors = [
    '[class*="PicGallery"] img',
    '[class*="gallery"] img',
    '[class*="Gallery"] img',
    '[class*="thumbnail"] img',
    'img[src*="alicdn.com"]',
    'img[src*="tbcdn.cn"]',
  ];
  for (const selector of preferredSelectors) {
    for (const image of document.querySelectorAll(selector)) {
      if (!visible(image)) continue;
      if (image.naturalWidth && image.naturalWidth < 180) continue;
      const label = `${image.alt || ""} ${image.className || ""}`.toLowerCase();
      if (/avatar|logo|icon|qrcode|二维码/.test(label)) continue;
      imageCandidates.push(image.currentSrc || image.src || image.getAttribute("data-src"));
    }
  }
  const images = [];
  const seen = new Set();
  for (const candidate of imageCandidates) {
    const url = absoluteUrl(candidate);
    if (!/^https:\/\//i.test(url)) continue;
    const key = url.replace(/[?#].*$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    images.push(url);
    if (images.length >= 12) break;
  }

  const pageUrl = new URL(location.href);
  const itemId = pageUrl.searchParams.get("id");
  const sourceUrl = itemId && pageUrl.hostname === "item.taobao.com"
    ? `https://item.taobao.com/item.htm?id=${encodeURIComponent(itemId)}`
    : pageUrl.href;

  return { sourceUrl, title, price, description, images };
}
