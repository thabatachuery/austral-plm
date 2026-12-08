// LINE 1 (mostruário) e LINE 2 (produção): resultado da apresentação de Line,
// por referência (cor = "") e por cor. Tabela produto_line (migration 047).
//
// Regras combinadas com o Estilo (03/12/2026):
// - DATA é preenchida sozinha quando o status muda (editável à mão); limpar o
//   status limpa a data.
// - OBS é interna: aparece na tabela e numa faixa dentro da ficha (tela), nunca
//   no PDF. O check "corrigido na ficha" guarda quem marcou e quando.
// - Só o LINE da REFERÊNCIA mexe no Status atual: CANCELADO cancela a ref e
//   guarda o status de antes; saindo de CANCELADO, volta ao status de antes.
//   Cancelar cor não mexe no Status atual.
// - Cor cancelada no LINE some do PDF da ficha (ver semCoresCanceladas).
// - Nada disso dispara o popup de alerta de SKU liberado.
// - Por TEMPORADA (migration 049): vale na temporada em que foi preenchido.
//   temporada "" = ref normal e tudo o que foi preenchido antes da 049 — numa
//   temporada sem registro próprio, o "" ainda aparece (legado).
import { STATUS_ESTILO } from "@/lib/constants";

export type LineNum = 1 | 2;

export const LINE_OPCOES = ["OK", "CANCELADO", "STAND BY", "PENDENTE APRESENTAR"] as const;
export const LINE_CANCELADO = "CANCELADO";

// Etiqueta sólida com letra branca: o fundo das colunas já é amarelo (LINE 1)
// e verde (LINE 2), então nenhuma opção usa amarelo nem verde-claro.
export const LINE_PILL: Record<string, { bg: string; color: string }> = {
  "OK":                  { bg: "#138350", color: "#FFFFFF" },
  "CANCELADO":           { bg: "#D3342E", color: "#FFFFFF" },
  "STAND BY":            { bg: "#55555C", color: "#FFFFFF" },
  "PENDENTE APRESENTAR": { bg: "#3655EA", color: "#FFFFFF" },
};

// Cabeçalho opaco (fica fixo por cima das linhas ao rolar) e célula com tom
// leve, pra tabela continuar fácil de ler.
export const LINE_TOM: Record<LineNum, { head: string; headTx: string; cell: string; borda: string; nome: string }> = {
  1: { head: "#FBE7A1", headTx: "#6E5200", cell: "rgba(240,188,31,0.12)", borda: "#F0BC1F", nome: "Mostruário" },
  2: { head: "#CDEBDA", headTx: "#0E6A40", cell: "rgba(19,131,80,0.08)",  borda: "#138350", nome: "Produção" },
};

export type LineReg = {
  produto_id: number;
  temporada?: string;
  cor: string;
  line: LineNum;
  status: string | null;
  data: string | null;
  obs: string | null;
  obs_ok: boolean;
  obs_ok_por: string | null;
  obs_ok_em: string | null;
  status_anterior: string | null;
};

export type LineMap = Record<string, LineReg>;

export const lineKey = (produtoId: number, cor: string, line: LineNum, temporada = "") => `${produtoId}:${temporada || ""}:${cor || ""}:${line}`;
export const getLine = (map: LineMap, produtoId: number, cor: string, line: LineNum, temporada = ""): LineReg | undefined =>
  map[lineKey(produtoId, cor, line, temporada)] || (temporada ? map[lineKey(produtoId, cor, line, "")] : undefined);

/** Temporada da chave: a coleção do próprio produto (ou nenhuma) vira "". */
export const temporadaChave = (colecaoProduto: string | null | undefined, temporada: string | null | undefined) =>
  !temporada || temporada === (colecaoProduto || "") ? "" : temporada;

export const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fmtDataLine = (iso?: string | null) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/** Cores com registro próprio de LINE (cor ≠ "") de uma referência, na temporada (ou legado). */
export function coresComLine(map: LineMap, produtoId: number, temporada = ""): string[] {
  const s = new Set<string>();
  for (const r of Object.values(map)) {
    const t = r.temporada || "";
    if (r.produto_id === produtoId && r.cor && (t === temporada || t === "")) s.add(r.cor);
  }
  return Array.from(s);
}

/** Cores canceladas naquele LINE (só o que foi marcado na própria cor). */
export function coresCanceladasNoLine(map: LineMap, produtoId: number, line: LineNum, temporada = ""): string[] {
  return coresComLine(map, produtoId, temporada).filter(c => getLine(map, produtoId, c, line, temporada)?.status === LINE_CANCELADO).sort();
}

/**
 * A cor está cancelada? Vale o LINE mais recente preenchido NA COR: o LINE 2,
 * se tiver status; senão o LINE 1. Assim uma cor cancelada no mostruário que
 * voltou na produção (LINE 2 = OK) volta a sair no PDF. A REF cancelada não
 * entra aqui — a ficha inteira já sai como CANCELADO.
 */
export function corCancelada(map: LineMap, produtoId: number, cor: string, temporada = ""): boolean {
  if (!cor) return false;
  const ef = getLine(map, produtoId, cor, 2, temporada)?.status || getLine(map, produtoId, cor, 1, temporada)?.status || "";
  return ef === LINE_CANCELADO;
}

export function coresCanceladas(map: LineMap, produtoId: number, temporada = ""): string[] {
  return coresComLine(map, produtoId, temporada).filter(c => corCancelada(map, produtoId, c, temporada));
}

