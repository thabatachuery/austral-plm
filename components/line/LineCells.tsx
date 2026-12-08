"use client";
// Células das colunas LINE 1 / LINE 2, usadas no Desenvolvimento (cor = "")
// e nas Variantes (cor preenchida). Regras em lib/line.ts.
import { useState } from "react";
import InlineCell from "@/components/ui/InlineCell";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { LINE_OPCOES, LINE_PILL, LINE_TOM, fmtDataLine, planoCheck, planoObs, type LineNum, type LineReg } from "@/lib/line";
import { gravarLine, mudarStatusLine } from "@/lib/line-store";

export const LINE_COLS: { key: string; label: string; width: number; line: LineNum; campo: "status" | "data" | "obs" }[] = [
  { key: "line1_status", label: "LINE 1",       width: 190, line: 1, campo: "status" },
  { key: "line1_data",   label: "Data LINE 1",  width: 110, line: 1, campo: "data" },
  { key: "line1_obs",    label: "Obs. LINE 1",  width: 220, line: 1, campo: "obs" },
  { key: "line2_status", label: "LINE 2",       width: 190, line: 2, campo: "status" },
  { key: "line2_data",   label: "Data LINE 2",  width: 110, line: 2, campo: "data" },
  { key: "line2_obs",    label: "Obs. LINE 2",  width: 220, line: 2, campo: "obs" },
];

export const thLineStyle = (line: LineNum, width: number, primeira = false): React.CSSProperties => ({
  width, minWidth: width, background: LINE_TOM[line].head, color: LINE_TOM[line].headTx,
  ...(primeira ? { borderLeft: `2px solid ${LINE_TOM[line].borda}` } : {}),
});
export const tdLineStyle = (line: LineNum, width: number, primeira = false): React.CSSProperties => ({
  width, minWidth: width, background: LINE_TOM[line].cell,
  ...(primeira ? { borderLeft: `2px solid ${LINE_TOM[line].borda}` } : {}),
});

export function LinePill({ status, herdado = false }: { status: string; herdado?: boolean }) {
  const st = LINE_PILL[status];
  return (
    <span
      className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap"
      style={herdado
        ? { background: "transparent", color: st?.bg || "var(--label-tertiary)", border: `1px dashed ${st?.bg || "var(--separator-opaque)"}` }
        : st ? { background: st.bg, color: st.color } : { background: "rgba(142,142,147,0.12)", color: "var(--label-tertiary)" }}
      title={herdado ? "Sem LINE próprio — segue o da referência" : undefined}
    >
      {status}
    </span>
  );
}

type Base = { produtoId: number; cor: string; line: LineNum; reg?: LineReg; canEdit: boolean; temporada?: string };

export function LineStatusCell({ produtoId, cor, line, reg, canEdit, temporada = "", statusProduto = "", herdado, extra, onStatusProduto, onErro }: Base & {
  statusProduto?: string; herdado?: string; extra?: React.ReactNode;
  onStatusProduto?: (novo: string) => void; onErro?: (msg: string) => void;
}) {
  const v = reg?.status || "";
  const pill = v
    ? <span className="inline-flex items-center gap-1.5 flex-wrap"><LinePill status={v} />{extra}</span>
    : herdado
      ? <span className="inline-flex items-center gap-1.5 flex-wrap"><LinePill status={herdado} herdado />{extra}</span>
      : <span className="inline-flex items-center gap-1.5"><span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>{extra}</span>;
  if (!canEdit) return <div className="px-1 py-0.5">{pill}</div>;
  return (
    <InlineCell value={v} type="select" options={[...LINE_OPCOES]} displayEl={pill} onChange={async nv => {
      const r = await mudarStatusLine({ produtoId, cor, line, novo: String(nv || ""), statusProduto, temporada });
      if (r.erro) onErro?.(r.erro);
      if (r.novoStatusProduto !== undefined) onStatusProduto?.(r.novoStatusProduto);
    }} />
  );
}

export function LineDataCell({ produtoId, cor, line, reg, canEdit, temporada = "", onErro }: Base & { onErro?: (msg: string) => void }) {
  const v = reg?.data || "";
  if (!canEdit) return <span className={`text-[13px] px-2.5 py-1.5 block tabnum ${v ? "" : "text-[var(--label-quaternary)]"}`}>{v ? fmtDataLine(v) : "—"}</span>;
  return <InlineCell value={v} type="date" onChange={async nv => {
    const err = await gravarLine(produtoId, cor, line, { data: nv ? String(nv) : null }, temporada);
    if (err) onErro?.(err);
  }} />;
}

