function announceReady() {
  window.postMessage({
    source: "clipforge-extension",
    type: "CLIPFORGE_EXTENSION_READY",
    version: chrome.runtime.getManifest().version,
  }, location.origin);
}

announceReady();

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const message = event.data;
  if (message?.source !== "clipforge-page") return;
  if (message.type === "CLIPFORGE_EXTENSION_PING") {
    announceReady();
    return;
  }
  if (message.type !== "CLIPFORGE_READ_PRODUCT") return;

  chrome.runtime.sendMessage(
    { type: "CLIPFORGE_READ_PRODUCT", url: message.url },
    (response) => {
      const error = chrome.runtime.lastError?.message;
      window.postMessage({
        source: "clipforge-extension",
        type: "CLIPFORGE_PRODUCT_RESULT",
        requestId: message.requestId,
        ok: Boolean(response?.ok) && !error,
        product: response?.product,
        error: error || response?.error || "浏览器助手没有返回商品数据",
      }, location.origin);
    }
  );
});
