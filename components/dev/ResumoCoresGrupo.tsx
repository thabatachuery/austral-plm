"use client";
// Resumo de cores por grupo de produto (Variantes): uma pizza por grupo com a
// cor real de cada fatia, lista com quantidade e %, e a tabela grupo × cor.
// Conta as variantes que chegam já filtradas (coleção, filtros, busca).
import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ScrollTable from "@/components/ui/ScrollTable";
import { hexDaCor, nomeDaCor, codigoDaCor, corClara } from "@/lib/cores-hex";

type Linha = { ref: string; cor: string; grupo?: string };
type Fatia = { cor: string; n: number };
type Grupo = { g: string; total: number; refs: number; cores: Fatia[] };

const MAX_FATIAS = 8; // além disso, o resto vira "Outras" na pizza (a lista mostra todas)
const OUTRAS = "__outras__";
const pct = (n: number, t: number) => t ? (n / t) * 100 : 0;
const fmtPct = (p: number) => p >= 10 || p === 0 ? `${Math.round(p)}%` : `${p.toFixed(1).replace(".", ",")}%`;

function agrupa(linhas: Linha[]): { todos: Grupo; grupos: Grupo[]; ordemCores: string[] } {
  const porGrupo: Record<string, Record<string, number>> = {};
  const refs: Record<string, Set<string>> = {};
  const tot: Record<string, number> = {};
  linhas.forEach(x => {
    const g = String(x.grupo || "").trim() || "(sem grupo)";
    (porGrupo[g] ||= {})[x.cor] = (porGrupo[g][x.cor] || 0) + 1;
    (refs[g] ||= new Set()).add(x.ref);
    tot[x.cor] = (tot[x.cor] || 0) + 1;
  });
  const ordemCores = Object.keys(tot).sort((a, b) => a === "—" ? 1 : b === "—" ? -1 : tot[b] - tot[a] || a.localeCompare(b, "pt-BR", { numeric: true }));
  const ordena = (m: Record<string, number>) => ordemCores.filter(c => m[c]).map(c => ({ cor: c, n: m[c] }))
    .sort((a, b) => a.cor === "—" ? 1 : b.cor === "—" ? -1 : b.n - a.n);
  const grupos = Object.keys(porGrupo).map(g => ({ g, total: Object.values(porGrupo[g]).reduce((s, n) => s + n, 0), refs: refs[g].size, cores: ordena(porGrupo[g]) }))
    .sort((a, b) => b.total - a.total || a.g.localeCompare(b.g, "pt-BR"));
  const todos = { g: "Todos os grupos", total: linhas.length, refs: new Set(linhas.map(l => l.ref)).size, cores: ordena(tot) };
  return { todos, grupos, ordemCores };
}

function Amostra({ cor, size = 10 }: { cor: string; size?: number }) {
  const hex = cor === OUTRAS ? "#C7C7CC" : hexDaCor(cor);
  const semCor = cor === "—";
  const borda = semCor ? "1px solid #AEAEB2" : corClara(hex) ? "1px solid #C7C7CC" : "none";
  const fundo = semCor ? "repeating-linear-gradient(45deg, #FFFFFF 0 2px, #AEAEB2 2px 3px)" : hex;
  return <span style={{ width: size, height: size, borderRadius: "50%", background: fundo, border: borda, display: "inline-block", flexShrink: 0 }} />;
}


