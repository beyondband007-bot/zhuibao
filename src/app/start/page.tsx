"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Film,
  Globe2,
  History,
  Link2,
  PackageSearch,
  Search,
  Settings,
  Sparkles,
  Target,
} from "lucide-react";

interface RecentProject {
  id: string;
  name: string;
  productName: string | null;
  workflow: "article" | "video";
  status: string;
}

const EXAMPLES = ["便携榨汁杯", "儿童学习桌", "户外露营灯", "通勤女包"];

function videoStep(status: string): string {
  if (status === "done" || status === "composing" || status === "video") return "video";
  if (status === "assets") return "assets";
  return "script";
}

export default function StartPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [audience, setAudience] = useState("");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [link, setLink] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState("");
  const canSearch = useMemo(() => query.trim().length >= 2, [query]);
  const canParseLink = useMemo(() => /^https?:\/\/\S+/i.test(link.trim()), [link]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/project")
      .then((response) => response.ok ? response.json() : [])
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setRecent(rows.slice(0, 4));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const startSearch = async (candidate?: string) => {
    const target = (candidate ?? query).trim();
    if (target.length < 2 || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/discovery/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: target,
          filters: {
            audience: audience.trim() || undefined,
            priceMin: priceMin ? Number(priceMin) : undefined,
            priceMax: priceMax ? Number(priceMax) : undefined,
            timeRange: "90d",
            platforms: ["web"],
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.searchId) throw new Error(data.error || "搜索任务创建失败");
      router.push(`/discover/${data.searchId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "搜索失败，请稍后重试");
      setBusy(false);
    }
  };

  const parseLink = async () => {
    if (!canParseLink || linkBusy) return;
    setLinkBusy(true);
    setLinkError("");
    try {
      const response = await fetch("/api/ingest/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.trim(), createProject: true }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.projectId) throw new Error(data.error || "商品链接解析失败");
      router.push(`/project/${data.projectId}/article`);
    } catch (reason) {
      setLinkError(reason instanceof Error ? reason.message : "商品链接解析失败");
      setLinkBusy(false);
    }
  };

  return (
    <main className="discovery-start">
      <style>{`
        .discovery-start{--mint:#5eead4;--ink:#ecfdf9;--muted:#91a39f;--line:rgba(148,163,184,.15);min-height:100vh;background:#07110f;color:var(--ink);font-family:ui-sans-serif,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;position:relative;overflow:hidden}
        .discovery-start:before{content:"";position:absolute;inset:-15%;background:radial-gradient(circle at 50% 0,rgba(45,212,191,.18),transparent 29%),radial-gradient(circle at 92% 38%,rgba(59,130,246,.09),transparent 25%);pointer-events:none}
        .ds-shell{position:relative;z-index:1;max-width:1140px;margin:0 auto;padding:0 28px 70px}
        .ds-nav{height:76px;display:flex;align-items:center;justify-content:space-between}
        .ds-brand{display:flex;align-items:center;gap:11px;font-weight:780;letter-spacing:-.02em}
        .ds-logo{width:35px;height:35px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#99f6e4,#60a5fa);color:#05201b;box-shadow:0 12px 38px rgba(45,212,191,.22)}
        .ds-links{display:flex;align-items:center;gap:8px}.ds-link{height:38px;padding:0 13px;border-radius:11px;color:#bdc9c7;text-decoration:none;display:inline-flex;align-items:center;gap:7px;font-size:13px;border:1px solid transparent}.ds-link:hover{color:#fff;border-color:var(--line);background:rgba(255,255,255,.035)}
        .ds-hero{text-align:center;padding:68px 0 24px}.ds-kicker{display:inline-flex;align-items:center;gap:8px;color:var(--mint);font-size:12px;font-weight:700;letter-spacing:.12em;margin-bottom:20px}
        .ds-title{font-size:clamp(40px,6.6vw,72px);line-height:1.06;letter-spacing:-.055em;margin:0;font-weight:820}.ds-title span{background:linear-gradient(90deg,#a7f3d0,#67e8f9);-webkit-background-clip:text;background-clip:text;color:transparent}
        .ds-sub{max-width:680px;margin:20px auto 0;color:#96a9a5;font-size:16px;line-height:1.75}
        .ds-card{max-width:820px;margin:30px auto 0;padding:18px;border-radius:24px;border:1px solid rgba(94,234,212,.18);background:rgba(9,25,21,.84);box-shadow:0 35px 100px rgba(0,0,0,.45);backdrop-filter:blur(20px);text-align:left}
        .ds-search-row{display:flex;gap:10px}.ds-search-box{position:relative;flex:1}.ds-search-icon{position:absolute;left:18px;top:19px;color:#5eead4}.ds-input{width:100%;height:60px;border-radius:15px;border:1px solid var(--line);background:rgba(0,0,0,.25);color:#fff;padding:0 18px 0 49px;font:inherit;font-size:16px;outline:none;box-sizing:border-box}.ds-input:focus{border-color:rgba(94,234,212,.52);box-shadow:0 0 0 4px rgba(45,212,191,.075)}.ds-input::placeholder{color:#64746f}
        .ds-button{height:60px;border:0;border-radius:15px;padding:0 23px;background:linear-gradient(135deg,#a7f3d0,#2dd4bf);color:#04201b;font:inherit;font-size:15px;font-weight:780;display:inline-flex;align-items:center;gap:9px;cursor:pointer;white-space:nowrap;box-shadow:0 16px 34px rgba(45,212,191,.18)}.ds-button:disabled{opacity:.46;cursor:not-allowed}.ds-button:hover:not(:disabled){transform:translateY(-1px)}
        .ds-examples{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:13px;padding:0 3px;color:#71817d;font-size:12px}.ds-chip{border:1px solid var(--line);background:rgba(255,255,255,.025);color:#a8b7b3;border-radius:999px;padding:6px 10px;cursor:pointer;font:inherit;font-size:11px}.ds-chip:hover{color:#d5fff7;border-color:rgba(94,234,212,.28)}
        .ds-filters{margin-top:15px;border-top:1px solid var(--line);padding-top:14px}.ds-filters summary{cursor:pointer;color:#8fa29e;font-size:12px;display:flex;align-items:center;gap:6px;list-style:none}.ds-filter-grid{display:grid;grid-template-columns:2fr 1fr 1fr;gap:9px;margin-top:12px}.ds-small-input{height:42px;border-radius:11px;border:1px solid var(--line);background:rgba(0,0,0,.2);color:#e6fffa;padding:0 12px;font:inherit;font-size:12px;outline:none}
        .ds-error{margin-top:13px;padding:11px 13px;border:1px solid rgba(248,113,113,.24);border-radius:11px;background:rgba(248,113,113,.08);color:#fecaca;font-size:12px}
        .ds-flow{max-width:820px;margin:23px auto 0;display:grid;grid-template-columns:repeat(3,1fr);gap:11px}.ds-step{padding:16px;border-radius:15px;border:1px solid var(--line);background:rgba(255,255,255,.025);display:flex;align-items:center;gap:11px;text-align:left}.ds-step-icon{width:35px;height:35px;border-radius:10px;display:grid;place-items:center;background:rgba(94,234,212,.08);color:var(--mint);flex:none}.ds-step b{display:block;font-size:13px;margin-bottom:3px}.ds-step span:last-child{color:#73847f;font-size:11px}
        .ds-secondary{max-width:820px;margin:22px auto 0;border:1px solid var(--line);border-radius:15px;background:rgba(255,255,255,.018)}.ds-secondary summary{list-style:none;display:flex;justify-content:space-between;align-items:center;padding:14px 16px;cursor:pointer;font-size:12px;color:#9caeaa}.ds-secondary summary::-webkit-details-marker{display:none}.ds-secondary-body{padding:0 16px 16px}.ds-link-row{display:flex;gap:8px}.ds-link-input{height:43px;flex:1;min-width:0;border:1px solid var(--line);border-radius:11px;background:rgba(0,0,0,.22);color:#e6fffa;padding:0 12px;font:inherit;font-size:12px;outline:none}.ds-link-button{height:43px;border:1px solid rgba(94,234,212,.22);border-radius:11px;background:rgba(94,234,212,.075);color:#bff9ef;padding:0 14px;font:inherit;font-size:12px;cursor:pointer}.ds-link-note{color:#687a75;font-size:11px;line-height:1.55;margin:9px 2px 0}
        .ds-recent{max-width:820px;margin:45px auto 0}.ds-section-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.ds-section-head h2{font-size:13px;margin:0;color:#d2dfdc;display:flex;align-items:center;gap:7px}.ds-section-head a{font-size:11px;color:#72837f;text-decoration:none}.ds-projects{display:grid;grid-template-columns:repeat(2,1fr);gap:9px}.ds-project{padding:14px 15px;border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.022);text-decoration:none;color:inherit;display:flex;align-items:center;gap:11px}.ds-project:hover{border-color:rgba(94,234,212,.25);background:rgba(255,255,255,.035)}.ds-project-icon{width:33px;height:33px;border-radius:10px;display:grid;place-items:center;background:rgba(94,234,212,.08);color:var(--mint);flex:none}.ds-project-name{font-size:12px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ds-project-meta{font-size:10px;color:#64748b;margin-top:3px}
        @media(max-width:700px){.ds-hero{padding-top:45px}.ds-title{font-size:42px}.ds-search-row{flex-direction:column}.ds-button{justify-content:center}.ds-filter-grid,.ds-flow,.ds-projects{grid-template-columns:1fr}.ds-link-row{flex-direction:column}.ds-links .mobile-hide{display:none}}
      `}</style>

      <div className="ds-shell">
        <nav className="ds-nav">
          <div className="ds-brand"><span className="ds-logo"><Sparkles size={18} /></span>ClipForge</div>
          <div className="ds-links">
            <Link href="/video-start" className="ds-link"><Film size={15} />视频创作</Link>
            <Link href="/products" className="ds-link mobile-hide">项目库</Link>
            <Link href="/settings" className="ds-link" aria-label="设置"><Settings size={16} /></Link>
          </div>
        </nav>

        <section className="ds-hero">
          <div className="ds-kicker"><Globe2 size={15} /> AI 商品发现 · 无需安装插件</div>
          <h1 className="ds-title">输入一个商品名称<br /><span>找到值得做的爆款方向</span></h1>
          <p className="ds-sub">从公开网页搜索相关商品，整理候选款、热度理由、价格和来源证据。你确认商品后，再进入多平台图文生成。</p>

          <div className="ds-card">
            <div className="ds-search-row">
              <div className="ds-search-box">
                <Search className="ds-search-icon" size={20} />
                <input
                  className="ds-input"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") void startSearch(); }}
                  placeholder="例如：适合办公室使用的便携榨汁杯"
                  aria-label="商品名称或需求"
                />
              </div>
              <button className="ds-button" disabled={!canSearch || busy} onClick={() => void startSearch()}>
                {busy ? "正在创建搜索…" : "搜索爆款商品"}{!busy && <ArrowRight size={17} />}
              </button>
            </div>
            <div className="ds-examples">
              <span>试试：</span>
              {EXAMPLES.map((example) => (
                <button
                  className="ds-chip"
                  key={example}
                  onClick={() => { setQuery(example); void startSearch(example); }}
                  type="button"
                >
                  {example}
                </button>
              ))}
            </div>
            <details className="ds-filters">
              <summary><ChevronDown size={13} />筛选条件（可选）</summary>
              <div className="ds-filter-grid">
                <input className="ds-small-input" value={audience} onChange={(event) => setAudience(event.target.value)} placeholder="目标人群，例如：宝妈、租房青年" />
                <input className="ds-small-input" value={priceMin} onChange={(event) => setPriceMin(event.target.value)} inputMode="decimal" placeholder="最低价 ¥" />
                <input className="ds-small-input" value={priceMax} onChange={(event) => setPriceMax(event.target.value)} inputMode="decimal" placeholder="最高价 ¥" />
              </div>
            </details>
            {error && <div className="ds-error">{error}</div>}
          </div>

          <div className="ds-flow">
            <div className="ds-step"><span className="ds-step-icon"><Search size={16} /></span><div><b>1. 搜索公开信息</b><span>AI 联网搜索并保留来源</span></div></div>
            <div className="ds-step"><span className="ds-step-icon"><Target size={16} /></span><div><b>2. 比较候选商品</b><span>热度、可信度和商品图片</span></div></div>
            <div className="ds-step"><span className="ds-step-icon"><CheckCircle2 size={16} /></span><div><b>3. 确认后再创作</b><span>选定商品进入图文校对页</span></div></div>
          </div>
        </section>

        <details className="ds-secondary">
          <summary><span><Link2 size={13} style={{ verticalAlign: -2, marginRight: 7 }} />已有公开商品链接？使用原链接解析</span><ChevronDown size={14} /></summary>
          <div className="ds-secondary-body">
            <div className="ds-link-row">
              <input className="ds-link-input" value={link} onChange={(event) => setLink(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void parseLink(); }} placeholder="粘贴无需登录即可访问的商品链接" aria-label="公开商品链接" />
              <button className="ds-link-button" disabled={!canParseLink || linkBusy} onClick={() => void parseLink()}>{linkBusy ? "解析中…" : "解析链接"}</button>
            </div>
            <p className="ds-link-note">这是次要入口。需要登录、验证码或动态风控的淘宝页面仍可能无法由服务端读取；推荐直接在上方输入商品名称搜索。</p>
            {linkError && <div className="ds-error">{linkError}</div>}
          </div>
        </details>

        {recent.length > 0 && (
          <section className="ds-recent">
            <div className="ds-section-head"><h2><History size={14} />最近项目</h2><Link href="/products">查看全部</Link></div>
            <div className="ds-projects">
              {recent.map((project) => {
                const href = project.workflow === "article"
                  ? `/project/${project.id}/article`
                  : `/project/${project.id}/${videoStep(project.status)}`;
                return (
                  <Link className="ds-project" href={href} key={project.id}>
                    <span className="ds-project-icon">{project.workflow === "article" ? <PackageSearch size={15} /> : <Film size={15} />}</span>
                    <span style={{ minWidth: 0 }}>
                      <div className="ds-project-name">{project.name || project.productName || "未命名项目"}</div>
                      <div className="ds-project-meta">{project.workflow === "article" ? "多平台图文" : "视频项目"}</div>
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
