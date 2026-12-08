// Kanban de etapas (aba "Kanban de Fluxo"): cada ref é um card que anda por
// 20 etapas, de Desenvolvimento a Produção liberada.
//
// A etapa atual mora em controle_fluxo (etapa, ciclo, etapa_desde, fluxo_meta)
// e cada movimento vira uma linha em fluxo_eventos. Mover o card também
// preenche as datas que a tabela do Controle de Fluxo já tinha (entrega do
// piloto, prova, entrega do mostruário...), então kanban e tabela são o mesmo
// dado — ninguém precisa digitar data duas vezes.
//
// Este arquivo é isomórfico: as regras e a gravação recebem o cliente do
// Supabase por parâmetro, para rodar no navegador (lib/db.ts) e na rotina
// diária do servidor (app/api/cron/fluxo).

import type { SupabaseClient } from "@supabase/supabase-js";
import { ehDiaUtil } from "./feriados";

export type Area = "E" | "C" | "EC";
export type Pergunta = "prevPiloto" | "prevMost" | "cores" | "preprod";
export type Etapa = { n: number; t: string; a: Area; auto?: string; ask?: Pergunta };

export const ETAPAS: Etapa[] = [
  { n: 1,  t: "DESENVOLVIMENTO", a: "E", auto: "Toda ref nova começa aqui" },
  { n: 2,  t: "DESENVOLVIMENTO ENVIADO / AGUARDANDO PILOTO", a: "E", ask: "prevPiloto" },
  { n: 3,  t: "PILOTO RECEBIDA", a: "E" },
  { n: 4,  t: "PILOTO EM PROVA", a: "E", auto: "Da ficha: quando a data de prova do piloto é preenchida" },
  { n: 5,  t: "LAUDO MOST. ENVIADO AO FORNECEDOR", a: "E" },
  { n: 6,  t: "FICHA ENTREGUE P/ COMPRAS", a: "E" },
  { n: 7,  t: "CADASTRO NO LINX OK", a: "C", auto: "Do Linx: quando a ref aparece cadastrada" },
  { n: 8,  t: "PEDIDO EMITIDO / AGUARDANDO MOSTRUÁRIO", a: "C", ask: "prevMost" },
  { n: 9,  t: "MOSTRUÁRIO ENTREGUE", a: "E", ask: "cores" },
  { n: 10, t: "PROVA DE PRODUÇÃO", a: "E", auto: "Da ficha: prova do tipo PRODUÇÃO com data" },
  { n: 11, t: "PRODUÇÃO REPILOTANDO", a: "E", auto: "Da ficha: prova de produção reprovada" },
  { n: 12, t: "PRODUÇÃO APROVADA", a: "E", auto: "Da ficha: prova de produção liberada" },
  { n: 13, t: "LAUDO DE PRODUÇÃO ENVIADO AO FORNECEDOR", a: "E" },
  { n: 14, t: "FICHA PRODUÇÃO ENTREGUE P/ COMPRAS", a: "E" },
  { n: 15, t: "CADASTRO LINX CORRIGIDO", a: "C" },
  { n: 16, t: "COMPRA DEFINIDA", a: "C" },
  { n: 17, t: "PEDIDO EMITIDO", a: "C", auto: "Do Linx: quando aparece um pedido novo da ref" },
  { n: 18, t: "EXPLOSÃO DE AVIAMENTOS", a: "C", auto: "Quando a ref entra numa explosão de produção exportada" },
  { n: 19, t: "PRÉ-PRODUÇÃO", a: "C", ask: "preprod" },
  { n: 20, t: "PRODUÇÃO LIBERADA", a: "EC" },
];
export const TOTAL_ETAPAS = ETAPAS.length;

