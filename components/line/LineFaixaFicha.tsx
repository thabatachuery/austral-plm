"use client";
// Faixa de LINE dentro da ficha (só na tela — o PDF não recebe nada disto):
// status de cada LINE, cores canceladas e as observações com o check
// "corrigido na ficha". Some quando não há nada pendente nem cor cancelada.
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { LINE_TOM, fmtDataLine, getLine, coresComLine, coresCanceladasNoLine, planoCheck, type LineMap, type LineNum, type LineReg } from "@/lib/line";
import { gravarLine } from "@/lib/line-store";
import { LinePill } from "./LineCells";

export default function LineFaixaFicha({ produtoId, lines, coresDaFicha, podeMarcar, temporada = "" }: { produtoId: number; lines: LineMap; coresDaFicha: string[]; podeMarcar: boolean; temporada?: string }) {
  const { user } = useAuth();
  const [mostrarCorrigidas, setMostrarCorrigidas] = useState(false);
  const [erro, setErro] = useState("");

  const blocos = ([1, 2] as LineNum[]).map(n => {
    const ref = getLine(lines, produtoId, "", n, temporada);
    // Só cores desta ficha (clássico: a temporada aberta).
    const cores = coresComLine(lines, produtoId, temporada).filter(c => coresDaFicha.includes(c)).sort();
    const obs: { rotulo: string; reg: LineReg }[] = [];
    if (ref?.obs) obs.push({ rotulo: "Referência", reg: ref });
    cores.forEach(c => { const r = getLine(lines, produtoId, c, n, temporada); if (r?.obs) obs.push({ rotulo: c, reg: r }); });
    const canceladas = coresCanceladasNoLine(lines, produtoId, n, temporada).filter(c => coresDaFicha.includes(c));
    return { n, ref, obs, canceladas };
  });

  const temAlgo = blocos.some(b => b.ref?.status || b.obs.length || b.canceladas.length);
  if (!temAlgo) return null;
  const pendentes = blocos.reduce((s, b) => s + b.obs.filter(o => !o.reg.obs_ok).length, 0);
  const corrigidas = blocos.reduce((s, b) => s + b.obs.filter(o => o.reg.obs_ok).length, 0);

  const marcar = async (reg: LineReg, v: boolean) => {
    setErro("");
    const e = await gravarLine(reg.produto_id, reg.cor, reg.line, planoCheck(v, nomeUsuario(user)), temporada);
    if (e) setErro(e);
  };

  return (
    <div className="mx-3 sm:mx-6 mt-3 rounded-xl border overflow-hidden no-print" style={{ borderColor: pendentes ? "#E0A800" : "var(--separator-opaque)" }}>
      <div className="px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]" style={{ background: pendentes ? "#FEF3C7" : "var(--bg-secondary)" }}>
        <span className="font-bold">{pendentes ? "⚠ " : ""}LINE</span>
        {pendentes > 0 && <span className="font-semibold text-[#8A5A00]">{pendentes} obs. a corrigir na ficha</span>}
        <span className="text-[var(--label-tertiary)]">Só para a equipe — não sai no PDF</span>
        {corrigidas > 0 && (
          <button type="button" onClick={() => setMostrarCorrigidas(v => !v)} className="ml-auto text-[var(--system-blue)] font-medium">
            {mostrarCorrigidas ? "Esconder corrigidas" : `Ver ${corrigidas} corrigida${corrigidas > 1 ? "s" : ""}`}
          </button>
        )}
      </div>
      <div className="grid sm:grid-cols-2">
        {blocos.map(b => {
          const tom = LINE_TOM[b.n];
          const visiveis = b.obs.filter(o => mostrarCorrigidas || !o.reg.obs_ok);
          return (
            <div key={b.n} className="px-4 py-3 space-y-2" style={{ background: tom.cell, borderTop: `2px solid ${tom.borda}` }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-bold" style={{ color: tom.headTx }}>LINE {b.n} · {tom.nome}</span>
                {b.ref?.status ? <LinePill status={b.ref.status} /> : <span className="text-[12px] text-[var(--label-quaternary)]">sem status</span>}
                {b.ref?.data && <span className="text-[11px] text-[var(--label-secondary)]">em {fmtDataLine(b.ref.data)}</span>}
              </div>
              {b.canceladas.length > 0 && (
                <div className="text-[12px]"><span className="font-semibold text-[#A8221D]">Cores canceladas:</span> {b.canceladas.join(", ")}</div>
              )}
              {visiveis.map(o => (
                <div key={`${o.reg.cor}`} className="flex items-start gap-2 text-[12px]">
                  <label className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold border ${podeMarcar ? "cursor-pointer" : ""}`}
                    style={o.reg.obs_ok ? { background: "#138350", borderColor: "#138350", color: "#fff" } : { background: "var(--bg-primary)", borderColor: "var(--separator-opaque)", color: "var(--label-secondary)" }}>
                    <input type="checkbox" checked={!!o.reg.obs_ok} disabled={!podeMarcar} onChange={e => marcar(o.reg, e.target.checked)} className="w-3.5 h-3.5 accent-[#138350]" />
                    Corrigido
                  </label>
                  <span className={o.reg.obs_ok ? "line-through text-[var(--label-tertiary)]" : ""}>
                    <span className="font-semibold">{o.rotulo}:</span> <span className="whitespace-pre-wrap">{o.reg.obs}</span>
                    {o.reg.obs_ok && o.reg.obs_ok_por && <span className="no-underline text-[11px]"> ({o.reg.obs_ok_por}{o.reg.obs_ok_em ? `, ${new Date(o.reg.obs_ok_em).toLocaleDateString("pt-BR")}` : ""})</span>}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {erro && <div className="px-4 py-2 text-[12px] text-[var(--system-red)]">{erro}</div>}
    </div>
  );
}
