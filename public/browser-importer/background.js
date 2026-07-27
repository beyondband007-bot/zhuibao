importScripts("extractor.js");

const SUPPORTED_URL = /^https:\/\/(item\.taobao\.com|detail\.tmall\.com|detail\.1688\.com)\//i;

function productKey(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return `${url.hostname}:${url.searchParams.get("id") || url.pathname}`;
  } catch {
    return rawUrl;
  }
}

function waitForComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("商品页加载超时"));
    }, timeoutMs);
    const listener = (updatedId, changeInfo) => {
      if (updatedId !== tabId || changeInfo.status !== "complete") return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    });
  });
}

async function readProduct(url) {
  if (!SUPPORTED_URL.test(url)) throw new Error("当前自动登录态解析仅支持淘宝、天猫和1688商品详情页");

  const candidates = await chrome.tabs.query({
    url: [
      "https://item.taobao.com/*",
      "https://detail.tmall.com/*",
      "https://detail.1688.com/*",
    ],
  });
  let tab = candidates.find((candidate) => productKey(candidate.url || "") === productKey(url));
  let created = false;
  if (!tab?.id) {
    tab = await chrome.tabs.create({ url, active: false });
    created = true;
  }

  try {
    await waitForComplete(tab.id);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    let [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractProductFromPage,
    });
    if (!result?.title) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractProductFromPage,
      });
    }
    if (!result?.title) throw new Error("没有读取到商品标题，请确认淘宝已经登录且页面可正常显示");
    return result;
  } finally {
    if (created && tab?.id) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "CLIPFORGE_READ_PRODUCT") return false;
  readProduct(message.url)
    .then((product) => sendResponse({ ok: true, product }))
    .catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true;
});
