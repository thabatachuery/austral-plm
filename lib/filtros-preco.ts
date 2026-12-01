// Colunas e filtros de preço/custo — usados em Preços (DevTable de compras)
// e nas Etiquetas Line, para as duas filtrarem do mesmo jeito.
import { STATUS_COMPRAS_OPTS } from "@/lib/constants";

export const STATUS_PRECO_OPTS = ["SEM CUSTO","CUSTO COL. ANTIGA - REVER","CUSTO SOLICITADO","EM NEGOCIAÇÃO","CUSTO FECHADO"];

// Cores do status de preço — as mesmas em Preços e na etiqueta.
export const STATUS_PRECO_STYLE: Record<string, { bg: string; color: string }> = {
  "SEM CUSTO":                 { bg: "#F3EFEA", color: "#5A554E" },
  "CUSTO COL. ANTIGA - REVER": { bg: "#FDF3D0", color: "#7A5A00" },
  "CUSTO SOLICITADO":          { bg: "#FDEBDD", color: "#8A3A08" },
  "EM NEGOCIAÇÃO":             { bg: "rgba(0,122,255,0.12)", color: "#0058B8" },
  "CUSTO FECHADO":             { bg: "#E2F2E9", color: "#0E6A40" },
};

export const PRICE_COLS = [
  { key: "custo_inicial",   label: "Custo inicial",    width: 115, computed: false },
  { key: "markup_inicial",  label: "Markup inicial",   width: 115, computed: false },
  { key: "_varejo_ini",     label: "$ Varejo inicial", width: 125, computed: true  },
  { key: "preco_target",    label: "$ Target",         width: 105, computed: false },
  { key: "_markup_target",  label: "Markup target",    width: 115, computed: true  },
  { key: "custo_final",     label: "Custo final",      width: 105, computed: false },
  { key: "_markup_final",   label: "Markup final",     width: 110, computed: true  },
  { key: "varejo_final",    label: "$ Varejo final",   width: 120, computed: false },
];

export function getPriceVal(key: string, row: any): number | null {
  const n = (k: string) => { const v = parseFloat(row[k]); return isNaN(v) || row[k] == null ? null : v; };
  if (key === "_varejo_ini")    { const c = n("custo_inicial"),  m = n("markup_inicial"); return c !== null && m !== null ? c * m : null; }
  if (key === "_markup_target") { const t = n("preco_target"),   c = n("custo_inicial");  return t !== null && c !== null && c > 0 ? t / c : null; }
  if (key === "_markup_final")  { const v = n("varejo_final"),   c = n("custo_final");    return v !== null && c !== null && c > 0 ? v / c : null; }
  return n(key);
}

// Status (com opção "(vazio)") e colunas de preço como "Preenchido" / "Vazio"
// — pra achar o que ainda falta precificar.
export const VAZIO = "(vazio)";
export const PREENCHIDO = "Preenchido";
export const VAZIA = "Vazio";
const PRICE_KEYS = new Set(PRICE_COLS.map(c => c.key));

export function casaFiltro(row: any, k: string, v: string[]): boolean {
  if (PRICE_KEYS.has(k)) {
    const tem = getPriceVal(k, row) !== null;
    return (tem && v.includes(PREENCHIDO)) || (!tem && v.includes(VAZIA));
  }
  const val = row[k];
  if (val == null || String(val).trim() === "") return v.includes(VAZIO);
  return v.includes(val);
}

/** Filtros de custo: os dois status + cada coluna de preço (Preenchido/Vazio). */
export function filtrosDeCusto(rows: any[]): { key: string; label: string; options: string[] }[] {
  const uv = (k: string) => Array.from(new Set(rows.map(r => r[k]).filter(Boolean))) as string[];
  const status = [
    { key: "status_preco",   label: "Status Preço",   opts: STATUS_PRECO_OPTS },
    { key: "status_compras", label: "Status Compras", opts: STATUS_COMPRAS_OPTS as string[] },
  ];
  return [
    ...status.map(s => ({ key: s.key, label: s.label, options: [...s.opts, ...uv(s.key).filter(o => !s.opts.includes(o)), VAZIO] })),
    ...PRICE_COLS.map(pc => ({ key: pc.key, label: pc.label, options: [PREENCHIDO, VAZIA] })),
  ];
}
