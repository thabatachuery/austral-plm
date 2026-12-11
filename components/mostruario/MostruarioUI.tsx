"use client";
// Peças de tela do mostruário por cor (regras em lib/mostruario.ts):
// a etiqueta do total da referência, o "check" pedir / usar antigo de cada
// cor e o quadro em destaque dentro da ficha.
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { MOST_ACOES, MOST_CURTO, MOST_ROTULO, MOST_TOM, contagemMost, getMost, resumoMostruario, type MostAcao, type MostMap, type MostResumo } from "@/lib/mostruario";
import { gravarMostruario } from "@/lib/mostruario-store";

export function MostResumoPill({ resumo, comContagem = false }: { resumo: MostResumo; comContagem?: boolean }) {
  if (!resumo.total) return <span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>;
  const tom = resumo.tipo ? MOST_TOM[resumo.tipo] : null;
  const cont = contagemMost(resumo);
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap" title={cont}>
      {tom
        ? <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap" style={{ background: tom.bg, color: tom.color }}>{resumo.texto}</span>
        : <span className="text-[12px] text-[var(--label-tertiary)] px-1">não definido</span>}
      {resumo.sem > 0 && resumo.tipo && <span className="text-[11px] font-semibold text-[#8A5A00] whitespace-nowrap">{resumo.sem} sem marcar</span>}
      {comContagem && (resumo.tipo === "PARCIAL" || resumo.tipo === "MISTO") && <span className="text-[11px] text-[var(--label-secondary)] whitespace-nowrap">{cont}</span>}
    </span>
  );
}

/** Os botões da cor: Pedir | Usar antigo | Usar bandeira de cor. Clicar no marcado limpa. */
export function MostToggle({ valor, onChange, disabled = false, pequeno = false }: { valor: MostAcao | null; onChange: (v: MostAcao | null) => void; disabled?: boolean; pequeno?: boolean }) {
  const opcoes = MOST_ACOES;
  return (
    <span className="inline-flex rounded-lg border border-[var(--separator-opaque)] overflow-hidden" role="group" aria-label="Mostruário">
      {opcoes.map((o, i) => {
        const on = valor === o;
        const tom = MOST_TOM[o];
        return (
          <button
            key={o}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? null : o)}
            title={on ? `${MOST_ROTULO[o]} — clique para desmarcar` : MOST_ROTULO[o]}
            className={`inline-flex items-center gap-1 whitespace-nowrap font-semibold transition-colors ${pequeno ? "text-[11px] px-2 py-0.5" : "text-[12px] px-2.5 py-1"} ${disabled ? "cursor-default" : "cursor-pointer"}`}
            style={{
              background: on ? tom.bg : "var(--bg-primary)",
              color: on ? tom.color : disabled ? "var(--label-quaternary)" : "var(--label-secondary)",
              borderLeft: i ? "1px solid var(--separator-opaque)" : undefined,
            }}
          >
            <span aria-hidden>{on ? "☑" : "☐"}</span>{MOST_CURTO[o]}
          </button>
        );
      })}
    </span>
  );
}

/**
 * Quadro em destaque na ficha (tela): o total da referência e o check de cada
 * cor do Tec.01. Grava na hora, no mesmo lugar que as Variantes.
 */
export function MostruarioFichaBox({ produtoId, temporada, cores, canceladas, mapa, podeEditar }: {
  produtoId: number; temporada: string | null; cores: string[]; canceladas: string[]; mapa: MostMap; podeEditar: boolean;
}) {
  const { user } = useAuth();
  const [erro, setErro] = useState("");
  const vivas = cores.filter(c => c && !canceladas.includes(c));
  if (!vivas.length) return null;
  const resumo = resumoMostruario(vivas.map(c => getMost(mapa, produtoId, temporada, c)));
  const tom = resumo.tipo ? MOST_TOM[resumo.tipo] : null;

  const marcar = async (cs: string[], acao: MostAcao | null) => {
    setErro("");
    const e = await gravarMostruario(cs.map(cor => ({ produtoId, temporada, cor })), acao, nomeUsuario(user));
    if (e) setErro(e);
  };

  return (
    <div className="rounded-xl border-2 px-4 py-3" style={{ borderColor: tom?.bg || "#E0A800", background: tom?.claro || "#FEF3C7" }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: tom?.bg || "#8A5A00" }}>Mostruário</div>
        {resumo.tipo
          ? <span className="inline-flex items-center px-3 py-1 rounded-full text-[13px] font-extrabold" style={{ background: tom!.bg, color: tom!.color }}>{resumo.texto}</span>
          : <span className="text-[13px] font-bold text-[#8A5A00]">⚠ Marque em cada cor: pedir mostruário, usar o antigo ou usar bandeira de cor</span>}
        {resumo.tipo && resumo.sem > 0 && <span className="text-[12px] font-semibold text-[#8A5A00]">⚠ {resumo.sem} cor{resumo.sem > 1 ? "es" : ""} sem marcar</span>}
        {podeEditar && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[var(--label-secondary)]">
            Todas:
            <button type="button" onClick={() => marcar(vivas, "PEDIR")} className="font-semibold text-[var(--system-blue)]">pedir</button>·
            <button type="button" onClick={() => marcar(vivas, "ANTIGO")} className="font-semibold text-[var(--system-blue)]">usar antigo</button>·
            <button type="button" onClick={() => marcar(vivas, "BANDEIRA")} className="font-semibold text-[var(--system-blue)]">usar bandeira de cor</button>
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        {vivas.map(c => (
          <div key={c} className="inline-flex items-center gap-2">
            <span className="text-[12px] font-bold text-[var(--label-primary)]">{c}</span>
            <MostToggle valor={getMost(mapa, produtoId, temporada, c)} onChange={v => marcar([c], v)} disabled={!podeEditar} pequeno />
          </div>
        ))}
      </div>
      {canceladas.some(c => cores.includes(c)) && <div className="mt-1.5 text-[11px] text-[var(--label-tertiary)]">Cores canceladas no LINE não entram no mostruário.</div>}
      {erro && <div className="mt-1.5 text-[12px] text-[var(--system-red)]">{erro}</div>}
    </div>
  );
}