function Pizza({ fatias, total, ativa, setAtiva }: { fatias: Fatia[]; total: number; ativa: string | null; setAtiva: (c: string | null) => void }) {
  const idPadrao = "semcor" + useId().replace(/:/g, "");
  const R = 58, r = 34, C = 64;
  const ponto = (a: number, raio: number) => [Math.round((C + raio * Math.sin(a)) * 100) / 100, Math.round((C - raio * Math.cos(a)) * 100) / 100];
  let ang = 0;
  const destaque = ativa ? fatias.find(f => f.cor === ativa) : null;
  return (
    <svg width={128} height={128} viewBox="0 0 128 128" role="img" aria-label="Pizza de cores" style={{ flexShrink: 0 }}>
      <defs><pattern id={idPadrao} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={5} height={5} fill="#F2F2F7" /><line x1={0} y1={0} x2={0} y2={5} stroke="#AEAEB2" strokeWidth={1.4} /></pattern></defs>
      <circle cx={C} cy={C} r={R + 0.5} fill="none" stroke="#D1D1D6" strokeWidth={1} />
      <circle cx={C} cy={C} r={r - 0.5} fill="none" stroke="#D1D1D6" strokeWidth={1} />
      {fatias.map(f => {
        const frac = f.n / total, a0 = ang, a1 = ang + frac * 2 * Math.PI; ang = a1;
        const hex = f.cor === OUTRAS ? "#C7C7CC" : f.cor === "—" ? `url(#${idPadrao})` : hexDaCor(f.cor);
        const apagada = ativa && ativa !== f.cor;
        const props = { fill: hex, stroke: "var(--bg-primary)", strokeWidth: 2, opacity: apagada ? 0.3 : 1, style: { cursor: "pointer", transition: "opacity .12s" },
          onMouseEnter: () => setAtiva(f.cor), onMouseLeave: () => setAtiva(null), onClick: () => setAtiva(ativa === f.cor ? null : f.cor) };
        const titulo = <title>{`${f.cor === OUTRAS ? "Outras cores" : nomeDaCor(f.cor)}: ${f.n} (${fmtPct(pct(f.n, total))})`}</title>;
        if (frac >= 0.9999) return <g key={f.cor}><circle cx={C} cy={C} r={(R + r) / 2} fill="none" stroke={hex} strokeWidth={R - r} opacity={props.opacity} onMouseEnter={props.onMouseEnter} onMouseLeave={props.onMouseLeave}>{titulo}</circle></g>;
        const [x0, y0] = ponto(a0, R), [x1, y1] = ponto(a1, R), [x2, y2] = ponto(a1, r), [x3, y3] = ponto(a0, r);
        const grande = a1 - a0 > Math.PI ? 1 : 0;
        const d = `M${x0} ${y0} A${R} ${R} 0 ${grande} 1 ${x1} ${y1} L${x2} ${y2} A${r} ${r} 0 ${grande} 0 ${x3} ${y3} Z`;
        return <path key={f.cor} d={d} {...props}>{titulo}</path>;
      })}
      <text x={C} y={C - 2} textAnchor="middle" fontSize={destaque ? 17 : 19} fontWeight={700} fill="var(--label-primary)" className="tabnum">{destaque ? fmtPct(pct(destaque.n, total)) : total}</text>
      <text x={C} y={C + 13} textAnchor="middle" fontSize={9.5} fill="var(--label-secondary)">{destaque ? `${destaque.n} var.` : "variantes"}</text>
    </svg>
  );
}