/**
 * O que gravar quando o status de um LINE muda, e o que acontece com o Status
 * atual da referência. Devolve o patch deste registro, um patch opcional para o
 * LINE da outra linha (herda o "status de antes" quando ela continua
 * cancelando) e o novo Status atual (undefined = não mexe).
 */
export function planoMudancaStatus(args: {
  map: LineMap; produtoId: number; cor: string; line: LineNum; novo: string; statusProduto: string; temporada?: string;
}): { patch: Partial<LineReg>; patchOutro?: Partial<LineReg>; novoStatusProduto?: string } {
  const { map, produtoId, cor, line, novo, statusProduto, temporada = "" } = args;
  const atual = getLine(map, produtoId, cor, line, temporada);
  const antes = atual?.status || "";
  const patch: Partial<LineReg> = { status: novo || null, data: novo ? hojeISO() : null };
  if (cor || antes === novo) return { patch };

  const outroN: LineNum = line === 1 ? 2 : 1;
  const outro = getLine(map, produtoId, "", outroN, temporada);
  const outroCancelando = outro?.status === LINE_CANCELADO;

  if (novo === LINE_CANCELADO) {
    if (statusProduto === STATUS_ESTILO.CANCELADO) return { patch };
    return { patch: { ...patch, status_anterior: statusProduto || null }, novoStatusProduto: STATUS_ESTILO.CANCELADO };
  }
  if (antes === LINE_CANCELADO) {
    const anterior = atual?.status_anterior || null;
    patch.status_anterior = null;
    if (outroCancelando) {
      // O outro LINE segue cancelando: a ref continua CANCELADA, e ele passa a
      // guardar o status de antes pra quando também deixar de cancelar.
      return { patch, patchOutro: !outro?.status_anterior && anterior ? { status_anterior: anterior } : undefined };
    }
    if (statusProduto === STATUS_ESTILO.CANCELADO && anterior) return { patch, novoStatusProduto: anterior };
  }
  return { patch };
}

/** Patch do texto da OBS: mudar o texto desmarca o "corrigido". */
export function planoObs(atual: LineReg | undefined, texto: string): Partial<LineReg> {
  const t = texto.trim();
  if ((atual?.obs || "") === t) return {};
  return { obs: t || null, obs_ok: false, obs_ok_por: null, obs_ok_em: null };
}

export function planoCheck(marcado: boolean, quem: string): Partial<LineReg> {
  return marcado
    ? { obs_ok: true, obs_ok_por: quem, obs_ok_em: new Date().toISOString() }
    : { obs_ok: false, obs_ok_por: null, obs_ok_em: null };
}

// ── PDF sem as cores canceladas ─────────────────────────────────────────────
// A ficha guarda tudo por posição de variante (Var 01…06): tec[i].cores[j],
// pantones.var0X, tingimento.var0X, aviamento.var0X, técnicas e simulações da
// estamparia. Tirar uma cor é tirar a coluna inteira e puxar as seguintes pra
// esquerda, em todos esses lugares ao mesmo tempo.
const VARS = ["var01", "var02", "var03", "var04", "var05", "var06"] as const;

function remapVars<T extends Record<string, any> | null | undefined>(o: T, manter: number[], vazio: any = ""): T {
  if (!o || typeof o !== "object") return o;
  const n: Record<string, any> = { ...o };
  VARS.forEach((k, i) => { n[k] = i < manter.length ? o[VARS[manter[i]]] ?? vazio : vazio; });
  return n as T;
}

export function semCoresCanceladas<P extends { tec: any[]; avi: any[]; pantones?: any; tingimento?: any; estamparia?: any }>(props: P, canceladas: string[]): P {
  if (!canceladas.length) return props;
  const cores0: string[] = props.tec?.[0]?.cores || [];
  const fora = new Set(cores0.map((c, i) => (c && canceladas.includes(c) ? i : -1)).filter(i => i >= 0));
  if (!fora.size) return props;
  const manter = [0, 1, 2, 3, 4, 5].filter(i => !fora.has(i));
  const remapLista = (l: any[] = []) => manter.map(i => l[i] ?? "").concat(Array(6 - manter.length).fill(""));

  const tec = props.tec.map((t: any) => ({ ...t, cores: remapLista(t.cores || []), ...(t.pantones ? { pantones: remapVars(t.pantones, manter) } : {}) }));
  const avi = props.avi.map((a: any) => remapVars(a, manter));
  const pantones = props.pantones ? {
    ...remapVars(props.pantones, manter),
    ...(props.pantones.porTecido ? { porTecido: props.pantones.porTecido.map((p: any) => remapVars(p, manter)) } : {}),
  } : props.pantones;
  const tingimento = remapVars(props.tingimento, manter);
  const est = props.estamparia;
  const estamparia = est ? {
    ...est,
    tecnicas: (est.tecnicas || []).map((t: any) => remapVars(t, manter)),
    simulacoes: remapVars(est.simulacoes || {}, manter, { nome: "", imgSim: "", imgFoto: "", status: "" }),
    numVariantes: est.numVariantes ? Math.max(1, est.numVariantes - Array.from(fora).filter(i => i < est.numVariantes).length) : est.numVariantes,
  } : est;
  return { ...props, tec, avi, pantones, tingimento, estamparia };
}
