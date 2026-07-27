"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  ImageIcon,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
} from "lucide-react";

type SearchStatus = "queued" | "searching" | "normalizing" | "completed" | "partial" | "failed";

interface CandidateSource {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string | null;
}

interface CandidateImage {
  id: string;
  url: string;
  status: string;
}

interface Candidate {
  id: string;
  title: string;
  brand: string | null;
  category: string | null;
  priceText: string | null;
  description: string | null;
  sellingPoints: string[];
  popularityScore: number;
  confidenceScore: number;
  popularityReason: string | null;
  sources: CandidateSource[];
  images: CandidateImage[];
}

interface SearchTask {
  id: string;
  query: string;
  status: SearchStatus;
  resultCount: number;
  durationMs: number | null;
  warnings: string[];
  error: string | null;
}

interface SearchPayload {
  search: SearchTask;
  candidates: Candidate[];
}

const STATUS_COPY: Record<SearchStatus, string> = {
  queued: "等待开始",
  searching: "正在搜索公开网页",
  normalizing: "正在整理商品候选",
  completed: "搜索完成",
  partial: "部分结果可用",
  failed: "搜索失败",
};
const UNSUPPORTED_POPULARITY_CLAIM = /评论|评价|好评|销量|已售|回购|热销|畅销|榜单|排名|top\s*\d*/i;

