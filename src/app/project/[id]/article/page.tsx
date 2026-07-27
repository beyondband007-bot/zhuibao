"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  LoaderCircle,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";

type Platform = "xiaohongshu" | "douyin" | "wechat_official";

interface ProjectData {
  id: string;
  productName: string | null;
  productPrice: string | null;
  productDescription: string | null;
  productImages: string[];
  shopUrl: string | null;
}

interface PackageHistory {
  id: string;
  status: "queued" | "generating" | "partial" | "completed" | "failed";
  createdAt: string | null;
  platforms: Platform[];
}

const PLATFORM_OPTIONS: Array<{ id: Platform; name: string; detail: string }> = [
  { id: "xiaohongshu", name: "小红书", detail: "4张 3:4 笔记图" },
  { id: "douyin", name: "抖音", detail: "1张 3:4 封面" },
  { id: "wechat_official", name: "公众号", detail: "1张 2.35:1 头图" },
];

const STATUS_LABEL: Record<PackageHistory["status"], string> = {
  queued: "等待生成",
  generating: "生成中",
  partial: "部分完成",
  completed: "已完成",
  failed: "生成失败",
};

export default function ArticleReviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const uploadRef = useRef<HTMLInputElement>(null);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [primaryImage, setPrimaryImage] = useState("");
  const [platforms, setPlatforms] = useState<Platform[]>(PLATFORM_OPTIONS.map((item) => item.id));
  const [style, setStyle] = useState("clean_commerce");
  const [history, setHistory] = useState<PackageHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/project/${id}`).then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "项目加载失败");
        return data as ProjectData;
      }),
      fetch(`/api/project/${id}/article-packages`).then((response) => response.ok ? response.json() : []),
    ]).then(([projectData, packages]) => {
      if (cancelled) return;
      const productImages = Array.isArray(projectData.productImages) ? projectData.productImages : [];
      setProject(projectData);
      setName(projectData.productName || "");
      setPrice(projectData.productPrice || "");
      setDescription(projectData.productDescription || "");
      setImages(productImages);
      setPrimaryImage(productImages[0] || "");
      setHistory(Array.isArray(packages) ? packages : []);
      setLoading(false);
    }).catch((reason) => {
      if (!cancelled) {
        setError(reason instanceof Error ? reason.message : "项目加载失败");
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [id]);

  const completeness = useMemo(() => {
    const checks = [name.trim(), description.trim(), images.length > 0, project?.shopUrl];
    return Math.round(checks.filter(Boolean).length / checks.length * 100);
  }, [name, description, images.length, project?.shopUrl]);

  const canGenerate = name.trim().length > 0 && images.length > 0 && primaryImage.length > 0 && platforms.length > 0;

  const togglePlatform = (platform: Platform) => {
    setPlatforms((current) =>
      current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]
    );
  };

  const removeImage = (image: string) => {
    const next = images.filter((item) => item !== image);
    setImages(next);
    if (primaryImage === image) setPrimaryImage(next[0] || "");
  };

  const uploadImages = async (files: FileList | null) => {
    if (!files?.length || uploading) return;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      Array.from(files).slice(0, Math.max(0, 8 - images.length)).forEach((file) => form.append("files", file));
      form.append("projectId", id);
      const response = await fetch("/api/upload", { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(data.paths)) throw new Error(data.error || "图片上传失败");
      const next = [...images, ...data.paths].slice(0, 8);
      setImages(next);
      if (!primaryImage && next[0]) setPrimaryImage(next[0]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "图片上传失败");
    } finally {
      setUploading(false);
      if (uploadRef.current) uploadRef.current.value = "";
    }
  };

  const generate = async () => {
    if (!canGenerate || generating) return;
    setGenerating(true);
    setError("");
    try {
      const orderedImages = [primaryImage, ...images.filter((image) => image !== primaryImage)];
      const saveResponse = await fetch(`/api/project/${id}/product`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: name,
          productPrice: price,
          productDescription: description,
          productImages: orderedImages,
        }),
      });
      const saved = await saveResponse.json().catch(() => ({}));
      if (!saveResponse.ok) throw new Error(saved.error || "商品信息保存失败");

      const response = await fetch(`/api/project/${id}/article-packages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platforms, style, primaryImage }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.packageId) throw new Error(data.error || "图文任务创建失败");
      router.push(`/project/${id}/article/${data.packageId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "图文任务创建失败");
      setGenerating(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-[#07110f] text-emerald-100 grid place-items-center"><LoaderCircle className="animate-spin" /></div>;
  }

  return (
    <main className="ar-root">
      <style>{`
        .ar-root{--mint:#5eead4;--text:#eaf7f4;--muted:#8ca09c;--line:rgba(148,163,184,.16);min-height:100vh;background:#07110f;color:var(--text);font-family:ui-sans-serif,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;overflow-x:hidden}.ar-root *{box-sizing:border-box}
        .ar-shell{max-width:1180px;margin:0 auto;padding:30px 28px 70px}
        .ar-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:34px}.ar-back{display:inline-flex;align-items:center;gap:7px;color:#9fb0ad;text-decoration:none;font-size:13px}.ar-back:hover{color:#fff}
        .ar-title-row{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:22px}.ar-title h1{font-size:30px;margin:0 0 8px;letter-spacing:-.03em}.ar-title p{margin:0;color:var(--muted);font-size:14px}
        .ar-score{font-size:12px;color:#9fb0ad}.ar-score b{color:var(--mint);font-size:18px}.ar-layout{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(300px,.8fr);gap:18px}
        .ar-panel{border:1px solid var(--line);border-radius:20px;background:rgba(255,255,255,.026);padding:22px;min-width:0}.ar-panel h2{font-size:16px;margin:0 0 5px}.ar-panel-sub{font-size:12px;color:var(--muted);margin-bottom:18px}
        .ar-source{display:flex;align-items:center;gap:8px;margin-bottom:18px;padding:10px 12px;border-radius:11px;background:rgba(94,234,212,.06);border:1px solid rgba(94,234,212,.15);font-size:12px;color:#9fb0ad;min-width:0}.ar-source a{color:var(--mint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-decoration:none;min-width:0;flex:1}
        .ar-grid{display:grid;grid-template-columns:1fr 180px;gap:14px}.ar-field{margin-bottom:14px}.ar-label{display:block;font-size:12px;color:#9fb0ad;margin:0 0 7px}.ar-input,.ar-textarea,.ar-select{width:100%;border:1px solid var(--line);border-radius:12px;background:rgba(0,0,0,.23);color:#f8fafc;font:inherit;font-size:14px;padding:11px 13px;outline:none;box-sizing:border-box}.ar-input:focus,.ar-textarea:focus,.ar-select:focus{border-color:rgba(94,234,212,.5)}.ar-textarea{min-height:150px;resize:vertical;line-height:1.7}
        .ar-images{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.ar-image{aspect-ratio:1;border-radius:13px;border:1px solid var(--line);overflow:hidden;position:relative;background:#0c1715;cursor:pointer}.ar-image img{width:100%;height:100%;object-fit:cover}.ar-image.primary{border-color:var(--mint);box-shadow:0 0 0 2px rgba(94,234,212,.12)}.ar-main-badge{position:absolute;left:6px;bottom:6px;border-radius:7px;background:#5eead4;color:#05231d;padding:4px 7px;font-size:10px;font-weight:750}.ar-delete{position:absolute;right:6px;top:6px;width:27px;height:27px;border:0;border-radius:8px;background:rgba(3,7,18,.72);color:#e2e8f0;display:grid;place-items:center;cursor:pointer}.ar-add{aspect-ratio:1;border:1px dashed rgba(94,234,212,.35);border-radius:13px;background:rgba(94,234,212,.035);color:#8edfd1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:11px;cursor:pointer}
        .ar-platforms{display:flex;flex-direction:column;gap:9px}.ar-platform{border:1px solid var(--line);background:rgba(0,0,0,.16);border-radius:13px;padding:13px;display:flex;align-items:center;justify-content:space-between;color:#dbe7e4;cursor:pointer;text-align:left}.ar-platform.on{border-color:rgba(94,234,212,.42);background:rgba(94,234,212,.07)}.ar-platform b{font-size:13px;display:block}.ar-platform span{font-size:11px;color:#72847f}.ar-check{width:20px;height:20px;border-radius:7px;border:1px solid var(--line);display:grid;place-items:center}.ar-platform.on .ar-check{background:var(--mint);color:#05231d;border-color:transparent}
        .ar-advanced{margin-top:15px;border-top:1px solid var(--line);padding-top:15px}.ar-advanced summary{list-style:none;cursor:pointer;color:#9fb0ad;font-size:12px;display:flex;align-items:center;gap:7px}.ar-advanced summary::-webkit-details-marker{display:none}.ar-advanced-body{margin-top:12px}
        .ar-generate{width:100%;height:52px;margin-top:18px;border:0;border-radius:13px;background:linear-gradient(135deg,#99f6e4,#2dd4bf);color:#05231d;font:inherit;font-size:14px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:9px;cursor:pointer}.ar-generate:disabled{opacity:.45;cursor:not-allowed}.ar-assure{text-align:center;color:#657872;font-size:11px;margin-top:9px}
        .ar-error{margin-top:12px;padding:11px 12px;border-radius:11px;background:rgba(248,113,113,.09);border:1px solid rgba(248,113,113,.23);color:#fecaca;font-size:12px}
        .ar-history{margin-top:18px;border-top:1px solid var(--line);padding-top:17px}.ar-history h3{font-size:12px;color:#a8b6b2;margin:0 0 10px}.ar-history-item{display:flex;align-items:center;justify-content:space-between;padding:10px 0;color:#dbe7e4;text-decoration:none;border-bottom:1px solid rgba(148,163,184,.09);font-size:12px}.ar-history-item small{display:block;color:#63756f;margin-top:3px}
        @media(max-width:850px){.ar-layout{grid-template-columns:1fr}.ar-grid{grid-template-columns:1fr}.ar-images{grid-template-columns:repeat(3,1fr)}}@media(max-width:520px){.ar-shell{padding:20px 16px 50px}.ar-title-row{align-items:flex-start;flex-direction:column}.ar-images{grid-template-columns:repeat(2,1fr)}}
      `}</style>
      <div className="ar-shell">
        <div className="ar-top">
          <Link href="/start" className="ar-back"><ArrowLeft size={15} />返回商品搜索</Link>
          <Link href="/video-start" className="ar-back">视频创作 <ChevronRight size={14} /></Link>
        </div>
        <div className="ar-title-row">
          <div className="ar-title"><h1>校对商品信息</h1><p>确认商品事实和主图后，再开始消耗模型额度。</p></div>
          <div className="ar-score">解析完整度 <b>{completeness}%</b></div>
        </div>

        <div className="ar-layout">
          <section className="ar-panel">
            <h2>解析结果</h2>
            <div className="ar-panel-sub">所有字段都可以修改，生成文案只会使用这里确认的信息。</div>
            {project?.shopUrl && (
              <div className="ar-source"><ExternalLink size={14} /><span>来源：</span><a href={project.shopUrl} target="_blank" rel="noreferrer">{project.shopUrl}</a></div>
            )}
            <div className="ar-grid">
              <label className="ar-field"><span className="ar-label">商品名称 *</span><input className="ar-input" value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label className="ar-field"><span className="ar-label">价格</span><input className="ar-input" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="未解析到可留空" /></label>
            </div>
            <label className="ar-field"><span className="ar-label">商品描述与核心卖点</span><textarea className="ar-textarea" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="补充真实卖点，避免模型自行猜测" /></label>
            <div className="ar-field">
              <span className="ar-label">商品图片 · 点击图片设为主图 *</span>
              <div className="ar-images">
                {images.map((image) => (
                  <div className={`ar-image${primaryImage === image ? " primary" : ""}`} key={image} onClick={() => setPrimaryImage(image)}>
                    <img src={image} alt="商品图片" />
                    {primaryImage === image && <span className="ar-main-badge">主图</span>}
                    <button className="ar-delete" onClick={(event) => { event.stopPropagation(); removeImage(image); }} aria-label="删除图片"><Trash2 size={13} /></button>
                  </div>
                ))}
                {images.length < 8 && (
                  <button className="ar-add" onClick={() => uploadRef.current?.click()} disabled={uploading}>
                    {uploading ? <LoaderCircle className="animate-spin" size={19} /> : <ImagePlus size={20} />}
                    {uploading ? "上传中" : "补充图片"}
                  </button>
                )}
              </div>
              <input ref={uploadRef} hidden type="file" accept="image/*" multiple onChange={(event) => uploadImages(event.target.files)} />
            </div>
          </section>

          <aside className="ar-panel">
            <h2>发布平台</h2>
            <div className="ar-panel-sub">默认一次生成三个平台，共6张图片。</div>
            <div className="ar-platforms">
              {PLATFORM_OPTIONS.map((platform) => {
                const selected = platforms.includes(platform.id);
                return (
                  <button key={platform.id} className={`ar-platform${selected ? " on" : ""}`} onClick={() => togglePlatform(platform.id)}>
                    <span><b>{platform.name}</b><span>{platform.detail}</span></span>
                    <span className="ar-check">{selected && <Check size={13} />}</span>
                  </button>
                );
              })}
            </div>
            <details className="ar-advanced">
              <summary><Settings2 size={14} />高级设置</summary>
              <div className="ar-advanced-body">
                <label className="ar-field"><span className="ar-label">视觉风格</span>
                  <select className="ar-select" value={style} onChange={(event) => setStyle(event.target.value)}>
                    <option value="clean_commerce">现代电商（推荐）</option>
                    <option value="lifestyle">生活方式摄影</option>
                    <option value="minimal">极简高级</option>
                  </select>
                </label>
              </div>
            </details>
            <button className="ar-generate" disabled={!canGenerate || generating} onClick={generate}>
              {generating ? <LoaderCircle className="animate-spin" size={17} /> : <Sparkles size={17} />}
              {generating ? "正在创建任务…" : "一键生成多平台图文"}
            </button>
            <div className="ar-assure">先生成文案，再以主图为参考生成平台图片</div>
            {error && <div className="ar-error">{error}</div>}

            {history.length > 0 && (
              <div className="ar-history">
                <h3>历史图文包</h3>
                {history.slice(0, 5).map((item, index) => (
                  <Link href={`/project/${id}/article/${item.id}`} className="ar-history-item" key={item.id}>
                    <span>第 {history.length - index} 次生成<small>{STATUS_LABEL[item.status]} · {item.platforms.length}个平台</small></span>
                    <ChevronRight size={14} />
                  </Link>
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}
