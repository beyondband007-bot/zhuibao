"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Download,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";

type Platform = "xiaohongshu" | "douyin" | "wechat_official";
type PackageStatus = "queued" | "generating" | "partial" | "completed" | "failed";

interface ArticlePackage {
  id: string;
  status: PackageStatus;
  platforms: Platform[];
  productSnapshot: {
    name: string;
    price: string;
    description: string;
    sourceUrl: string;
    images: string[];
    primaryImage: string;
  };
  style: string;
  error: string | null;
}

interface ArticleVariant {
  id: string;
  platform: Platform;
  title: string;
  summary: string | null;
  body: string;
  tags: string[];
}

interface ArticleImage {
  id: string;
  platform: Platform;
  role: "cover" | "selling_point" | "detail_scene" | "summary";
  position: number;
  ratio: string;
  filePath: string | null;
  status: "pending" | "generating" | "done" | "failed";
  error: string | null;
}

interface PackageResponse {
  package: ArticlePackage;
  variants: ArticleVariant[];
  images: ArticleImage[];
}

const PLATFORM_LABEL: Record<Platform, string> = {
  xiaohongshu: "小红书",
  douyin: "抖音",
  wechat_official: "公众号",
};

const ROLE_LABEL: Record<ArticleImage["role"], string> = {
  cover: "封面",
  selling_point: "核心卖点",
  detail_scene: "细节场景",
  summary: "总结引导",
};

function statusText(status: PackageStatus): string {
  if (status === "queued") return "任务排队中";
  if (status === "generating") return "AI 正在生成";
  if (status === "completed") return "全部生成完成";
  if (status === "partial") return "部分图片生成失败";
  return "生成失败";
}

