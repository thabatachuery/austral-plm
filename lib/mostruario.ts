// Mostruário por cor: para cada variante (cor do Tec.01), se vamos PEDIR
// mostruário novo ou USAR o mostruário ANTIGO. Tabela produto_mostruario
// (migration 048). Marca na ficha ou nas Variantes (ida e volta); o total da
// referência é calculado:
//   todas ANTIGO  → USAR MOSTRUÁRIO ANTIGO
//   todas PEDIR   → PEDIR MOSTRUÁRIO
//   todas BANDEIRA → USAR BANDEIRA DE COR
//   pedir + outra → COMPRAR MOSTRUÁRIO PARCIAL
//   antigo + bandeira (sem pedir) → USAR ANTIGO + BANDEIRA DE COR
// Cor cancelada no LINE não conta (nem sai no PDF).
// Clássico: a decisão é por temporada (a ficha daquela temporada).

export type MostAcao = "PEDIR" | "ANTIGO" | "BANDEIRA";
export type MostResumoTipo = MostAcao | "PARCIAL" | "MISTO";
export const MOST_ACOES: MostAcao[] = ["PEDIR", "ANTIGO", "BANDEIRA"];

export const MOST_ROTULO: Record<MostAcao, string> = {
  PEDIR: "PEDIR MOSTRUÁRIO",
  ANTIGO: "USAR MOSTRUÁRIO ANTIGO",
  BANDEIRA: "USAR BANDEIRA DE COR",
};
export const MOST_CURTO: Record<MostAcao, string> = { PEDIR: "Pedir", ANTIGO: "Usar antigo", BANDEIRA: "Usar bandeira de cor" };
export const MOST_RESUMO: Record<MostResumoTipo, string> = {
  PEDIR: "PEDIR MOSTRUÁRIO",
  ANTIGO: "USAR MOSTRUÁRIO ANTIGO",
  BANDEIRA: "USAR BANDEIRA DE COR",
  PARCIAL: "COMPRAR MOSTRUÁRIO PARCIAL",
  MISTO: "USAR ANTIGO + BANDEIRA DE COR",
};
// Cores sólidas e fortes: é aviso que precisa ser visto (tela e papel).
export const MOST_TOM: Record<MostResumoTipo, { bg: string; color: string; claro: string }> = {
  PEDIR:   { bg: "#3655EA", color: "#FFFFFF", claro: "#E0E7FF" },
  ANTIGO:  { bg: "#F2600C", color: "#FFFFFF", claro: "#FFE8D6" },
  PARCIAL: { bg: "#7C2EAA", color: "#FFFFFF", claro: "#F3E8FF" },
  BANDEIRA: { bg: "#0F8A5F", color: "#FFFFFF", claro: "#D9F5E8" },
  MISTO:   { bg: "#A0522D", color: "#FFFFFF", claro: "#F7E6DA" },
};
/** Rótulo (select/filtro/exportação) → ação. */
export const MOST_POR_ROTULO: Record<string, MostAcao> = { [MOST_ROTULO.PEDIR]: "PEDIR", [MOST_ROTULO.ANTIGO]: "ANTIGO", [MOST_ROTULO.BANDEIRA]: "BANDEIRA" };

export type MostReg = {
  produto_id: number;
  temporada: string;
  cor: string;
  acao: MostAcao | null;
  atualizado_por: string | null;
  atualizado_em: string | null;
};
export type MostMap = Record<string, MostReg>;

export const mostKey = (produtoId: number, temporada: string | null | undefined, cor: string) => `${produtoId}|${temporada || ""}|${cor}`;

/** A decisão de uma cor, só na temporada pedida ("" = coleção do próprio produto). */
export function getMost(map: MostMap, produtoId: number, temporada: string | null | undefined, cor: string): MostAcao | null {
  if (!cor || cor === "—") return null;
  return map[mostKey(produtoId, temporada || "", cor)]?.acao ?? null;
}

export type MostResumo = { tipo: MostResumoTipo | null; texto: string; pedir: number; antigo: number; bandeira: number; sem: number; total: number };

/** Total da referência a partir das decisões das cores (sem as canceladas). */
export function resumoMostruario(acoes: (MostAcao | null)[]): MostResumo {
  const pedir = acoes.filter(a => a === "PEDIR").length;
  const antigo = acoes.filter(a => a === "ANTIGO").length;
  const bandeira = acoes.filter(a => a === "BANDEIRA").length;
  const sem = acoes.length - pedir - antigo - bandeira;
  const tipo: MostResumoTipo | null =
    pedir && (antigo || bandeira) ? "PARCIAL"
    : pedir ? "PEDIR"
    : antigo && bandeira ? "MISTO"
    : antigo ? "ANTIGO"
    : bandeira ? "BANDEIRA"
    : null;
  return { tipo, texto: tipo ? MOST_RESUMO[tipo] : "", pedir, antigo, bandeira, sem, total: acoes.length };
}

export type CorTemporada = { cor: string; temporada: string };

/** Resumo de uma lista de cores (já sem as canceladas). */
export function resumoDasCores(map: MostMap, produtoId: number, cores: CorTemporada[]): MostResumo {
  return resumoMostruario(cores.map(c => getMost(map, produtoId, c.temporada, c.cor)));
}

/** O que vai para o PDF / ficha: total + decisão de cada cor. */
export type MostruarioFicha = { resumo: MostResumo; porCor: Record<string, MostAcao | null> };

export function mostruarioDaFicha(map: MostMap, produtoId: number | undefined, temporada: string | null | undefined, cores: string[], canceladas: string[] = []): MostruarioFicha | null {
  if (!produtoId) return null;
  const vivas = cores.filter(c => c && !canceladas.includes(c));
  if (!vivas.length) return null;
  const porCor: Record<string, MostAcao | null> = {};
  vivas.forEach(c => { porCor[c] = getMost(map, produtoId, temporada, c); });
  return { resumo: resumoMostruario(vivas.map(c => porCor[c])), porCor };
}

/** Texto da contagem, ex.: "2 pedir · 1 antigo · 1 sem marcar". */
export function contagemMost(r: MostResumo): string {
  const p: string[] = [];
  if (r.pedir) p.push(`${r.pedir} pedir`);
  if (r.antigo) p.push(`${r.antigo} antigo`);
  if (r.bandeira) p.push(`${r.bandeira} bandeira`);
  if (r.sem) p.push(`${r.sem} sem marcar`);
  return p.join(" · ");
}