function ScoreBar({ value, tone }: { value: number; tone: "mint" | "blue" }) {
  return (
    <span className="score-track" aria-label={`${value}分`}>
      <span className={`score-fill ${tone}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}

export default function DiscoveryResultPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchId = params.id;
  const [payload, setPayload] = useState<SearchPayload | null>(null);
  const [error, setError] = useState("");
  const [sortBy, setSortBy] = useState<"popularity" | "confidence">("popularity");
  const [selectingId, setSelectingId] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/discovery/search/${searchId}`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "无法读取搜索任务");
      setPayload(data);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法读取搜索任务");
    }
  }, [searchId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!payload || !["queued", "searching", "normalizing"].includes(payload.search.status)) return;
    const timer = window.setInterval(() => void load(), 1800);
    return () => window.clearInterval(timer);
  }, [load, payload]);

  const candidates = useMemo(() => {
    const rows = [...(payload?.candidates ?? [])];
    rows.sort((a, b) => sortBy === "popularity"
      ? b.popularityScore - a.popularityScore || b.confidenceScore - a.confidenceScore
      : b.confidenceScore - a.confidenceScore || b.popularityScore - a.popularityScore);
    return rows;
  }, [payload, sortBy]);

  const selectCandidate = async (candidateId: string) => {
    if (selectingId) return;
    setSelectingId(candidateId);
    setError("");
    try {
      const response = await fetch(`/api/discovery/search/${searchId}/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.projectId) throw new Error(data.error || "确认商品失败");
      router.push(`/project/${data.projectId}/article`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "确认商品失败");
      setSelectingId("");
    }
  };

  const status = payload?.search.status;
  const isRunning = status && ["queued", "searching", "normalizing"].includes(status);
  const isFailed = status === "failed";

  return (
    <main className="discovery-results">
      <style>{`
        .discovery-results{--mint:#5eead4;--ink:#edfdf9;--muted:#8da09b;--line:rgba(148,163,184,.15);min-height:100vh;background:#07110f;color:var(--ink);font-family:ui-sans-serif,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
        .dr-shell{max-width:1180px;margin:0 auto;padding:0 28px 70px}.dr-nav{height:72px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}.dr-brand{display:flex;align-items:center;gap:10px;color:#e6fffa;text-decoration:none;font-weight:780}.dr-logo{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:linear-gradient(135deg,#99f6e4,#60a5fa);color:#05201b}.dr-back{display:inline-flex;align-items:center;gap:7px;color:#8fa19d;text-decoration:none;font-size:12px}.dr-back:hover{color:#fff}
        .dr-head{padding:42px 0 25px;display:flex;align-items:flex-end;justify-content:space-between;gap:24px}.dr-kicker{display:flex;align-items:center;gap:7px;color:var(--mint);font-size:12px;font-weight:700;margin-bottom:10px}.dr-head h1{font-size:clamp(30px,4vw,48px);letter-spacing:-.04em;margin:0 0 11px;line-height:1.08}.dr-summary{font-size:13px;color:#839691;display:flex;align-items:center;gap:12px;flex-wrap:wrap}.dr-status{display:inline-flex;align-items:center;gap:6px;color:#b8fff1}.dr-status.failed{color:#fecaca}.dr-actions{display:flex;gap:8px}.dr-select{height:38px;border:1px solid var(--line);border-radius:10px;background:#0c1a17;color:#cbd5d1;padding:0 11px;font:inherit;font-size:11px;outline:none}.dr-reload{height:38px;border:1px solid var(--line);border-radius:10px;background:rgba(255,255,255,.025);color:#a7b5b1;padding:0 12px;font:inherit;font-size:11px;display:inline-flex;align-items:center;gap:6px;cursor:pointer}
        .dr-progress{border:1px solid rgba(94,234,212,.16);border-radius:18px;background:rgba(94,234,212,.035);padding:24px;display:flex;align-items:center;gap:17px}.dr-progress-icon{width:45px;height:45px;border-radius:14px;display:grid;place-items:center;background:rgba(94,234,212,.08);color:var(--mint)}.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.dr-progress b{font-size:14px}.dr-progress p{color:#7f928d;font-size:12px;margin:5px 0 0;line-height:1.6}
        .dr-error{margin:0 0 16px;padding:12px 14px;border-radius:12px;border:1px solid rgba(248,113,113,.22);background:rgba(248,113,113,.075);color:#fecaca;font-size:12px}
        .dr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.candidate{border:1px solid var(--line);border-radius:20px;background:rgba(255,255,255,.026);overflow:hidden;transition:.2s}.candidate:hover{border-color:rgba(94,234,212,.26);transform:translateY(-1px);box-shadow:0 20px 45px rgba(0,0,0,.2)}.candidate-media{height:225px;background:#0b1714;position:relative;overflow:hidden}.candidate-media img{width:100%;height:100%;object-fit:cover;display:block}.candidate-media:after{content:"";position:absolute;inset:55% 0 0;background:linear-gradient(transparent,rgba(4,13,11,.83));pointer-events:none}.candidate-placeholder{height:100%;display:grid;place-items:center;color:#53645f}.candidate-rank{position:absolute;left:13px;top:13px;z-index:1;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(5,15,13,.76);backdrop-filter:blur(10px);padding:6px 10px;color:#d9fff7;font-size:10px}.candidate-price{position:absolute;right:13px;bottom:12px;z-index:1;color:#d4fff6;font-weight:780;font-size:15px}.candidate-body{padding:17px}.candidate-brand{display:flex;align-items:center;gap:6px;color:#6e827d;font-size:10px;text-transform:uppercase;letter-spacing:.08em;margin-bottom:7px}.candidate h2{font-size:17px;line-height:1.45;margin:0 0 8px;color:#edfdf9}.candidate-desc{font-size:11px;line-height:1.65;color:#7f918d;margin:0 0 13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.candidate-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}.candidate-tag{padding:5px 8px;border-radius:8px;background:rgba(94,234,212,.055);color:#9ed9ce;font-size:10px}.score-row{display:grid;grid-template-columns:58px 1fr 28px;gap:8px;align-items:center;margin:8px 0;color:#83948f;font-size:10px}.score-track{height:5px;border-radius:99px;background:rgba(148,163,184,.1);overflow:hidden}.score-fill{display:block;height:100%;border-radius:inherit}.score-fill.mint{background:#5eead4}.score-fill.blue{background:#60a5fa}.score-num{text-align:right;color:#b9c7c3}.candidate-reason{padding:10px 11px;border-radius:10px;background:rgba(255,255,255,.022);color:#879994;font-size:10px;line-height:1.6;margin:13px 0}.candidate-sources{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:12px 0 15px}.source-link{display:inline-flex;align-items:center;gap:4px;color:#78908a;text-decoration:none;font-size:10px}.source-link:hover{color:#b8fff1}.candidate-cta{width:100%;height:43px;border:0;border-radius:11px;background:linear-gradient(135deg,#99f6e4,#2dd4bf);color:#05211b;font:inherit;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:7px;cursor:pointer}.candidate-cta:disabled{opacity:.55;cursor:not-allowed}
        .dr-empty{border:1px dashed var(--line);border-radius:18px;padding:52px 20px;text-align:center;color:#758681}.dr-empty svg{color:#536762;margin-bottom:12px}.dr-empty h2{font-size:16px;color:#cddbd7;margin:0 0 7px}.dr-empty p{font-size:12px;line-height:1.6;margin:0}.dr-empty a{display:inline-flex;margin-top:16px;color:#a7f3d0;font-size:12px}
        .dr-footer-note{display:flex;align-items:flex-start;gap:8px;margin-top:19px;color:#657772;font-size:10px;line-height:1.6}
        @media(max-width:800px){.dr-head{align-items:flex-start;flex-direction:column}.dr-grid{grid-template-columns:1fr}.candidate-media{height:210px}.dr-actions{width:100%}.dr-select{flex:1}}
      `}</style>

      <div className="dr-shell">
        <nav className="dr-nav">
          <Link href="/start" className="dr-brand"><span className="dr-logo"><Sparkles size={17} /></span>Facemini</Link>
          <Link href="/start" className="dr-back"><ArrowLeft size={14} />重新搜索</Link>
        </nav>

        <header className="dr-head">
          <div>
            <div className="dr-kicker"><Search size={14} />商品发现结果</div>
            <h1>{payload?.search.query || "正在读取搜索任务"}</h1>
            <div className="dr-summary">
              {status && (
                <span className={`dr-status ${isFailed ? "failed" : ""}`}>
                  {isRunning ? <LoaderCircle className="spin" size={13} /> : isFailed ? <RefreshCw size={13} /> : <Check size={13} />}
                  {STATUS_COPY[status]}
                </span>
              )}
              {payload && !isRunning && <span>{payload.search.resultCount || candidates.length} 个候选</span>}
              {payload?.search.durationMs ? <span>用时 {(payload.search.durationMs / 1000).toFixed(1)} 秒</span> : null}
            </div>
          </div>
          <div className="dr-actions">
            <select className="dr-select" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} aria-label="排序方式">
              <option value="popularity">按热度排序</option>
              <option value="confidence">按可信度排序</option>
            </select>
            <button className="dr-reload" onClick={() => void load()}><RefreshCw size={13} />刷新</button>
          </div>
        </header>

        {error && <div className="dr-error">{error}</div>}

        {isRunning && candidates.length === 0 ? (
          <section className="dr-progress">
            <span className="dr-progress-icon"><LoaderCircle className="spin" size={22} /></span>
            <div><b>{STATUS_COPY[status]}</b><p>正在从公开网页寻找商品候选并核对来源，一般需要 10–40 秒。页面会自动更新。</p></div>
          </section>
        ) : candidates.length > 0 ? (
          <section className="dr-grid">
            {candidates.map((candidate, index) => {
              const image = candidate.images.find((item) => item.url)?.url;
              return (
                <article className="candidate" key={candidate.id}>
                  <div className="candidate-media">
                    {image ? (
                      // Candidate images come from the source pages and may use arbitrary hosts.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={image} alt={candidate.title} referrerPolicy="no-referrer" />
                    ) : <div className="candidate-placeholder"><ImageIcon size={32} /></div>}
                    <span className="candidate-rank">候选 {index + 1}</span>
                    {candidate.priceText && <span className="candidate-price">{candidate.priceText}</span>}
                  </div>
                  <div className="candidate-body">
                    <div className="candidate-brand"><Store size={11} />{candidate.brand || candidate.category || "公开商品候选"}</div>
                    <h2>{candidate.title}</h2>
                    {candidate.description && <p className="candidate-desc">{candidate.description}</p>}
                    <div className="candidate-tags">
                      {candidate.sellingPoints
                        .filter((point) => !UNSUPPORTED_POPULARITY_CLAIM.test(point))
                        .slice(0, 4)
                        .map((point) => <span className="candidate-tag" key={point}>{point}</span>)}
                    </div>
                    <div className="score-row"><span>热度线索</span><ScoreBar value={candidate.popularityScore} tone="mint" /><span className="score-num">{candidate.popularityScore}</span></div>
                    <div className="score-row"><span>信息可信</span><ScoreBar value={candidate.confidenceScore} tone="blue" /><span className="score-num">{candidate.confidenceScore}</span></div>
                    {candidate.popularityReason && <div className="candidate-reason"><Star size={11} style={{ verticalAlign: -2, marginRight: 5 }} />{candidate.popularityReason}</div>}
                    <div className="candidate-sources">
                      {candidate.sources.slice(0, 3).map((source) => (
                        <a className="source-link" href={source.url} target="_blank" rel="noreferrer" key={source.id}>
                          {source.domain || "来源"}<ExternalLink size={9} />
                        </a>
                      ))}
                    </div>
                    <button className="candidate-cta" disabled={Boolean(selectingId)} onClick={() => void selectCandidate(candidate.id)}>
                      {selectingId === candidate.id ? <><LoaderCircle className="spin" size={14} />正在创建项目</> : <>选择这个商品<ArrowRight size={14} /></>}
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        ) : !isRunning ? (
          <section className="dr-empty">
            <Search size={31} />
            <h2>{isFailed ? "本次搜索没有完成" : "没有找到可用候选"}</h2>
            <p>{payload?.search.error || "尝试使用更具体的品类、用途或目标人群重新搜索。"}</p>
            <Link href="/start">返回修改关键词</Link>
          </section>
        ) : null}

        {payload?.search.warnings?.length ? <div className="dr-footer-note"><ShieldCheck size={13} />{payload.search.warnings.join("；")}</div> : null}
        <div className="dr-footer-note"><ShieldCheck size={13} />热度分是基于公开网页线索的相对评分，不代表平台真实销量；确认商品前建议打开来源复核。</div>
      </div>
    </main>
  );
}