export default function ArticleResultPage() {
  const { id, packageId } = useParams<{ id: string; packageId: string }>();
  const router = useRouter();
  const [data, setData] = useState<PackageResponse | null>(null);
  const [activePlatform, setActivePlatform] = useState<Platform>("xiaohongshu");
  const [imageIndex, setImageIndex] = useState(0);
  const [viewMode, setViewMode] = useState<"preview" | "full">("preview");
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/api/project/${id}/article-packages/${packageId}`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "图文结果加载失败");
    setData(payload);
    if (payload.package?.platforms?.length && !payload.package.platforms.includes(activePlatform)) {
      setActivePlatform(payload.package.platforms[0]);
    }
    setLoading(false);
  }, [activePlatform, id, packageId]);

  useEffect(() => {
    let cancelled = false;
    load().catch((reason) => {
      if (!cancelled) {
        setError(reason instanceof Error ? reason.message : "图文结果加载失败");
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [load]);

  useEffect(() => {
    if (!data || !["queued", "generating"].includes(data.package.status)) return;
    const timer = window.setInterval(() => load().catch(() => {}), 2500);
    return () => window.clearInterval(timer);
  }, [data, load]);

  const variant = data?.variants.find((item) => item.platform === activePlatform) ?? null;
  const platformImages = useMemo(
    () => (data?.images || []).filter((item) => item.platform === activePlatform).sort((a, b) => a.position - b.position),
    [activePlatform, data?.images]
  );
  const completedImages = platformImages.filter((item) => item.status === "done" && item.filePath);
  const activeImage = completedImages[Math.min(imageIndex, Math.max(0, completedImages.length - 1))] ?? platformImages[0] ?? null;
  const allDone = data?.images.filter((item) => item.status === "done").length ?? 0;
  const allImages = data?.images.length ?? 0;
  const failed = data?.images.filter((item) => item.status === "failed").length ?? 0;

  useEffect(() => { setImageIndex(0); }, [activePlatform]);

  const copy = async (kind: "title" | "body" | "all") => {
    if (!variant) return;
    const tags = variant.tags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ");
    const value = kind === "title"
      ? variant.title
      : kind === "body"
        ? `${variant.body}\n\n${tags}`
        : `${variant.title}\n\n${variant.summary ? `${variant.summary}\n\n` : ""}${variant.body}\n\n${tags}`;
    await navigator.clipboard.writeText(value);
    setCopied(kind);
    window.setTimeout(() => setCopied(""), 1400);
  };

  const retry = async (options: { imageId?: string; failedOnly?: boolean }) => {
    setActionBusy(options.imageId || "failed");
    setError("");
    try {
      const response = await fetch(`/api/project/${id}/article-packages/${packageId}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "重新生成失败");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "重新生成失败");
    } finally {
      setActionBusy("");
    }
  };

  const regenerateAll = async () => {
    if (!data) return;
    setActionBusy("all");
    setError("");
    try {
      const response = await fetch(`/api/project/${id}/article-packages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platforms: data.package.platforms,
          style: data.package.style,
          primaryImage: data.package.productSnapshot.primaryImage,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.packageId) throw new Error(payload.error || "整组重新生成失败");
      router.push(`/project/${id}/article/${payload.packageId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "整组重新生成失败");
      setActionBusy("");
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-[#07110f] text-emerald-100 grid place-items-center"><LoaderCircle className="animate-spin" /></div>;
  }

  return (
    <main className="res-root">
      <style>{`
        .res-root{--mint:#5eead4;--text:#ecfdf9;--muted:#8ba09a;--line:rgba(148,163,184,.16);min-height:100vh;background:#07110f;color:var(--text);font-family:ui-sans-serif,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
        .res-shell{max-width:1320px;margin:0 auto;padding:26px 26px 60px}.res-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}.res-back{color:#9fb0ad;text-decoration:none;display:inline-flex;align-items:center;gap:7px;font-size:13px}.res-back:hover{color:#fff}
        .res-status{display:flex;align-items:center;gap:9px;color:#a5b7b2;font-size:12px}.res-dot{width:8px;height:8px;border-radius:50%;background:var(--mint);box-shadow:0 0 12px var(--mint)}.res-dot.busy{animation:pulse 1.2s infinite}@keyframes pulse{50%{opacity:.3}}
        .res-head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:18px}.res-head h1{font-size:27px;margin:0 0 7px;letter-spacing:-.03em}.res-head p{margin:0;color:var(--muted);font-size:13px}
        .res-actions{display:flex;gap:8px;flex-wrap:wrap}.res-btn{height:38px;padding:0 13px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.035);color:#d6e4e0;font:inherit;font-size:12px;display:inline-flex;align-items:center;gap:7px;text-decoration:none;cursor:pointer}.res-btn:hover{border-color:rgba(94,234,212,.35)}.res-btn.primary{border:0;background:var(--mint);color:#05231d;font-weight:750}.res-btn:disabled{opacity:.45;cursor:not-allowed}
        .res-tabs{display:flex;gap:7px;margin-bottom:14px;overflow-x:auto}.res-tab{height:40px;padding:0 17px;border-radius:11px;border:1px solid var(--line);background:rgba(255,255,255,.025);color:#8fa39e;font:inherit;font-size:13px;cursor:pointer}.res-tab.on{background:rgba(94,234,212,.09);border-color:rgba(94,234,212,.38);color:#dffcf5}
        .res-layout{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(360px,.75fr);gap:15px}.res-panel{border:1px solid var(--line);border-radius:20px;background:rgba(255,255,255,.025);min-width:0}.res-preview-panel{padding:15px}.res-panel-head{display:flex;align-items:center;justify-content:space-between;padding:2px 2px 14px}.res-panel-head h2{font-size:13px;margin:0}.res-mode{display:flex;padding:3px;border-radius:9px;background:rgba(0,0,0,.25)}.res-mode button{height:30px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:#71827e;font:inherit;font-size:11px;cursor:pointer}.res-mode button.on{background:rgba(255,255,255,.08);color:#e8f5f1}
        .res-stage{min-height:660px;border-radius:15px;background:#0a1513;display:grid;place-items:center;padding:28px;position:relative}.res-empty{text-align:center;color:#71827e}.res-empty svg{margin:0 auto 10px}.res-empty b{display:block;color:#a8bbb5;font-size:14px;margin-bottom:5px}.res-progress{width:220px;height:5px;border-radius:10px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:16px}.res-progress span{display:block;height:100%;background:var(--mint);transition:.3s}
        .note-phone{width:min(390px,100%);border-radius:28px;background:#fff;color:#1f2937;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,.35)}.note-bar{height:54px;display:flex;align-items:center;gap:9px;padding:0 15px;font-size:12px;border-bottom:1px solid #f1f5f9}.note-avatar{width:29px;height:29px;border-radius:50%;background:linear-gradient(135deg,#fecdd3,#fda4af)}.note-media{position:relative;aspect-ratio:3/4;background:#e5e7eb}.note-media img{width:100%;height:100%;object-fit:cover}.note-count{position:absolute;right:11px;top:11px;background:rgba(0,0,0,.52);color:#fff;border-radius:20px;padding:4px 8px;font-size:10px}.note-arrow{position:absolute;top:50%;transform:translateY(-50%);width:31px;height:31px;border:0;border-radius:50%;background:rgba(0,0,0,.36);color:#fff;display:grid;place-items:center;cursor:pointer}.note-arrow.prev{left:8px}.note-arrow.next{right:8px}.note-dots{position:absolute;bottom:9px;left:50%;transform:translateX(-50%);display:flex;gap:4px}.note-dots i{width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.55)}.note-dots i.on{background:#fff;width:12px;border-radius:5px}.note-copy{padding:16px 16px 20px}.note-copy h3{margin:0 0 9px;font-size:16px;line-height:1.4}.note-copy p{margin:0;color:#4b5563;font-size:12px;line-height:1.75;white-space:pre-wrap;max-height:125px;overflow:hidden}.note-tags{margin-top:10px;color:#315d95;font-size:11px;line-height:1.7}
        .dy-preview{width:min(390px,100%);aspect-ratio:3/4;border-radius:20px;overflow:hidden;position:relative;background:#111}.dy-preview img{width:100%;height:100%;object-fit:cover}.dy-overlay{position:absolute;inset:auto 0 0;padding:70px 20px 22px;background:linear-gradient(transparent,rgba(0,0,0,.88));color:#fff}.dy-overlay h3{font-size:20px;line-height:1.35;margin:0 0 9px}.dy-overlay p{font-size:12px;line-height:1.6;margin:0;color:#e5e7eb}
        .wx-preview{width:min(720px,100%);background:#fff;color:#1f2937;border-radius:13px;overflow:hidden;box-shadow:0 25px 60px rgba(0,0,0,.3)}.wx-hero{aspect-ratio:2.35/1;background:#e5e7eb}.wx-hero img{width:100%;height:100%;object-fit:cover}.wx-copy{padding:28px 32px 35px}.wx-copy h3{font-size:24px;line-height:1.35;margin:0 0 11px}.wx-meta{font-size:12px;color:#9ca3af;margin-bottom:20px}.wx-summary{padding:13px 15px;border-left:3px solid #10b981;background:#f0fdf4;font-size:13px;line-height:1.7;margin-bottom:20px}.wx-copy p{font-size:14px;line-height:1.95;white-space:pre-wrap;color:#374151}
        .full-stack{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}.full-card{border-radius:13px;overflow:hidden;background:#111;position:relative}.full-card img{display:block;width:100%;height:auto}.full-card.failed{min-height:260px;border:1px dashed rgba(248,113,113,.35);display:grid;place-items:center;color:#fca5a5;font-size:12px}.full-label{position:absolute;left:8px;top:8px;background:rgba(0,0,0,.6);color:#fff;border-radius:7px;padding:4px 7px;font-size:10px}
        .copy-panel{padding:21px;display:flex;flex-direction:column}.copy-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:17px}.copy-head h2{font-size:14px;margin:0}.copy-section{border-top:1px solid var(--line);padding:16px 0}.copy-section:first-of-type{border-top:0;padding-top:0}.copy-label{display:flex;align-items:center;justify-content:space-between;color:#71827e;font-size:11px;margin-bottom:8px}.copy-mini{border:0;background:transparent;color:#7dd3c6;cursor:pointer;font:inherit;font-size:11px}.copy-title{font-size:18px;line-height:1.55;font-weight:700}.copy-summary{font-size:13px;line-height:1.75;color:#a8bbb5}.copy-body{font-size:13px;line-height:1.9;color:#c4d2ce;white-space:pre-wrap;max-height:340px;overflow:auto;padding-right:5px}.copy-tags{display:flex;flex-wrap:wrap;gap:6px}.copy-tag{padding:5px 8px;border-radius:8px;background:rgba(94,234,212,.07);color:#8ee8d9;font-size:11px}
        .image-list{border-top:1px solid var(--line);padding-top:15px;margin-top:auto}.image-row{display:flex;align-items:center;gap:9px;padding:8px 0}.image-thumb{width:47px;height:47px;border-radius:8px;background:#0b1715;overflow:hidden;display:grid;place-items:center;color:#64748b;flex:none}.image-thumb img{width:100%;height:100%;object-fit:cover}.image-info{min-width:0;flex:1}.image-info b{font-size:11px;display:block}.image-info span{font-size:10px;color:#71827e}.image-retry{width:31px;height:31px;border-radius:9px;border:1px solid var(--line);background:transparent;color:#9fb0ad;display:grid;place-items:center;cursor:pointer}
        .res-error{margin:13px 0;padding:11px 13px;border-radius:11px;background:rgba(248,113,113,.09);border:1px solid rgba(248,113,113,.22);color:#fecaca;font-size:12px}.res-error a{color:#fff}
        @media(max-width:980px){.res-layout{grid-template-columns:1fr}.res-stage{min-height:540px}}@media(max-width:600px){.res-shell{padding:18px 13px 40px}.res-head{align-items:flex-start;flex-direction:column}.res-actions{width:100%}.res-stage{padding:12px;min-height:500px}.full-stack{grid-template-columns:1fr}.wx-copy{padding:20px}.res-layout{grid-template-columns:minmax(0,1fr)}}
      `}</style>
      <div className="res-shell">
        <div className="res-top">
          <Link className="res-back" href={`/project/${id}/article`}><ArrowLeft size={15} />返回商品校对</Link>
          {data && (
            <div className="res-status">
              <span className={`res-dot${["queued", "generating"].includes(data.package.status) ? " busy" : ""}`} />
              {statusText(data.package.status)} · {allDone}/{allImages} 张
            </div>
          )}
        </div>

        <div className="res-head">
          <div><h1>{data?.package.productSnapshot.name || "多平台图文"}</h1><p>切换平台检查最终发布效果，文案和图片都可以单独取用。</p></div>
          <div className="res-actions">
            {failed > 0 && <button className="res-btn" disabled={Boolean(actionBusy)} onClick={() => retry({ failedOnly: true })}><RefreshCw size={14} />仅重试失败项</button>}
            <button className="res-btn" disabled={Boolean(actionBusy)} onClick={regenerateAll}>{actionBusy === "all" ? <LoaderCircle className="animate-spin" size={14} /> : <RotateCcw size={14} />}重新生成整组</button>
            <a className="res-btn primary" href={`/api/project/${id}/article-packages/${packageId}/download`}><Download size={14} />打包下载</a>
          </div>
        </div>

        {error && <div className="res-error">{error}</div>}
        {data?.package.error && <div className="res-error">{data.package.error}。如提示配置缺失，请前往 <Link href="/settings">设置</Link> 检查。</div>}

        <div className="res-tabs">
          {data?.package.platforms.map((platform) => (
            <button key={platform} className={`res-tab${activePlatform === platform ? " on" : ""}`} onClick={() => setActivePlatform(platform)}>{PLATFORM_LABEL[platform]}</button>
          ))}
        </div>

        <div className="res-layout">
          <section className="res-panel res-preview-panel">
            <div className="res-panel-head">
              <h2>{PLATFORM_LABEL[activePlatform]}效果预览</h2>
              <div className="res-mode">
                <button className={viewMode === "preview" ? "on" : ""} onClick={() => setViewMode("preview")}>平台预览</button>
                <button className={viewMode === "full" ? "on" : ""} onClick={() => setViewMode("full")}>全文模式</button>
              </div>
            </div>
            <div className="res-stage">
              {!variant || platformImages.length === 0 ? (
                <div className="res-empty">
                  <LoaderCircle className={data && ["queued", "generating"].includes(data.package.status) ? "animate-spin" : ""} size={28} />
                  <b>{data && ["queued", "generating"].includes(data.package.status) ? "正在生成平台文案与图片" : "当前平台暂无结果"}</b>
                  <span>生成过程会自动刷新，请保持页面打开。</span>
                  <div className="res-progress"><span style={{ width: `${allImages ? allDone / allImages * 100 : 8}%` }} /></div>
                </div>
              ) : viewMode === "full" ? (
                <div className="full-stack">
                  {platformImages.map((image) => image.filePath ? (
                    <div className="full-card" key={image.id}>
                      <img src={image.filePath} alt={ROLE_LABEL[image.role]} />
                      <span className="full-label">{ROLE_LABEL[image.role]}</span>
                    </div>
                  ) : (
                    <div className="full-card failed" key={image.id}>{image.status === "failed" ? image.error || "生成失败" : "生成中…"}</div>
                  ))}
                </div>
              ) : activePlatform === "xiaohongshu" ? (
                <div className="note-phone">
                  <div className="note-bar"><span className="note-avatar" /><b>品牌好物分享</b></div>
                  <div className="note-media">
                    {activeImage?.filePath && <>
                      <img src={activeImage.filePath} alt="小红书笔记图" />
                      <span className="note-count">{Math.min(imageIndex + 1, completedImages.length)}/{completedImages.length}</span>
                      {completedImages.length > 1 && <>
                        <button className="note-arrow prev" onClick={() => setImageIndex((value) => (value - 1 + completedImages.length) % completedImages.length)}><ChevronLeft size={17} /></button>
                        <button className="note-arrow next" onClick={() => setImageIndex((value) => (value + 1) % completedImages.length)}><ChevronRight size={17} /></button>
                        <span className="note-dots">{completedImages.map((item, index) => <i className={index === imageIndex ? "on" : ""} key={item.id} />)}</span>
                      </>}
                    </>}
                  </div>
                  <div className="note-copy"><h3>{variant.title}</h3><p>{variant.body}</p><div className="note-tags">{variant.tags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ")}</div></div>
                </div>
              ) : activePlatform === "douyin" ? (
                <div className="dy-preview">
                  {activeImage?.filePath && <img src={activeImage.filePath} alt="抖音封面" />}
                  <div className="dy-overlay"><h3>{variant.title}</h3><p>{variant.body}</p></div>
                </div>
              ) : (
                <div className="wx-preview">
                  <div className="wx-hero">{activeImage?.filePath && <img src={activeImage.filePath} alt="公众号头图" />}</div>
                  <div className="wx-copy"><h3>{variant.title}</h3><div className="wx-meta">品牌内容 · 图文预览</div>{variant.summary && <div className="wx-summary">{variant.summary}</div>}<p>{variant.body}</p></div>
                </div>
              )}
            </div>
          </section>

          <aside className="res-panel copy-panel">
            <div className="copy-head"><h2>平台文案</h2><button className="res-btn" onClick={() => copy("all")} disabled={!variant}>{copied === "all" ? <Check size={13} /> : <Clipboard size={13} />}复制全部</button></div>
            {variant ? <>
              <div className="copy-section"><div className="copy-label"><span>标题</span><button className="copy-mini" onClick={() => copy("title")}>{copied === "title" ? "已复制" : "复制"}</button></div><div className="copy-title">{variant.title}</div></div>
              {variant.summary && <div className="copy-section"><div className="copy-label">摘要</div><div className="copy-summary">{variant.summary}</div></div>}
              <div className="copy-section"><div className="copy-label"><span>正文</span><button className="copy-mini" onClick={() => copy("body")}>{copied === "body" ? "已复制" : "复制正文"}</button></div><div className="copy-body">{variant.body}</div></div>
              <div className="copy-section"><div className="copy-label">标签</div><div className="copy-tags">{variant.tags.map((tag) => <span className="copy-tag" key={tag}>#{tag.replace(/^#/, "")}</span>)}</div></div>
            </> : <div className="res-empty" style={{ padding: "50px 0" }}><Sparkles size={24} /><b>平台文案生成中</b></div>}

            {platformImages.length > 0 && <div className="image-list">
              <div className="copy-label">平台图片</div>
              {platformImages.map((image) => (
                <div className="image-row" key={image.id}>
                  <span className="image-thumb">{image.filePath ? <img src={image.filePath} alt="" /> : image.status === "generating" ? <LoaderCircle className="animate-spin" size={15} /> : <ImageIcon size={15} />}</span>
                  <span className="image-info"><b>{ROLE_LABEL[image.role]}</b><span>{image.ratio} · {image.status === "done" ? "已完成" : image.status === "failed" ? "失败" : "生成中"}</span></span>
                  {image.filePath && <a className="image-retry" href={image.filePath} download aria-label="下载单图"><Download size={13} /></a>}
                  <button className="image-retry" disabled={Boolean(actionBusy) || image.status === "generating"} onClick={() => retry({ imageId: image.id })} aria-label="重新生成单图">{actionBusy === image.id ? <LoaderCircle className="animate-spin" size={13} /> : <RefreshCw size={13} />}</button>
                </div>
              ))}
            </div>}
          </aside>
        </div>
      </div>
    </main>
  );
}
