const importButton = document.getElementById("import");
const statusBox = document.getElementById("status");
const CLIPFORGE_URL = "http://127.0.0.1:3000";

function setStatus(message, error = false) {
  statusBox.textContent = message;
  statusBox.classList.toggle("error", error);
}

importButton.addEventListener("click", async () => {
  importButton.disabled = true;
  setStatus("正在读取当前商品页…");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https:\/\/(item\.taobao\.com|detail\.tmall\.com|detail\.1688\.com)\//i.test(tab.url || "")) {
      throw new Error("请先打开淘宝、天猫或1688商品详情页");
    }
    const [{ result: product }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractProductFromPage,
    });
    if (!product?.title) throw new Error("没有读取到商品标题，请确认页面已登录并加载完成");

    setStatus(`已读取“${product.title.slice(0, 24)}”，正在导入…`);
    const response = await fetch(`${CLIPFORGE_URL}/api/ingest/browser-product`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(product),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.projectId) throw new Error(data.error || "导入失败");

    setStatus(`导入成功：${data.imported.imageCount} 张图片，正在打开 ClipForge…`);
    await chrome.tabs.create({ url: `${CLIPFORGE_URL}/project/${data.projectId}/article` });
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
  } finally {
    importButton.disabled = false;
  }
});
