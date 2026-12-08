// Mostruário por cor: para cada variante (cor do Tec.01), se vamos PEDIR
// mostruário novo ou USAR o mostruário ANTIGO. Tabela produto_mostruario
// (migration 048). Marca na ficha ou nas Variantes (ida e volta); o total da
// referência é calculado:
//   todas ANTIGO  → USAR MOSTRUÁRIO ANTIGO
//   todas PEDIR   → PEDIR MOSTRUÁRIO
//   misturado     → COMPRAR MOSTRUÁRIO PARCIAL
// Cor cancelada no LINE não conta (nem sai no PDF).
// Clássico: a decisão é por temporada (a ficha daquela temporada).

export type MostAcao = "PEDIR" | "ANTIGO";
export type MostResumoTipo = MostAcao | "PARCIAL";

export const MOST_ROTULO: Record<MostAcao, string> = {
  PEDIR: "PEDIR MOSTRUÁRIO",
  ANTIGO: "USAR MOSTRUÁRIO ANTIGO",
};
export const MOST_CURTO: Record<MostAcao, string> = { PEDIR: "Pedir", ANTIGO: "Usar antigo" };
export const MOST_RESUMO: Record<MostResumoTipo, string> = {
  PEDIR: "PEDIR MOSTRUÁRIO",
  ANTIGO: "USAR MOSTRUÁRIO ANTIGO",
  PARCIAL: "COMPRAR MOSTRUÁRIO PARCIAL",
};
// Cores sólidas e fortes: é aviso que precisa ser visto (tela e papel).
export const MOST_TOM: Record<MostResumoTipo, { bg: string; color: string; claro: string }> = {
  PEDIR:   { bg: "#C2410C", color: "#FFFFFF", claro: "#FFEDD5" },
  ANTIGO:  { bg: "#3655EA", color: "#FFFFFF", claro: "#E0E7FF" },
  PARCIAL: { bg: "#7C2EAA", color: "#FFFFFF", claro: "#F3E8FF" },
};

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

/**
 * A decisão de uma cor. Procura na temporada pedida; se não houver, tenta a
 * outra forma da mesma ref — a ref que virou clássico (estava sem temporada)
 * ou deixou de ser (estava com temporada) não perde o que foi marcado.
 */
export function getMost(map: MostMap, produtoId: number, temporada: string | null | undefined, cor: string): MostAcao | null {
  if (!cor || cor === "—") return null;
  const t = temporada || "";
  const exato = map[mostKey(produtoId, t, cor)];
  if (exato) return exato.acao;
  if (t) return map[mostKey(produtoId, "", cor)]?.acao ?? null;
  for (const r of Object.values(map)) if (r.produto_id === produtoId && r.cor === cor && r.acao) return r.acao;
  return null;
}

export type MostResumo = { tipo: MostResumoTipo | null; texto: string; pedir: number; antigo: number; sem: number; total: number };

/** Total da referência a partir das decisões das cores (sem as canceladas). */
export function resumoMostruario(acoes: (MostAcao | null)[]): MostResumo {
  const pedir = acoes.filter(a => a === "PEDIR").length;
  const antigo = acoes.filter(a => a === "ANTIGO").length;
  const sem = acoes.length - pedir - antigo;
  const tipo: MostResumoTipo | null = pedir && antigo ? "PARCIAL" : pedir ? "PEDIR" : antigo ? "ANTIGO" : null;
  return { tipo, texto: tipo ? MOST_RESUMO[tipo] : "", pedir, antigo, sem, total: acoes.length };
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
  if (r.sem) p.push(`${r.sem} sem marcar`);
  return p.join(" · ");
}