// Ref cancelada sai do fluxo: não aparece no quadro, no resumo nem nas regras
// automáticas. Volta sozinha se o status deixar de ser cancelado.
export const refCancelada = (status?: string | null) =>
  String(status || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim().startsWith("CANCEL");
export const etapaInfo = (n: number) => ETAPAS[Math.min(Math.max(n, 1), TOTAL_ETAPAS) - 1];
export const AREA_NOME: Record<Area, string> = { E: "Estilo", C: "Compras", EC: "Estilo / Compras" };

export type FluxoMeta = {
  prevPiloto?: string;          // previsão de entrega do piloto (etapa 2)
  prevMost?: string;            // previsão de entrega do mostruário (etapa 8)
  coresEntregues?: string[];    // cores do mostruário que chegaram (etapa 9)
  preEntrega?: string;          // entrega da pré-produção (etapa 19)
  pedidosVistos?: string[];     // pedidos do Linx que já existiam ao entrar em 16
  repilotagens?: Repil[];       // histórico de repilotagens (piloto e produção)
};

/* ── repilotagem (piloto e produção) ──
   Por referência. Guardamos cada repilotagem: tipo, nº (1ª, 2ª...), data da
   prova reprovada, previsão de entrega (padrão: 30 dias depois da prova,
   editável), quando chegou e quando foi a nova prova.
   - PRODUÇÃO: etapa 11. Entra sozinha quando a prova de produção é reprovada
     na ficha; volta pra 10 quando a nova prova ganha data.
   - PILOTO: botão "Piloto reprovado" no card (etapas 3 e 4) — volta pra 02
     · AGUARDANDO PILOTO. Chegou = card em 03 · PILOTO RECEBIDA; nova prova =
     card em 04 · PILOTO EM PROVA. */
export type RepilTipo = "PILOTO" | "PRODUCAO";
export const REPIL_TIPO_NOME: Record<RepilTipo, string> = { PILOTO: "Piloto", PRODUCAO: "Produção" };
export type Repil = { tipo: RepilTipo; n: number; ciclo?: number; prova: string; prev?: string; recebida?: string; novaProva?: string };
export const PRAZO_REPIL_DIAS = 30;
export const prevPadraoRepil = (prova: string) => addDias(prova, PRAZO_REPIL_DIAS);

const listaRepil = (m: FluxoMeta): Repil[] => (m.repilotagens || []).filter(r => r && r.tipo);
const mesmaRepil = (a: Repil, b: Repil) => a.tipo === b.tipo && a.n === b.n;
const limpa = (r: Repil): Repil => {
  const o: any = { ...r };
  Object.keys(o).forEach(k => { if (o[k] === undefined || o[k] === "") delete o[k]; });
  return o as Repil;
};
const ordena = (l: Repil[]) => [...l].sort((a, b) => a.prova.localeCompare(b.prova) || a.n - b.n);

/** Troca (ou inclui) uma repilotagem no histórico. */
export function gravaRepil(meta: FluxoMeta, r: Repil): FluxoMeta {
  const l = listaRepil(meta);
  const i = l.findIndex(x => mesmaRepil(x, r));
  if (i >= 0) l[i] = limpa(r); else l.push(limpa(r));
  return { ...meta, repilotagens: ordena(l) };
}
const ultimaPiloto = (meta: FluxoMeta): Repil | undefined => [...listaRepil(meta)].reverse().find(r => r.tipo === "PILOTO");
const daProducao = (meta: FluxoMeta, ciclo: number): Repil | undefined => listaRepil(meta).find(r => r.tipo === "PRODUCAO" && r.ciclo === ciclo);

/** Repilotagem em aberto do card (ainda sem nova prova), ou null. */
export function repilAberta(e: { etapa: number; ciclo: number; desde: string | null; meta: FluxoMeta }): Repil | null {
  if (e.etapa === 11) {
    // Card que entrou em 11 antes deste controle: usa a data em que entrou.
    return daProducao(e.meta, e.ciclo) || (e.desde ? { tipo: "PRODUCAO", n: Math.max(1, e.ciclo - 1), ciclo: e.ciclo, prova: e.desde, prev: prevPadraoRepil(e.desde) } : null);
  }
  if (e.etapa === 2 || e.etapa === 3) {
    const r = ultimaPiloto(e.meta);
    return r && !r.novaProva ? r : null;
  }
  return null;
}
export const repilAtrasada = (r: Repil | null | undefined, hoje: string) => !!r && !r.recebida && !r.novaProva && !!r.prev && r.prev < hoje;
/** Histórico completo (para a lista de repilotagens). */
export const repilotagensDe = (e: { etapa: number; ciclo: number; desde: string | null; meta: FluxoMeta }): Repil[] => {
  const l = listaRepil(e.meta);
  const ab = repilAberta(e);
  return ab && !l.some(x => mesmaRepil(x, ab)) ? ordena([...l, ab]) : l;
};

/**
 * Repilotagem ao mover o card. extra.tipo = "PILOTO" abre uma repilotagem de
 * piloto (card voltando pra 02); entrar em 11 abre uma de produção. Prova
 * reprovada + previsão (30 dias da prova, se não vier outra). Depois:
 * piloto chega em 03 e tem nova prova em 04; produção volta pra 10 na nova
 * prova (e, se ninguém marcou, a chegada fica com essa data).
 */
export function metaRepil(de: number | null, para: number, ciclo: number, data: string, meta: FluxoMeta, extra: { tipo?: RepilTipo; prova?: string; prev?: string } = {}): FluxoMeta {
  if (para === 11) {
    const prova = extra.prova || data;
    return gravaRepil(meta, { tipo: "PRODUCAO", n: Math.max(1, ciclo - 1), ciclo, prova, prev: extra.prev || prevPadraoRepil(prova) });
  }
  if (extra.tipo === "PILOTO" && para === 2) {
    const prova = extra.prova || data;
    const prev = extra.prev || prevPadraoRepil(prova);
    const n = listaRepil(meta).filter(r => r.tipo === "PILOTO").length + 1;
    // A previsão também vira a "previsão do piloto" da etapa 02 (atraso, coluna).
    return { ...gravaRepil(meta, { tipo: "PILOTO", n, prova, prev }), prevPiloto: prev };
  }
  if (de === 11 && para === 10) {
    const r = daProducao(meta, ciclo) || { tipo: "PRODUCAO" as const, n: Math.max(1, ciclo - 1), ciclo, prova: data };
    return gravaRepil(meta, { ...r, novaProva: data, recebida: r.recebida || data });
  }
  const p = ultimaPiloto(meta);
  if (p && !p.novaProva && para >= 3 && para !== 11) {
    if (para === 3) return gravaRepil(meta, { ...p, recebida: p.recebida || data });
    return gravaRepil(meta, { ...p, recebida: p.recebida || data, novaProva: data });
  }
  return meta;
}

/** Colunas do Controle de Fluxo que a repilotagem preenche ao mover. */
function camposRepil(etapa: number, ciclo: number, data: string, meta: FluxoMeta): Record<string, string | null> | null {
  const p = ultimaPiloto(meta);
  if (etapa === 3 && p && !p.novaProva && p.recebida === data) return { data_entrega_repilotagem: data };
  // Nova prova do piloto: não sobrescreve a data da 1ª prova.
  if (etapa === 4 && p && p.novaProva === data) return {};
  if (etapa === 10 && ciclo > 1) {
    const r = daProducao(meta, ciclo);
    return { data_prova_producao_2: data, ...(r?.recebida ? { data_entrega_repilotagem: r.recebida } : {}) };
  }
  return null;
}

export type FluxoEstado = { ref: string; etapa: number; ciclo: number; desde: string | null; meta: FluxoMeta };
export type FluxoEvento = { produto_ref: string; etapa: number; ciclo: number; data: string; por: string; auto: boolean; obs: string; created_at?: string };

// Permissão: cada área move os cards PARA as etapas dela; admin move tudo.
export type PermFluxo = { isAdmin: boolean; estilo: boolean; compras: boolean };
export function podeMoverPara(n: number, p: PermFluxo): boolean {
  if (p.isAdmin) return true;
  const a = etapaInfo(n).a;
  return (a.includes("E") && p.estilo) || (a.includes("C") && p.compras);
}

/* ── datas ── */
// Data de hoje em ISO local (o toISOString() vira o dia seguinte perto da meia-noite).
export function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const s2d = (s: string) => new Date(s + "T12:00:00Z");
export function addDias(iso: string, n: number): string {
  const d = s2d(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export const diasEntre = (a: string, b: string) => Math.round((s2d(b).getTime() - s2d(a).getTime()) / 86400000);
// Dias úteis inteiros (seg–sex, sem feriado) contados a partir do dia seguinte.
export function maisDiasUteis(iso: string, n: number): string {
  let d = iso;
  while (n > 0) { d = addDias(d, 1); if (ehDiaUtil(d)) n--; }
  return d;
}
export const fmtBR = (iso?: string | null) => iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—";

// Prazo da pré-produção: 3 a 5 dias úteis inteiros depois da entrega.
export function prazoPreProducao(entrega: string, hoje = hojeISO()) {
  const de = maisDiasUteis(entrega, 3), ate = maisDiasUteis(entrega, 5);
  const situacao: "ok" | "atencao" | "vencido" = hoje > ate ? "vencido" : hoje >= de ? "atencao" : "ok";
  return { de, ate, situacao };
}

/* ── espelho no Controle de Fluxo ──
   Datas que a tabela do Controle de Fluxo já tinha. Etapas sem coluna
   equivalente ficam só no histórico (fluxo_eventos). */
export function camposControleFluxo(etapa: number, ciclo: number, data: string, meta: FluxoMeta): Record<string, string | null> {
  const repil = camposRepil(etapa, ciclo, data, meta);
  if (repil) return repil;
  switch (etapa) {
    case 1:  return { data_desenvolvimento: data };
    case 2:  return meta.prevPiloto ? { prev_entrega_piloto: meta.prevPiloto } : {};
    case 3:  return ciclo > 1 ? { data_entrega_repilotagem: data } : { data_entrega_piloto: data };
    case 10: return ciclo > 1 ? { data_prova_producao_2: data } : { data_prova_producao_1: data };
    case 4:  return ciclo > 1 ? {} : { data_prova_piloto: data };
    case 8:  return meta.prevMost ? { prev_entrega_mostruario: meta.prevMost } : {};
    case 9:  return { data_entrega_mostruario: data };
    case 19: return { data_entrega_pre_producao: meta.preEntrega || data };
    default: return {};
  }
}

/* ── regras automáticas ── */
export type ProvaFicha = { data: string; status: string; tipo: string };
// prova: data da prova reprovada (entrada em 11), para a previsão da repilotagem.
export type Sugestao = { etapa: number; data: string; ciclo?: number; obs: string; prova?: string };

const norm = (s: string) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const ehProducao = (p: ProvaFicha) => norm(p.tipo) === "PRODUCAO";

// Provas preenchidas na ficha (provaInfo p1..p3) de todas as fichas da ref.
export function provasDaFicha(provaInfos: any[]): ProvaFicha[] {
  const out: ProvaFicha[] = [];
  for (const pi of provaInfos) {
    if (!pi || typeof pi !== "object") continue;
    for (const k of ["p1", "p2", "p3"]) {
      const v = pi[k];
      if (v?.data && /^\d{4}-\d{2}-\d{2}$/.test(v.data)) out.push({ data: v.data, status: v.status || "", tipo: v.tipo || "" });
    }
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

// Próximo passo que a ficha já justifica. Só olha provas com data a partir
// de quando o card entrou na etapa atual — uma prova antiga (de outro ciclo)
// não empurra o card de novo.
export function proximaPorFicha(e: FluxoEstado, provas: ProvaFicha[], hoje = hojeISO()): Sugestao | null {
  const desde = e.desde || "0000-00-00";
  if (e.etapa === 3) {
    const p = provas.find(x => !ehProducao(x) && x.data >= desde);
    if (p) return { etapa: 4, data: p.data, obs: "Data de prova do piloto preenchida na ficha" };
  }
  if (e.etapa === 9) {
    const p = provas.find(x => ehProducao(x) && x.data >= desde);
    if (p) return { etapa: 10, data: p.data, obs: "Prova de produção com data na ficha" };
  }
  if (e.etapa === 10) {
    const p = [...provas].reverse().find(x => ehProducao(x) && x.data >= desde && x.status);
    if (p) {
      const st = norm(p.status);
      if (st.startsWith("LIBERADO")) return { etapa: 12, data: hoje, obs: `Prova de produção ${p.status.toLowerCase()} na ficha` };
      if (st === "REPROVADO") return { etapa: 11, data: hoje, ciclo: e.ciclo + 1, prova: p.data, obs: `Prova de produção reprovada em ${fmtBR(p.data)} — repilotando (ciclo ${e.ciclo + 1}), previsão ${fmtBR(prevPadraoRepil(p.data))}` };
    }
  }
  // Repilotando: a prova nova (com data, ainda não reprovada) devolve o card
  // para Prova de produção. A reprovada que trouxe o card até aqui não conta.
  if (e.etapa === 11) {
    const p = provas.find(x => ehProducao(x) && x.data >= desde && norm(x.status) !== "REPROVADO");
    if (p) return { etapa: 10, data: p.data, obs: `Nova prova de produção (ciclo ${e.ciclo}) com data na ficha` };
  }
  return null;
}

export type LinxFluxo = { cadastrados: string[]; pedidos: Record<string, string[]> };

// Cadastro no Linx (6 → 7) e pedido novo (16 → 17). "Pedido novo" é um número
// que não existia quando o card entrou em Compra definida: pedidos de
// mostruário ainda abertos não contam.
export function proximaPorLinx(e: FluxoEstado, linx: LinxFluxo, cadastrados: Set<string>, hoje = hojeISO()): Sugestao | null {
  if (e.etapa === 6 && cadastrados.has(e.ref)) return { etapa: 7, data: hoje, obs: "Ref encontrada cadastrada no Linx" };
  if (e.etapa === 16 && e.meta.pedidosVistos) {
    const novo = (linx.pedidos[e.ref] || []).find(n => !e.meta.pedidosVistos!.includes(n));
    if (novo) return { etapa: 17, data: hoje, obs: `Pedido ${novo} no Linx` };
  }
  return null;
}

/* ── gravação ── */
export type Movimento = { de: number | null; para: number; ciclo: number; data: string; por: string; auto: boolean; obs?: string; meta: FluxoMeta };

// Grava a etapa nova no controle_fluxo e o evento no histórico. Movimento
// automático só vale se o card ainda está na etapa de origem (dois quadros
// abertos ao mesmo tempo não movem o mesmo card duas vezes).
export async function gravarMovimento(client: SupabaseClient, ref: string, m: Movimento): Promise<string | null> {
  const patch = { etapa: m.para, ciclo: m.ciclo, etapa_desde: m.data, fluxo_meta: m.meta, ...camposControleFluxo(m.para, m.ciclo, m.data, m.meta), updated_at: new Date().toISOString() };
  if (m.auto && m.de !== null) {
    const { data, error } = await client.from("controle_fluxo").update(patch).eq("produto_ref", ref).eq("etapa", m.de).select("produto_ref");
    if (error) return error.message;
    if (!data?.length) return "ja-movido";
  } else {
    const { error } = await client.from("controle_fluxo").upsert({ produto_ref: ref, ...patch }, { onConflict: "produto_ref" });
    if (error) return error.message;
  }
  const { error } = await client.from("fluxo_eventos").insert({ produto_ref: ref, etapa: m.para, ciclo: m.ciclo, data: m.data, por: m.por, auto: m.auto, obs: m.obs || "" });
  return error ? error.message : null;
}

// Meta ao entrar numa etapa: 16 guarda os pedidos já existentes no Linx.
export function metaAoEntrar(para: number, meta: FluxoMeta, ref: string, linx: LinxFluxo | null): FluxoMeta {
  if (para === 16) return { ...meta, pedidosVistos: linx ? (linx.pedidos[ref] || []) : undefined };
  return meta;
}

// Aplica todas as regras automáticas (ficha e Linx) em sequência para um card
// — uma prova já aprovada leva o card de 9 a 12 numa passada só.
export function encadearAutomaticos(e: FluxoEstado, provas: ProvaFicha[], linx: LinxFluxo | null, cadastrados: Set<string>, hoje = hojeISO()): { estado: FluxoEstado; movimentos: Movimento[]; fotoPedidos: boolean } {
  let atual = { ...e, meta: { ...e.meta } };
  const movimentos: Movimento[] = [];
  let fotoPedidos = false;
  for (let i = 0; i < 6; i++) {
    // Ao chegar em 16 sem fotografia dos pedidos (Linx fora do ar na hora),
    // tira a foto agora em vez de tratar todo pedido como novo.
    if (atual.etapa === 16 && !atual.meta.pedidosVistos && linx) {
      atual = { ...atual, meta: { ...atual.meta, pedidosVistos: linx.pedidos[atual.ref] || [] } };
      fotoPedidos = true;
    }
    const s = proximaPorFicha(atual, provas, hoje) || (linx ? proximaPorLinx(atual, linx, cadastrados, hoje) : null);
    if (!s) break;
    const ciclo = s.ciclo ?? atual.ciclo;
    const meta = metaRepil(atual.etapa, s.etapa, ciclo, s.data, metaAoEntrar(s.etapa, atual.meta, atual.ref, linx), { prova: s.prova });
    movimentos.push({ de: atual.etapa, para: s.etapa, ciclo, data: s.data, por: "Automático", auto: true, obs: s.obs, meta });
    atual = { ...atual, etapa: s.etapa, ciclo, desde: s.data, meta };
  }
  // fotoPedidos sem movimento: quem chamou grava só o fluxo_meta, senão a
  // foto se perde e todo pedido aberto pareceria "novo" na próxima vez.
  return { estado: atual, movimentos, fotoPedidos: fotoPedidos && !movimentos.length };
}
