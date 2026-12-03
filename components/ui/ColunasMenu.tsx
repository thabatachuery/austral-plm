"use client";
// Botão "Colunas" das tabelas do PLM: liga/desliga colunas e lembra a escolha
// por tela (localStorage). Mesmo visual do menu do Desenvolvimento.
//
// Uso:
//   const col = useColunas("plm_cols_explosao", [{ key: "ref", label: "Ref." }, …], ["ref"]);
//   {col.menu}                       ← junto dos botões Filtros/Exportar
//   {col.visivel("ref") && <th>…}    ← em cada th/td
import { useEffect, useRef, useState } from "react";

export type ColunaDef = { key: string; label: string };

function ler(chave: string): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try { const v = JSON.parse(localStorage.getItem(chave) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

export function useColunas(storageKey: string, colunas: ColunaDef[], fixas: string[] = [], ocultasPadrao: string[] = []) {
  const [estado, setEstado] = useState<Record<string, boolean>>(() => ler(storageKey));
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(estado)); } catch {} }, [estado, storageKey]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("touchstart", fora);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("touchstart", fora); };
  }, [aberto]);

  const visivel = (key: string) => {
    if (fixas.includes(key)) return true;
    if (estado[key] === undefined) return !ocultasPadrao.includes(key);
    return estado[key] !== false;
  };
  const alternaveis = colunas.filter(c => !fixas.includes(c.key));
  const ocultas = alternaveis.filter(c => !visivel(c.key)).length;
  const ativo = aberto || ocultas > 0;

  const menu = (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setAberto(v => !v)}
        className={`apple-input flex items-center gap-2 cursor-pointer transition-all ${ativo ? "!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold" : ""}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
        Colunas{ocultas > 0 && <span className="bg-[var(--system-blue)] text-white text-[10px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center">{ocultas}</span>}
      </button>
      {aberto && (
        <div className="absolute top-full right-0 sm:left-0 sm:right-auto mt-1 z-50 apple-card p-3 shadow-xl" style={{ minWidth: 260, maxHeight: 380, overflowY: "auto" }}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Mostrar colunas</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEstado(Object.fromEntries(alternaveis.map(c => [c.key, true])))} className="text-[11px] text-[var(--system-blue)] font-medium">Todas</button>
              <span className="text-[var(--separator)]">·</span>
              <button type="button" onClick={() => setEstado(Object.fromEntries(alternaveis.map(c => [c.key, false])))} className="text-[11px] text-[var(--label-tertiary)] font-medium">Nenhuma</button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            {colunas.filter(c => fixas.includes(c.key)).map(c => (
              <label key={c.key} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-secondary)] cursor-not-allowed opacity-60 select-none">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
                <span className="text-[12px] text-[var(--label-secondary)]">{c.label}</span>
                <span className="ml-auto text-[10px] text-[var(--label-quaternary)]">sempre visível</span>
              </label>
            ))}
            {alternaveis.map(c => (
              <label key={c.key} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-secondary)] cursor-pointer select-none">
                <input type="checkbox" checked={visivel(c.key)} onChange={() => setEstado(p => ({ ...p, [c.key]: !visivel(c.key) }))} className="w-3.5 h-3.5 accent-[var(--system-blue)]" />
                <span className="text-[12px] text-[var(--label-primary)]">{c.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return { visivel, menu, ocultas };
}