function CardGrupo({ grupo, destaque = false, impressao = false }: { grupo: Grupo; destaque?: boolean; impressao?: boolean }) {
  const [ativa, setAtiva] = useState<string | null>(null);
  const fatias = useMemo(() => {
    const comCor = grupo.cores.filter(c => c.cor !== "—"), sem = grupo.cores.find(c => c.cor === "—");
    const topo = comCor.slice(0, MAX_FATIAS), resto = comCor.slice(MAX_FATIAS).reduce((s, c) => s + c.n, 0);
    return [...topo, ...(resto ? [{ cor: OUTRAS, n: resto }] : []), ...(sem ? [sem] : [])];
  }, [grupo]);
  const naPizza = new Set(fatias.map(f => f.cor));
  const nCores = grupo.cores.filter(c => c.cor !== "—").length;
  const ativaNaLista = (c: string) => ativa === c || (ativa === OUTRAS && !naPizza.has(c));
  return (
    <div className="rounded-xl border p-3 card-resumo" style={{ borderColor: "var(--separator)", background: destaque ? "var(--bg-secondary)" : "var(--bg-primary)" }}>
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-[13px] font-bold truncate">{grupo.g}</span>
        <span className="ml-auto whitespace-nowrap text-[12px] text-[var(--label-secondary)]">
          <b className="tabnum text-[var(--label-primary)]">{grupo.refs}</b> ref{grupo.refs !== 1 && "s"} – <b className="tabnum text-[var(--label-primary)]">{grupo.total}</b> variante{grupo.total !== 1 && "s"}
          <span className="text-[11px] text-[var(--label-tertiary)]"> · {nCores} cor{nCores !== 1 && "es"}</span>
        </span>
      </div>
      <div className="flex gap-3 items-start">
        <Pizza fatias={fatias} total={grupo.total} ativa={ativa} setAtiva={setAtiva} />
        <div className="flex-1 min-w-0" style={impressao ? undefined : { maxHeight: 132, overflowY: "auto" }}>
          {grupo.cores.map(c => {
            const p = pct(c.n, grupo.total), on = ativaNaLista(c.cor), off = ativa && !on;
            return (
              <div key={c.cor} onMouseEnter={() => setAtiva(naPizza.has(c.cor) ? c.cor : OUTRAS)} onMouseLeave={() => setAtiva(null)}
                className="flex items-center gap-1.5 py-[3px] px-1 rounded-md cursor-default"
                style={{ background: on ? "var(--fill-tertiary, rgba(120,120,128,0.12))" : undefined, opacity: off ? 0.45 : 1 }}>
                <Amostra cor={c.cor} />
                <span className="text-[11.5px] truncate flex-1 min-w-0" title={c.cor === "—" ? "Ref sem cor na ficha" : c.cor}>
                  {nomeDaCor(c.cor)}{codigoDaCor(c.cor) && <span className="text-[var(--label-quaternary)]"> {codigoDaCor(c.cor)}</span>}
                </span>
                <span className="text-[11.5px] tabnum text-[var(--label-secondary)] w-7 text-right">{c.n}</span>
                <span className="text-[11.5px] tabnum font-semibold w-11 text-right">{fmtPct(p)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function ResumoCoresGrupo({ linhas, legenda, onClose }: { linhas: Linha[]; legenda?: string; onClose: () => void }) {
  const [modo, setModo] = useState<"graficos" | "tabela">(() => { try { return (localStorage.getItem("plm_var_resumo_modo") as any) || "graficos"; } catch { return "graficos"; } });
  const trocaModo = (m: "graficos" | "tabela") => { setModo(m); try { localStorage.setItem("plm_var_resumo_modo", m); } catch {} };
  const { todos, grupos, ordemCores } = useMemo(() => agrupa(linhas), [linhas]);
  const contaGrupo = (g: Grupo, c: string) => g.cores.find(x => x.cor === c)?.n || 0;
  const [imprimindo, setImprimindo] = useState(false);

  // Exportar PDF: monta a versão de impressão num portal direto no <body> e
  // chama window.print() (no iPhone/Mac: "Salvar em PDF"). O resto da página
  // some só enquanto imprime. O nome sugerido do arquivo vem do document.title.
  useEffect(() => {
    if (!imprimindo) return;
    const hoje = new Date();
    const data = `${String(hoje.getDate()).padStart(2, "0")}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${hoje.getFullYear()}`;
    const anterior = document.title;
    document.body.classList.add("imprimindo-resumo-cores");
    document.title = `Cores por grupo${legenda ? ` - ${legenda}` : ""} - ${data}`;
    const fim = () => {
      document.title = anterior;
      document.body.classList.remove("imprimindo-resumo-cores");
      window.removeEventListener("afterprint", fim);
      setTimeout(() => setImprimindo(false), 300);
    };
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, [imprimindo, legenda]);

  const tabela = (impressao: boolean) => (
    <table className={impressao ? "tabela-resumo-print" : "plm-table"} style={impressao ? undefined : { width: "max-content", minWidth: "100%" }}>
      <thead><tr>
        <th style={impressao ? { textAlign: "left" } : { position: "sticky", left: 0, zIndex: 5, background: "var(--bg-secondary)", minWidth: 170 }}>Grupo</th>
        <th style={{ textAlign: "right" }}>Refs</th>
        <th style={{ textAlign: "right" }}>Variantes</th>
        {ordemCores.map(c => (
          <th key={c} title={c === "—" ? "Ref sem cor na ficha" : c} style={{ textAlign: "center", minWidth: impressao ? undefined : 72, whiteSpace: "normal", lineHeight: 1.15, verticalAlign: "bottom" }}>
            <div className="flex justify-center mb-1"><Amostra cor={c} size={impressao ? 9 : 11} /></div>
            {codigoDaCor(c) && <div className={impressao ? "mini" : "text-[10px] text-[var(--label-tertiary)] font-normal"}>{codigoDaCor(c)}</div>}
            <div className={impressao ? undefined : "text-[11px]"}>{nomeDaCor(c)}</div>
          </th>
        ))}
      </tr></thead>
      <tbody>
        {[...grupos, { ...todos, g: "Total" }].map(g => {
          const total = g.g === "Total";
          const bg = total ? "var(--bg-secondary)" : "var(--bg-primary)";
          return (
            <tr key={g.g} style={total ? { background: bg } : undefined}>
              <td style={impressao ? { fontWeight: total ? 700 : 600 } : { position: "sticky", left: 0, zIndex: 2, background: bg, fontWeight: total ? 700 : 600 }}>{g.g}</td>
              <td className="tabnum" style={{ textAlign: "right", fontWeight: total ? 700 : undefined }}>{g.refs}</td>
              <td className="tabnum" style={{ textAlign: "right", fontWeight: total ? 700 : 600 }}>{g.total}</td>
              {ordemCores.map(c => {
                const n = contaGrupo(g, c);
                return (
                  <td key={c} className="tabnum" style={{ textAlign: "center", fontWeight: total ? 700 : undefined }}>
                    {n ? <><div>{n}</div><div className={impressao ? "mini" : "text-[10.5px] text-[var(--label-tertiary)] font-normal"}>{fmtPct(pct(n, g.total))}</div></> : <span style={{ color: "var(--label-quaternary)" }}>·</span>}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const resumoTexto = `${grupos.length} grupo${grupos.length !== 1 ? "s" : ""} · ${todos.refs} ref${todos.refs !== 1 ? "s" : ""} · ${todos.total} variante${todos.total !== 1 ? "s" : ""}${legenda ? ` · ${legenda}` : ""}`;
  const rodape = <div className="text-[10.5px] text-[var(--label-quaternary)] mt-2">% sobre as variantes do grupo. Cores da pizza aproximadas pelo nome da cor. <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Amostra cor="—" size={8} /> Sem cor = ref ainda sem cor no Tec.01.</span></div>;

  const impressao = imprimindo && typeof document !== "undefined" ? createPortal(
    <div className="resumo-cores-print">
      <style>{`
        .resumo-cores-print { display: none; }
        @media print {
          body.imprimindo-resumo-cores > *:not(.resumo-cores-print) { display: none !important; }
          body.imprimindo-resumo-cores .resumo-cores-print { display: block !important; background: white; color: #1C1C1E; }
          @page { size: A4 ${modo === "tabela" ? "landscape" : "portrait"}; margin: 10mm; }
          .resumo-cores-print .card-resumo { break-inside: avoid; page-break-inside: avoid; }
          .tabela-resumo-print { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8px; }
          .tabela-resumo-print th, .tabela-resumo-print td { border-bottom: 0.5px solid #D1D1D6; padding: 3px 2px; }
          .tabela-resumo-print th { font-size: 7px; font-weight: 600; }
          .tabela-resumo-print th:first-child { width: 90px; }
          .tabela-resumo-print th:nth-child(2), .tabela-resumo-print th:nth-child(3) { width: 34px; }
          .tabela-resumo-print .mini { font-size: 6.5px; color: #8E8E93; font-weight: 400; }
          .tabela-resumo-print tr { break-inside: avoid; }
        }
      `}</style>
      <div style={{ borderBottom: "2px solid #1C1C1E", paddingBottom: 6, marginBottom: 12 }}>
        <div style={{ fontSize: 8, letterSpacing: "0.14em", fontWeight: 700, color: "#8E8E93" }}>AUSTRAL · PLM · VARIANTES</div>
        <div style={{ fontSize: 18, fontWeight: 800 }}>Cores por grupo de produto</div>
        <div style={{ fontSize: 10, color: "#636366" }}>{resumoTexto} · {new Date().toLocaleDateString("pt-BR")}</div>
      </div>
      {modo === "graficos" ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {grupos.length > 1 && <CardGrupo grupo={todos} destaque impressao />}
          {grupos.map(g => <CardGrupo key={g.g} grupo={g} impressao />)}
        </div>
      ) : tabela(true)}
      {rodape}
    </div>,
    document.body,
  ) : null;

  return (
    <div className="apple-card p-4 mb-4">
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Cores por grupo de produto</span>
        <span className="text-[12px] text-[var(--label-tertiary)]">{resumoTexto}</span>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded-lg p-0.5" style={{ background: "var(--bg-secondary)" }}>
            {(["graficos", "tabela"] as const).map(m => (
              <button key={m} onClick={() => trocaModo(m)} className="text-[12px] px-2.5 py-1 rounded-md font-medium"
                style={modo === m ? { background: "var(--bg-primary)", boxShadow: "0 1px 2px rgba(0,0,0,0.08)", color: "var(--label-primary)" } : { color: "var(--label-secondary)" }}>
                {m === "graficos" ? "Gráficos" : "Tabela"}
              </button>
            ))}
          </div>
          <button onClick={() => setImprimindo(true)} disabled={todos.total === 0 || imprimindo} className="text-[12px] font-medium px-2.5 py-1.5 rounded-lg disabled:opacity-40" style={{ background: "var(--bg-secondary)", color: "var(--label-primary)" }} title="Exportar o resumo em PDF (Gráficos ou Tabela, como estiver na tela)">Exportar PDF</button>
          <button onClick={onClose} className="text-[12px] text-[var(--label-tertiary)]">Fechar</button>
        </div>
      </div>

      {todos.total === 0 ? <div className="text-[13px] text-[var(--label-tertiary)]">Nenhuma variante no filtro.</div>
      : modo === "graficos" ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 380px), 1fr))" }}>
          {grupos.length > 1 && <CardGrupo grupo={todos} destaque />}
          {grupos.map(g => <CardGrupo key={g.g} grupo={g} />)}
        </div>
      ) : (
        <ScrollTable>{tabela(false)}</ScrollTable>
      )}
      {rodape}
      {impressao}
    </div>
  );
}