export function LineObsCell({ produtoId, cor, line, reg, canEdit, temporada = "", titulo, onErro }: Base & { titulo: string; onErro?: (msg: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const texto = reg?.obs || "";
  const ok = !!reg?.obs_ok;
  return (
    <>
      <button
        type="button"
        onClick={() => (canEdit || texto) && setAberto(true)}
        className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-[rgba(0,0,0,0.04)] flex items-center gap-1.5 min-h-[30px]"
        title={texto ? `${texto}${ok ? `\n✓ Corrigido na ficha${reg?.obs_ok_por ? ` — ${reg.obs_ok_por}` : ""}` : "\nAinda não corrigido na ficha"}` : canEdit ? "Clique para escrever" : undefined}
      >
        {texto ? (
          <>
            <span aria-label={ok ? "Corrigido na ficha" : "Não corrigido"} className="shrink-0 w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold" style={ok ? { background: "#138350", color: "#fff" } : { border: "1.5px solid #D3342E", color: "#D3342E" }}>{ok ? "✓" : "!"}</span>
            <span className={`text-[13px] truncate ${ok ? "line-through text-[var(--label-tertiary)]" : ""}`}>{texto}</span>
          </>
        ) : <span className="text-[13px] text-[var(--label-quaternary)]">—</span>}
      </button>
      {aberto && <ObsDialog titulo={titulo} line={line} reg={reg} canEdit={canEdit} onClose={() => setAberto(false)}
        onSalvar={async (t, marcado, quem) => {
          let patch = planoObs(reg, t);
          const okAtual = "obs_ok" in patch ? false : !!reg?.obs_ok;
          if (marcado !== okAtual && (t.trim() || reg?.obs)) patch = { ...patch, ...planoCheck(marcado, quem) };
          const err = await gravarLine(produtoId, cor, line, patch, temporada);
          if (err) onErro?.(err);
        }} />}
    </>
  );
}

export function ObsDialog({ titulo, line, reg, canEdit, onClose, onSalvar }: {
  titulo: string; line: LineNum; reg?: LineReg; canEdit: boolean; onClose: () => void;
  onSalvar: (texto: string, marcado: boolean, quem: string) => Promise<void>;
}) {
  const { user } = useAuth();
  const [texto, setTexto] = useState(reg?.obs || "");
  const [marcado, setMarcado] = useState(!!reg?.obs_ok);
  const [salvando, setSalvando] = useState(false);
  const mudouTexto = texto.trim() !== (reg?.obs || "");
  const tom = LINE_TOM[line];
  const salvar = async () => {
    setSalvando(true);
    // Texto novo vale como observação nova: o check só fica se for marcado agora.
    await onSalvar(texto, mudouTexto && !!reg?.obs_ok && marcado ? false : marcado, nomeUsuario(user));
    setSalvando(false);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[4px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="bg-[var(--bg-primary)] rounded-2xl w-full max-w-[460px] shadow-[0_24px_80px_rgba(0,0,0,0.25)] overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3" style={{ background: tom.head, color: tom.headTx }}>
          <div className="text-[14px] font-bold">Obs. LINE {line} <span className="font-medium opacity-80">· {tom.nome}</span></div>
          <div className="text-[12px] opacity-80">{titulo}</div>
        </div>
        <div className="px-5 py-4 space-y-3">
          <textarea
            autoFocus={canEdit}
            readOnly={!canEdit}
            value={texto}
            onChange={e => setTexto(e.target.value)}
            rows={5}
            placeholder="O que precisa ser corrigido na ficha…"
            className="apple-input w-full text-[13px] resize-y"
          />
          <label className={`flex items-center gap-2 text-[13px] ${canEdit && texto.trim() ? "cursor-pointer" : "opacity-50"}`}>
            <input type="checkbox" disabled={!canEdit || !texto.trim()} checked={marcado && !!texto.trim()} onChange={e => setMarcado(e.target.checked)} className="w-4 h-4 accent-[#138350]" />
            Corrigido na ficha
          </label>
          {reg?.obs_ok && reg.obs_ok_por && !mudouTexto && (
            <div className="text-[11px] text-[var(--label-tertiary)]">Marcado por {reg.obs_ok_por}{reg.obs_ok_em ? ` em ${new Date(reg.obs_ok_em).toLocaleDateString("pt-BR")}` : ""}</div>
          )}
          <div className="text-[11px] text-[var(--label-tertiary)]">Só para a equipe: aparece na ficha (tela) e nunca sai no PDF.</div>
        </div>
        <div className="px-5 pb-4 flex gap-2.5 justify-end">
          <button onClick={onClose} className="apple-btn-secondary">{canEdit ? "Cancelar" : "Fechar"}</button>
          {canEdit && <button onClick={salvar} disabled={salvando} className="apple-btn-primary disabled:opacity-40">{salvando ? "Salvando…" : "Salvar"}</button>}
        </div>
      </div>
    </div>
  );
}
