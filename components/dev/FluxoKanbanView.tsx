"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import COLUMNS from "@/lib/columns";
import { fetchFluxoKanban, fetchMapaColecao, moverFluxo, salvarFluxoMeta, atualizarPrevisaoFluxo } from "@/lib/db";
import {
  ETAPAS, TOTAL_ETAPAS, etapaInfo, refCancelada, AREA_NOME, podeMoverPara, hojeISO, addDias, diasEntre, fmtBR,
  prazoPreProducao, provasDaFicha, encadearAutomaticos, metaAoEntrar,
  metaRepil, gravaRepil, repilAberta, repilAtrasada, repilotagensDe, prevPadraoRepil, PRAZO_REPIL_DIAS, REPIL_TIPO_NOME,
  type Repil, type RepilTipo,
  type FluxoEstado, type FluxoEvento, type FluxoMeta, type LinxFluxo, type Movimento, type PermFluxo,
} from "@/lib/fluxo";
import { naColecao, colecoesComTemporadas, type TemporadasPorRef } from "@/lib/colecao";
import { subscribeRealtime } from "@/lib/realtime";
import TecidoSwatch from "@/components/ui/TecidoSwatch";
import { useToast } from "@/components/ui/Toast";
import { STATUS_ESTILO, temporadaAtualEm } from "@/lib/constants";
import MultiSelect, { normalizarFiltros, comFiltro } from "@/components/ui/MultiSelect";
import { exportToExcel } from "@/lib/export-excel";
import { useColunas } from "@/components/ui/ColunasMenu";
import { useMostruarios } from "@/lib/mostruario-store";
import { useLines } from "@/lib/line-store";
import { corCancelada, temporadaChave } from "@/lib/line";
import { getMost, resumoMostruario, MOST_RESUMO, MOST_TOM, type MostAcao, type MostResumoTipo } from "@/lib/mostruario";

// Filtros extras do quadro (não são colunas do produto).
const FILTRO_REPIL = "_repil", FILTRO_MOST = "_most";
const REPIL_OPC = ["Repilotando piloto", "Repilotando produção", "Recebida — aguardando prova", "Repilotagem atrasada", "Já teve repilotagem", "Nunca repilotou"];
const MOST_SEM_DEF = "Sem definir (pedir / antigo)";
const SIT_OPC = ["Ref. entregue", "Ref. pendente cor", "Ref. mostruário pendente"];
const SIT_DE_OPC: Record<string, string> = { "Ref. entregue": "ENTREGUE", "Ref. pendente cor": "PEND_COR", "Ref. mostruário pendente": "PENDENTE" };
const MOST_OPC = [MOST_RESUMO.PEDIR, MOST_RESUMO.ANTIGO, MOST_RESUMO.BANDEIRA, MOST_RESUMO.PARCIAL, MOST_RESUMO.MISTO, MOST_SEM_DEF, ...SIT_OPC];
const FILTRO_ROTULO: Record<string, string> = { [FILTRO_REPIL]: "Repilotagem", [FILTRO_MOST]: "Mostruário" };
// Mostruário da ref (pedir x usar antigo, por cor — o mesmo da ficha e das Variantes).
type MostInfo = { tipo: MostResumoTipo | null; rotulo: string; pedir: string[]; sem: number; total: number; acoes: { cor: string; acao: MostAcao | null }[] };

// Mesmos filtros do Desenvolvimento (selects de cadastro, menos coleção — que
// vira o seletor de pílulas — e forn. tecido).
const FC = COLUMNS.filter(c => (c.type === "select" && c.cad && c.key !== "colecao") || c.key === "forn_tecido");
const FILTERS_KEY = "plm_filters_kanban";

// Fases do fluxo, com as cores que a tabela do Controle de Fluxo usava —
// o resumo e as colunas do quadro falam a mesma cor.
const FASES = [
  { nome: "Pilotagem",    de: 1,  ate: 5,  cor: "#1d4ed8" },
  { nome: "Mostruário",   de: 6,  ate: 9,  cor: "#b45309" },
  { nome: "Produção",     de: 10, ate: 18, cor: "#15803d" },
  { nome: "Pré-produção", de: 19, ate: 20, cor: "#7e22ce" },
];
const faseDe = (n: number) => FASES.find(f => n >= f.de && n <= f.ate) || FASES[0];

// Datas que podem ser informadas ou corrigidas com o card parado na etapa.
const CAMPO_PREVISAO: Record<number, { meta: "prevPiloto" | "prevMost" | "preEntrega"; coluna: string; rotulo: string }> = {
  2:  { meta: "prevPiloto", coluna: "prev_entrega_piloto",       rotulo: "Previsão do piloto" },
  8:  { meta: "prevMost",   coluna: "prev_entrega_mostruario",   rotulo: "Previsão do mostruário" },
  19: { meta: "preEntrega", coluna: "data_entrega_pre_producao", rotulo: "Entrega da pré-produção" },
};

interface Props {
  rows: any[];
  temporadasPorRef?: TemporadasPorRef;
  perm: PermFluxo;
  userNome: string;
  onOpenFicha?: (row: any) => void;
}

// repilPiloto: "Piloto reprovado" — volta pra 02 abrindo uma repilotagem de piloto.
type Dialogo = { ref: string; alvo: number; repilPiloto?: boolean } | null;
type DadosRepil = { tipo?: RepilTipo; prova?: string; prev?: string };

export default function FluxoKanbanView({ rows, temporadasPorRef = {}, perm, userNome, onOpenFicha }: Props) {
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [estados, setEstados] = useState<Record<string, FluxoEstado>>({});
  const [eventos, setEventos] = useState<FluxoEvento[]>([]);
  const [provaInfos, setProvaInfos] = useState<Record<string, any[]>>({});
  const [statusPre, setStatusPre] = useState<Record<string, string>>({});
  const [mapa, setMapa] = useState<Record<string, any>>({});
  const [linx, setLinx] = useState<LinxFluxo | null>(null);
  const [linxPronto, setLinxPronto] = useState(false);
  const [dlg, setDlg] = useState<Dialogo>(null);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  // Seleção em lote: marcar vários cards (ou todos os filtrados) e mover de uma vez.
  const [selecionando, setSelecionando] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dlgLote, setDlgLote] = useState<number | null>(null);
  const [dlgPrev, setDlgPrev] = useState<string | null>(null);
  const [dlgRepil, setDlgRepil] = useState<string | null>(null);
  const alternar = (ref: string) => setSel(prev => { const n = new Set(prev); if (n.has(ref)) n.delete(ref); else n.add(ref); return n; });
  const sairDaSelecao = () => { setSelecionando(false); setSel(new Set()); setDlgLote(null); };
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const { success, error: showError, Container: ToastContainer } = useToast();
  const hoje = hojeISO();

  const carregar = useCallback(async () => {
    const r = await fetchFluxoKanban();
    setErro(r.erro); setEstados(r.estados); setEventos(r.eventos); setProvaInfos(r.provaInfos); setStatusPre(r.statusPre);
    return r;
  }, []);

  useEffect(() => {
    Promise.all([carregar(), fetchMapaColecao()]).then(([, m]) => {
      const mm: Record<string, any> = {};
      m.forEach((i: any) => { mm[String(i.ref).trim()] = i; });
      setMapa(mm);
      setLoading(false);
    });
    fetch("/api/linx/fluxo").then(r => r.ok ? r.json() : null).then(j => setLinx(j?.cadastrados ? j : null)).catch(() => setLinx(null)).finally(() => setLinxPronto(true));
  }, [carregar]);

  // Outro usuário moveu um card: recarrega o quadro (com folga, porque um
  // movimento grava controle_fluxo e fluxo_eventos em sequência).
  const recarregaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const agenda = () => { if (recarregaTimer.current) clearTimeout(recarregaTimer.current); recarregaTimer.current = setTimeout(() => { carregar(); }, 800); };
    return subscribeRealtime("fluxo-kanban", [
      { table: "fluxo_eventos", onInsert: agenda },
      { table: "controle_fluxo", onUpdate: agenda },
    ]);
  }, [carregar]);

  /* ── filtros (os mesmos do Desenvolvimento) ── */
  const saved = (() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(FILTERS_KEY) || "{}"); } catch { return {}; }
  })();
  const [search, setSearch] = useState<string>(saved.q || "");
  const [fl, setFl] = useState<Record<string, string[]>>(normalizarFiltros(saved.fl));
  // Coleções marcadas nos botões (várias ao mesmo tempo); com uma só, as cores
  // mostradas são as da ficha daquela temporada.
  const [colecoesAtivas, setColecoesAtivas] = useState<string[]>(Array.isArray(saved.colecoesAtivas) ? saved.colecoesAtivas : saved.colecaoAtiva ? [saved.colecaoAtiva] : []);
  const colecaoAtiva = colecoesAtivas.length === 1 ? colecoesAtivas[0] : null;
  const alternarColecao = (col: string) => setColecoesAtivas(p => p.includes(col) ? p.filter(c => c !== col) : [...p, col]);
  const [sf, setSf] = useState(false);
  const ac = Object.values(fl).filter(v => v.length).length;
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(FILTERS_KEY) || "{}"); localStorage.setItem(FILTERS_KEY, JSON.stringify({ ...v, q: search, fl, colecoesAtivas, colecaoAtiva: undefined })); } catch {}
  }, [search, fl, colecoesAtivas]);

  const ativos = useMemo(() => rows.filter((r: any) => !refCancelada(r.status)), [rows]);
  const colecoes = useMemo(() => colecoesComTemporadas(ativos, temporadasPorRef), [ativos, temporadasPorRef]);
  const uv = (k: string): string[] => Array.from(new Set(ativos.map((r: any) => r[k]).filter(Boolean))).sort() as string[];
  const sf2 = (k: string, v: string[]) => setFl(p => comFiltro(p, k, v));

  const filtradosBase = useMemo(() => {
    let f = ativos;
    if (colecoesAtivas.length) f = f.filter((x: any) => colecoesAtivas.some(c => naColecao(x, c, temporadasPorRef)));
    Object.entries(fl).forEach(([k, v]) => { if (v.length && !k.startsWith("_")) f = f.filter((x: any) => v.includes(x[k])); });
    if (search) {
      const q = search.toLowerCase();
      f = f.filter((x: any) => [x.ref, x.desc, x.descricao, x.tecido, x.composicao, x.fornecedor, x.forn_tecido, x.estilista, x.tab_medidas].map(v => v || "").join(" ").toLowerCase().includes(q));
    }
    return [...f].sort((a: any, b: any) => String(a.ref).localeCompare(String(b.ref)));
  }, [ativos, colecoesAtivas, fl, search, temporadasPorRef]);

  const estadoDe = useCallback((ref: string): FluxoEstado => estados[ref] || { ref, etapa: 1, ciclo: 1, desde: null, meta: {} }, [estados]);
  const coresDe = (ref: string): string[] => {
    const m = mapa[ref]; if (!m) return [];
    if (colecaoAtiva && m.fichas_por_colecao?.[colecaoAtiva]?.length) return m.fichas_por_colecao[colecaoAtiva];
    // Sem filtro: clássico mostra as cores da temporada em desenvolvimento agora.
    const atual = !colecaoAtiva ? temporadaAtualEm(Object.keys(m.fichas_por_colecao || {})) : undefined;
    if (atual && m.fichas_por_colecao[atual]?.length) return m.fichas_por_colecao[atual];
    return m.cores || [];
  };
  const temporadaDe = (row: any): string => {
    const ref = String(row.ref).trim();
    const fpc = mapa[ref]?.fichas_por_colecao || {};
    const t = colecaoAtiva ? (fpc[colecaoAtiva]?.length ? colecaoAtiva : "") : (temporadaAtualEm(Object.keys(fpc)) || "");
    return temporadaChave(row.colecao, t);
  };

  // Mostruário (pedir / usar antigo) de cada ref, sem as cores canceladas no LINE.
  const mostMapa = useMostruarios();
  const linesMapa = useLines();
  const mostInfoDe = (row: any): MostInfo => {
    const ref = String(row.ref).trim();
    const temporada = temporadaDe(row);
    const fpc = mapa[ref]?.fichas_por_colecao || {};
    // Temporada "" = ficha da coleção do próprio produto (a das Variantes), não todas as fichas juntas.
    const base: string[] = !temporada && fpc[row.colecao]?.length ? fpc[row.colecao] : coresDe(ref);
    const cores = base.filter((c: string) => c && !corCancelada(linesMapa, row.id, c, temporada));
    const acoes = cores.map(c => getMost(mostMapa, row.id, temporada, c));
    const r = resumoMostruario(acoes);
    return { tipo: r.tipo, rotulo: r.tipo && !r.sem ? r.texto : MOST_SEM_DEF, pedir: cores.filter((_, i) => acoes[i] === "PEDIR"), sem: r.sem, total: r.total, acoes: cores.map((cor, i) => ({ cor, acao: acoes[i] })) };
  };
  const casaRepil = (op: string, e: FluxoEstado): boolean => {
    const ab = repilAberta(e);
    switch (op) {
      case "Repilotando piloto": return ab?.tipo === "PILOTO" && !ab.recebida;
      case "Repilotando produção": return ab?.tipo === "PRODUCAO" && !ab.recebida;
      case "Recebida — aguardando prova": return !!ab?.recebida;
      case "Repilotagem atrasada": return repilAtrasada(ab, hoje);
      case "Já teve repilotagem": return repilotagensDe(e).length > 0;
      case "Nunca repilotou": return repilotagensDe(e).length === 0;
      default: return false;
    }
  };
  const filtrados = useMemo(() => {
    const vr = fl[FILTRO_REPIL] || [], vm = fl[FILTRO_MOST] || [];
    if (!vr.length && !vm.length) return filtradosBase;
    return filtradosBase.filter((x: any) => {
      const ref = String(x.ref).trim();
      if (vr.length && !vr.some(o => casaRepil(o, estadoDe(ref)))) return false;
      if (vm.length) {
        const mi = mostInfoDe(x);
        const sit = situacaoMost(mi, estadoDe(ref), hoje).ref;
        if (!vm.some(o => SIT_DE_OPC[o] ? SIT_DE_OPC[o] === sit : o === mi.rotulo)) return false;
      }
      return true;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtradosBase, fl, estados, mostMapa, linesMapa, mapa, colecaoAtiva, hoje]);

  /* ── mini dashboard do fluxo ──
     Conta sobre o recorte dos filtros; clicar num item restringe o quadro
     àquelas refs (e clicar de novo solta). Dá para marcar vários: o quadro
     mostra as refs de qualquer um dos marcados. */
  const [resumoAtivos, setResumoAtivos] = useState<string[]>([]);
  const alternarResumo = (k: string) => setResumoAtivos(p => p.includes(k) ? p.filter(x => x !== k) : [...p, k]);
  const [mostrarResumo, setMostrarResumo] = useState<boolean>(saved.resumo !== false);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(FILTERS_KEY) || "{}"); localStorage.setItem(FILTERS_KEY, JSON.stringify({ ...v, resumo: mostrarResumo })); } catch {}
  }, [mostrarResumo]);
  type Teste = (e: FluxoEstado, ref: string) => boolean;
  const entre = (a: number, b: number): Teste => e => e.etapa >= a && e.etapa <= b;
  const parado = (e: FluxoEstado) => e.etapa < TOTAL_ETAPAS && !!e.desde && diasEntre(e.desde, hoje) > 14;
  const atrasado = (e: FluxoEstado) => (e.etapa === 2 && !!e.meta.prevPiloto && e.meta.prevPiloto < hoje) || (e.etapa === 8 && !!e.meta.prevMost && e.meta.prevMost < hoje);
  const preVencida = (e: FluxoEstado) => e.etapa === 19 && !!e.meta.preEntrega && prazoPreProducao(e.meta.preEntrega, hoje).situacao === "vencido";
  // Status do SKU em Desenvolvimento, independente da etapa do quadro: a peça
  // pode estar "entregue p/ compras" no fluxo e "repilotando produção" no status.
  const statusPorRef = useMemo(() => {
    const m: Record<string, string> = {};
    ativos.forEach((x: any) => { m[String(x.ref).trim()] = String(x.status || "").toUpperCase(); });
    return m;
  }, [ativos]);
  const rowPorRef = useMemo(() => { const m: Record<string, any> = {}; ativos.forEach((x: any) => { m[String(x.ref).trim()] = x; }); return m; }, [ativos]);
  const sitRef = (e: FluxoEstado, ref: string) => rowPorRef[ref] ? situacaoMost(mostInfoDe(rowPorRef[ref]), e, hoje).ref : null;
  const comStatus = (s: string): Teste => (_e, ref) => statusPorRef[ref] === s;
  const RESUMO: { grupo: string; cor: string; itens: { key: string; label: string; test: Teste }[] }[] = [
    { grupo: "Status do desenvolvimento", cor: "#475569", itens: [
      { key: "st_dev",      label: "Desenvolvimento",          test: comStatus(STATUS_ESTILO.DESENVOLVIMENTO) },
      { key: "st_most",     label: "Mostruário liberado",      test: comStatus(STATUS_ESTILO.MOSTARIO_LIBERADO) },
      { key: "st_prod",     label: "Produção liberada",        test: comStatus(STATUS_ESTILO.PRODUCAO_LIBERADA) },
      { key: "st_repil",    label: "Repilotando produção",     test: comStatus(STATUS_ESTILO.REPILOTANDO_PRODUCAO) },
      // Vem do laudo de pré-produção (status_pre_producao), não do status do SKU.
      { key: "st_pre",      label: "Pré-produção liberada",    test: (_e, ref) => /LIBERAD/.test((statusPre[ref] || "").toUpperCase()) },
    ]},
    { grupo: "Pilotagem", cor: FASES[0].cor, itens: [
      { key: "dev",       label: "Em desenvolvimento",               test: entre(1, 1) },
      { key: "ag_piloto", label: "Aguardando piloto",                test: entre(2, 2) },
      { key: "em_prova",  label: "Piloto recebida / em prova",       test: entre(3, 4) },
      { key: "laudo",     label: "Laudo de mostruário enviado",      test: entre(5, 5) },
      { key: "repil_pil", label: "Repilotando piloto",               test: e => { const r = repilAberta(e); return r?.tipo === "PILOTO" && !r.recebida; } },
    ]},
    { grupo: "Mostruário", cor: FASES[1].cor, itens: [
      { key: "ficha_comp", label: "Ficha entregue p/ compras",       test: entre(6, 6) },
      { key: "linx",       label: "Cadastro no Linx OK",             test: entre(7, 7) },
      { key: "ag_most",    label: "Aguardando mostruário",           test: entre(8, 8) },
      { key: "most_ent",   label: "Mostruário entregue",             test: entre(9, 9) },
      { key: "cores_pend", label: "Com cores ainda não entregues",   test: (e, ref) => e.etapa >= 9 && !!e.meta.coresEntregues && e.meta.coresEntregues.length < coresDe(ref).length },
      { key: "most_r_ent",  label: "Ref. entregue (ou usa antigo)",  test: (e, ref) => sitRef(e, ref) === "ENTREGUE" },
      { key: "most_r_cor",  label: "Ref. pendente cor",              test: (e, ref) => sitRef(e, ref) === "PEND_COR" },
      { key: "most_r_pend", label: "Ref. mostruário pendente",       test: (e, ref) => sitRef(e, ref) === "PENDENTE" },
    ]},
    { grupo: "Produção", cor: FASES[2].cor, itens: [
      { key: "prova_prod", label: "Prova de produção",               test: entre(10, 10) },
      { key: "aprovada",   label: "Aprovada / laudo / ficha p/ compras", test: entre(12, 14) },
      { key: "repil",      label: "Repilotando — aguardando fornecedor", test: e => { const r = repilAberta(e); return r?.tipo === "PRODUCAO" && !r.recebida; } },
      { key: "repil_rec",  label: "Repilotagem recebida — aguardando prova", test: e => { const r = repilAberta(e); return r?.tipo === "PRODUCAO" && !!r.recebida; } },
      { key: "compras",    label: "Em compras (Linx, pedido, explosão)", test: entre(15, 18) },
    ]},
    { grupo: "Pré-produção", cor: FASES[3].cor, itens: [
      { key: "pre",      label: "Em pré-produção",                   test: entre(19, 19) },
      { key: "liberada", label: "Produção liberada",                 test: entre(20, 20) },
    ]},
    { grupo: "Atenção", cor: "#d70015", itens: [
      { key: "atrasado", label: "Previsão de piloto ou mostruário vencida", test: e => atrasado(e) },
      { key: "repil_atr", label: "Repilotagem com previsão vencida", test: e => repilAtrasada(repilAberta(e), hoje) },
      { key: "parado",   label: "Parados há mais de 14 dias",        test: e => parado(e) },
      { key: "pre_venc", label: "Pré-produção com prazo vencido",    test: e => preVencida(e) },
    ]},
  ];
  const itensAtivos = RESUMO.flatMap(g => g.itens).filter(i => resumoAtivos.includes(i.key));

  /* ── piloto por fornecedor (confecção) ──
     Entregue = card já passou da etapa 2 (piloto recebida em diante).
     Aguardando = etapa 2; atrasado = previsão do piloto vencida.
     Sem envio = ainda na etapa 1 (desenvolvimento não enviado). */
  // Mesmo controle agrupado por fornecedor ou por grupo de produto.
  type LinhaPiloto = { forn: string; total: number; semEnvio: number; aguardando: number; atrasado: number; entregue: number };
  const pilotoPor = useCallback((campo: "fornecedor" | "grupo", vazio: string): LinhaPiloto[] => {
    const m: Record<string, LinhaPiloto> = {};
    filtrados.forEach((x: any) => {
      const forn = String(x[campo] || "").trim() || vazio;
      const e = estadoDe(String(x.ref).trim());
      const l = (m[forn] ||= { forn, total: 0, semEnvio: 0, aguardando: 0, atrasado: 0, entregue: 0 });
      l.total++;
      if (e.etapa <= 1) l.semEnvio++;
      else if (e.etapa === 2) { l.aguardando++; if (e.meta.prevPiloto && e.meta.prevPiloto < hoje) l.atrasado++; }
      else l.entregue++;
    });
    return Object.values(m).sort((a, b) => (b.aguardando + b.semEnvio) - (a.aguardando + a.semEnvio) || a.forn.localeCompare(b.forn, "pt-BR"));
  }, [filtrados, estadoDe, hoje]);
  const pilotoPorForn = useMemo(() => pilotoPor("fornecedor", "Sem fornecedor"), [pilotoPor]);
  const pilotoPorGrupo = useMemo(() => pilotoPor("grupo", "Sem grupo"), [pilotoPor]);
  const [mostrarPilotoForn, setMostrarPilotoForn] = useState(false);
  const [mostrarPilotoGrupo, setMostrarPilotoGrupo] = useState(false);
  // Mudou o recorte: a seleção recomeça, para não mover cards que saíram da tela.
  useEffect(() => { setSel(new Set()); }, [search, fl, colecoesAtivas, resumoAtivos]);

  /* ── regras automáticas ao abrir (ficha e Linx) ── */
  const autoFeito = useRef(false);
  useEffect(() => {
    if (loading || erro || !linxPronto || autoFeito.current) return;
    autoFeito.current = true;
    const cadastrados = new Set(linx?.cadastrados || []);
    (async () => {
      let n = 0;
      const novosEstados: Record<string, FluxoEstado> = {};
      const novosEventos: FluxoEvento[] = [];
      for (const r of ativos) {
        const ref = String(r.ref).trim();
        const e = estados[ref];
        if (!e || ![3, 6, 9, 10, 11, 16].includes(e.etapa)) continue;
        const { estado, movimentos, fotoPedidos } = encadearAutomaticos(e, provasDaFicha(provaInfos[ref] || []), linx, cadastrados, hoje);
        if (fotoPedidos) { await salvarFluxoMeta(ref, 15, estado.meta); novosEstados[ref] = estado; }
        let ok = true;
        for (const m of movimentos) {
          const err = await moverFluxo(ref, m);
          if (err) { ok = false; break; }
          n++;
          novosEventos.push({ produto_ref: ref, etapa: m.para, ciclo: m.ciclo, data: m.data, por: m.por, auto: true, obs: m.obs || "" });
        }
        if (ok && movimentos.length) novosEstados[ref] = estado;
      }
      if (Object.keys(novosEstados).length) setEstados(prev => ({ ...prev, ...novosEstados }));
      if (novosEventos.length) setEventos(prev => [...prev, ...novosEventos]);
      if (n) success(`${n} ${n === 1 ? "card avançou" : "cards avançaram"} sozinho${n === 1 ? "" : "s"} pela ficha ou pelo Linx.`);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, erro, linxPronto]);

  /* ── mover ── */
  const abrirMover = (ref: string, alvo: number, repilPiloto = false) => {
    if (alvo < 1 || alvo > TOTAL_ETAPAS) return;
    if (!podeMoverPara(alvo, perm)) { showError(`Só ${AREA_NOME[etapaInfo(alvo).a]} move para “${etapaInfo(alvo).t}”.`); return; }
    setDetalhe(null);
    setDlg({ ref, alvo, repilPiloto });
  };

  type DadosMover = { data: string; meta: Partial<FluxoMeta>; todasCores?: boolean; repil?: DadosRepil };
  const moverUm = async (ref: string, alvo: number, dados: DadosMover): Promise<string | null> => {
    const e = estadoDe(ref);
    const para = alvo;
    let ciclo = e.ciclo, obs = "";
    let meta: FluxoMeta = { ...e.meta, ...dados.meta };
    // Produção repilotando abre um ciclo novo: a próxima prova de produção
    // grava na coluna da 2ª prova e o card ganha a tag "Repilotagem".
    if (alvo === 11) { ciclo = e.ciclo + 1; obs = `Repilotando — ciclo ${ciclo}`; }
    if (alvo === 9) obs = `Cores entregues: ${(meta.coresEntregues || []).join(", ") || "nenhuma"}`;
    if (alvo === 2 && meta.prevPiloto) obs = `Previsão do piloto ${fmtBR(meta.prevPiloto)}`;
    if (alvo === 8 && meta.prevMost) obs = `Previsão do mostruário ${fmtBR(meta.prevMost)}`;
    if (alvo === 19 && meta.preEntrega) obs = `Entrega da pré-produção ${fmtBR(meta.preEntrega)}`;
    meta = metaAoEntrar(para, meta, ref, linx);
    // Repilotagem: prova reprovada + previsão (30 dias da prova, editável) ao
    // abrir; chegada e nova prova conforme o card anda (lib/fluxo.ts).
    meta = metaRepil(e.etapa, para, ciclo, dados.data, meta, dados.repil);
    if (alvo === 11 || dados.repil?.tipo === "PILOTO") {
      const r = repilAberta({ etapa: para, ciclo, desde: dados.data, meta });
      if (r) obs = `${r.tipo === "PILOTO" ? `Piloto reprovado — repilotagem ${r.n}` : obs} · prova ${fmtBR(r.prova)} · previsão ${fmtBR(r.prev)}`;
    }
    const m: Movimento = { de: e.etapa, para, ciclo, data: dados.data, por: userNome, auto: false, obs, meta };
    const err = await moverFluxo(ref, m);
    if (err) return err;
    setEstados(prev => ({ ...prev, [ref]: { ref, etapa: para, ciclo, desde: dados.data, meta } }));
    setEventos(prev => [...prev, { produto_ref: ref, etapa: para, ciclo, data: dados.data, por: userNome, auto: false, obs }]);
    return null;
  };

  const confirmarMover = async (ref: string, alvo: number, dados: DadosMover) => {
    const err = await moverUm(ref, alvo, dados);
    if (err) { showError(`Não foi possível mover: ${err}`); return; }
    setDlg(null);
    success(`${ref} → ${etapaInfo(alvo).t}`);
  };

  // Previsão informada depois de o card já estar na etapa (o fornecedor
  // costuma passar a data mais tarde). Vale para 2 (piloto), 8 (mostruário)
  // e 19 (entrega da pré-produção, que move o prazo de 3 a 5 dias úteis).
  const salvarPrevisao = async (ref: string, valor: string) => {
    const e = estadoDe(ref);
    const campo = CAMPO_PREVISAO[e.etapa];
    if (!campo) return;
    let meta: FluxoMeta = { ...e.meta, [campo.meta]: valor || undefined };
    const rp = e.etapa === 2 ? repilAberta(e) : null;
    if (rp && valor) meta = gravaRepil(meta, { ...rp, prev: valor });
    const obs = valor ? `${campo.rotulo}: ${fmtBR(valor)}` : `${campo.rotulo} apagada`;
    const err = await atualizarPrevisaoFluxo(ref, e.etapa, e.ciclo, meta, { [campo.coluna]: valor || null }, obs, userNome);
    if (err) { showError(`Não foi possível salvar: ${err}`); return; }
    setEstados(prev => ({ ...prev, [ref]: { ...e, meta } }));
    setEventos(prev => [...prev, { produto_ref: ref, etapa: e.etapa, ciclo: e.ciclo, data: hoje, por: userNome, auto: false, obs }]);
    setDlgPrev(null);
    success(`${ref} · ${obs}`);
  };

  // Repilotagem em aberto: corrigir a prova / previsão e (produção) marcar a
  // chegada. Piloto: a previsão também é a "previsão do piloto" da etapa 02.
  const salvarRepil = async (ref: string, patch: Partial<Repil>, obs: string) => {
    const e = estadoDe(ref);
    const atual = repilAberta(e);
    if (!atual) return;
    const novo = { ...atual, ...patch };
    let meta = gravaRepil(e.meta, novo);
    let campos: Record<string, string | null>;
    if (novo.tipo === "PILOTO") { meta = { ...meta, prevPiloto: novo.prev || undefined }; campos = e.etapa === 2 ? { prev_entrega_piloto: novo.prev || null } : {}; }
    else campos = { data_entrega_repilotagem: novo.recebida || null };
    const err = await atualizarPrevisaoFluxo(ref, e.etapa, e.ciclo, meta, campos, obs, userNome);
    if (err) { showError(`Não foi possível salvar: ${err}`); return; }
    setEstados(prev => ({ ...prev, [ref]: { ...e, meta } }));
    setEventos(prev => [...prev, { produto_ref: ref, etapa: e.etapa, ciclo: e.ciclo, data: hoje, por: userNome, auto: false, obs }]);
    setDlgRepil(null);
    success(`${ref} · ${obs}`);
  };

  // Data sugerida da prova reprovada: a última prova reprovada da ficha do
  // tipo certo (produção ou piloto); sem ela, o dia da mudança.
  const provaReprovadaDe = (ref: string, tipo: RepilTipo): string | undefined => {
    const ehProd = (t: string) => /PRODU/.test(t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase());
    return [...provasDaFicha(provaInfos[ref] || [])].reverse().find(x => /REPROVADO/i.test(x.status) && (tipo === "PRODUCAO" ? ehProd(x.tipo) : !ehProd(x.tipo)))?.data;
  };

  // Lote: mesma data e mesmas respostas para todos. No mostruário, "todas as
  // cores chegaram" marca as cores da ficha de cada ref; desmarcado, ficam
  // pendentes para conferir card a card.
  const confirmarLote = async (alvo: number, dados: DadosMover) => {
    const refs = Array.from(sel).filter(r => estadoDe(r).etapa !== alvo);
    let ok = 0; const falhas: string[] = [];
    for (const ref of refs) {
      const meta = alvo === 9 ? { ...dados.meta, coresEntregues: dados.todasCores ? coresDe(ref) : [] } : dados.meta;
      const repil = alvo === 11 ? { ...dados.repil, prova: dados.repil?.prova || provaReprovadaDe(ref, "PRODUCAO") } : undefined;
      const err = await moverUm(ref, alvo, { ...dados, meta, repil });
      if (err) falhas.push(ref); else ok++;
    }
    sairDaSelecao();
    if (ok) success(`${ok} ${ok === 1 ? "ref movida" : "refs movidas"} para “${etapaInfo(alvo).t}”.`);
    if (falhas.length) showError(`Não foi possível mover: ${falhas.join(", ")}`);
  };

  if (loading) return <div className="plm-loading"><div className="plm-loading-spinner" /><span>Carregando...</span></div>;

  if (erro) return (
    <div className="apple-card p-6 max-w-[560px]">
      <h2 className="text-[15px] font-semibold mb-2">O Kanban de Fluxo precisa de uma atualização no banco</h2>
      <p className="text-[13px] text-[var(--label-secondary)] leading-relaxed">
        Rode o arquivo <b>supabase/037_fluxo_kanban.sql</b> no SQL Editor do Supabase e recarregue a página.
      </p>
      <p className="text-[11px] text-[var(--label-tertiary)] mt-3">Detalhe: {erro}</p>
    </div>
  );

  const noQuadro = itensAtivos.length ? filtrados.filter((r: any) => { const ref = String(r.ref).trim(); return itensAtivos.some(i => i.test(estadoDe(ref), ref)); }) : filtrados;
  const porEtapa: Record<number, any[]> = {};
  noQuadro.forEach((r: any) => { const n = estadoDe(String(r.ref).trim()).etapa; (porEtapa[n] ||= []).push(r); });
  const ponteiroFino = typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches;

  return (
    <div className="flex flex-col">
      {colecoes.length > 0 && (
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--label-tertiary)] mr-1">Coleção</span>
          <button onClick={() => setColecoesAtivas([])}
            className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-all border ${colecoesAtivas.length === 0 ? "bg-[var(--label-primary)] text-[var(--bg-primary)] border-[var(--label-primary)]" : "bg-transparent text-[var(--label-secondary)] border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
            Todas
          </button>
          {colecoes.map(col => (
            <button key={col} onClick={() => alternarColecao(col)}
              className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-all border ${colecoesAtivas.includes(col) ? "bg-[var(--system-blue)] text-white border-[var(--system-blue)]" : "bg-transparent text-[var(--label-secondary)] border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
              {col}
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2 mb-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px]">
          <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--label-tertiary)] pointer-events-none" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
          <input type="text" placeholder="Buscar referência, descrição, tecido, fornecedor..." value={search} onChange={e => setSearch(e.target.value)} className="apple-input w-full !pl-10 pr-3" />
        </div>
        <button onClick={() => setSf(!sf)} className={`apple-input flex items-center gap-2 cursor-pointer transition-all ${sf || ac > 0 ? "!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold" : ""}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>
          Filtros{ac > 0 && <span className="bg-[var(--system-blue)] text-white text-[10px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center">{ac}</span>}
        </button>
        <button type="button" onClick={() => selecionando ? sairDaSelecao() : setSelecionando(true)}
          className={`apple-input flex items-center gap-2 cursor-pointer transition-all ${selecionando ? "!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold" : ""}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/></svg>
          {selecionando ? "Cancelar seleção" : "Selecionar"}
        </button>
        <span className="text-[12px] text-[var(--label-secondary)] font-medium">
          {filtrados.length} ref(s){(ac > 0 || search || colecoesAtivas.length) ? ` de ${ativos.length}` : ""}
          {linxPronto && !linx && <span className="text-[var(--system-orange)]"> · Linx fora do ar: cadastro e pedido não avançam sozinhos agora</span>}
        </span>
      </div>

      {sf && (
        <div className="apple-card p-4 mb-4 bg-[var(--bg-secondary)]">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Filtrar por</span>
            {ac > 0 && <button onClick={() => { setFl({}); setSearch(""); }} className="text-[12px] text-[var(--system-blue)] font-medium">Limpar todos</button>}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
            {FC.map(c => (
              <div key={c.key}>
                <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">{c.label}</label>
                <MultiSelect value={fl[c.key] || []} options={uv(c.key)} onChange={v => sf2(c.key, v)} className="text-[12px] py-1.5" />
              </div>
            ))}
            <div>
              <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">Repilotagem / prova</label>
              <MultiSelect value={fl[FILTRO_REPIL] || []} options={REPIL_OPC} onChange={v => sf2(FILTRO_REPIL, v)} className="text-[12px] py-1.5" />
            </div>
            <div>
              <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">Mostruário</label>
              <MultiSelect value={fl[FILTRO_MOST] || []} options={MOST_OPC} onChange={v => sf2(FILTRO_MOST, v)} className="text-[12px] py-1.5" />
            </div>
          </div>
        </div>
      )}

      {ac > 0 && !sf && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {Object.entries(fl).map(([k, v]) => {
            if (!v.length) return null;
            const c = COLUMNS.find(x => x.key === k);
            return (
              <span key={k} className="inline-flex items-center gap-1 bg-blue-50 text-[var(--system-blue)] rounded-lg px-2.5 py-1 text-[12px] font-medium">
                <span className="text-blue-300">{c?.label || FILTRO_ROTULO[k]}:</span>{v.join(", ")}
                <button onClick={() => sf2(k, [])} className="ml-0.5 text-blue-300 hover:text-[var(--system-blue)]" aria-label={`Remover filtro ${c?.label || FILTRO_ROTULO[k]}`}>×</button>
              </span>
            );
          })}
        </div>
      )}

      {/* Mini dashboard do fluxo */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--label-tertiary)]">Resumo do fluxo</span>
        <button type="button" onClick={() => setMostrarResumo(v => !v)} className="text-[12px] text-[var(--system-blue)] font-medium">{mostrarResumo ? "Ocultar resumo" : "Mostrar resumo"}</button>
      </div>
      {mostrarResumo && (
        <div className="grid gap-3 mb-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          {RESUMO.map(g => (
            <div key={g.grupo} className="apple-card p-3" style={{ borderTop: `3px solid ${g.cor}` }}>
              <div className="text-[11px] font-bold uppercase tracking-[0.06em] mb-2" style={{ color: g.cor }}>{g.grupo}</div>
              <div className="flex flex-col gap-1">
                {g.itens.map(it => {
                  const n = filtrados.filter((x: any) => { const ref = String(x.ref).trim(); return it.test(estadoDe(ref), ref); }).length;
                  const pct = filtrados.length ? Math.round((n / filtrados.length) * 100) : 0;
                  const ativo = resumoAtivos.includes(it.key);
                  return (
                    <button key={it.key} type="button" onClick={() => alternarResumo(it.key)}
                      title={ativo ? "Tirar do filtro" : "Mostrar estas refs no quadro (dá para marcar vários)"}
                      className="text-left rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-secondary)]"
                      style={ativo ? { background: g.cor + "18", boxShadow: `inset 0 0 0 1.5px ${g.cor}` } : undefined}>
                      <div className="flex items-baseline gap-2">
                        <span className="text-[20px] font-bold tabnum tracking-[-0.02em]" style={{ color: n ? g.cor : "var(--label-quaternary)", minWidth: 34 }}>{n}</span>
                        <span className="text-[12px] text-[var(--label-primary)] font-medium flex-1">{it.label}</span>
                        <span className="text-[11px] text-[var(--label-tertiary)] tabnum">{pct}%</span>
                      </div>
                      <div className="h-[4px] rounded-full bg-[var(--bg-secondary)] overflow-hidden mt-1">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: g.cor }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {mostrarResumo && ([
        { titulo: "Piloto por fornecedor", rotulo: "Fornecedor", campo: "fornecedor", vazio: "Sem fornecedor", linhas: pilotoPorForn, aberto: mostrarPilotoForn, alternar: () => setMostrarPilotoForn(v => !v) },
        { titulo: "Piloto por grupo de produto", rotulo: "Grupo", campo: "grupo", vazio: "Sem grupo", linhas: pilotoPorGrupo, aberto: mostrarPilotoGrupo, alternar: () => setMostrarPilotoGrupo(v => !v) },
      ] as const).filter(b => b.linhas.length > 0).map(b => {
        const tot = b.linhas.reduce((s, l) => ({ total: s.total + l.total, semEnvio: s.semEnvio + l.semEnvio, aguardando: s.aguardando + l.aguardando, atrasado: s.atrasado + l.atrasado, entregue: s.entregue + l.entregue }), { total: 0, semEnvio: 0, aguardando: 0, atrasado: 0, entregue: 0 });
        const cor = FASES[0].cor;
        const num = (n: number, c?: string) => <span className="tabnum" style={{ color: n ? c : "var(--label-quaternary)" }}>{n}</span>;
        const filtrado = fl[b.campo] || [];
        const barra = (pct: number) => (
          <div className="flex items-center gap-2">
            <div className="h-[5px] flex-1 rounded-full bg-[var(--bg-secondary)] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: "#15803d" }} /></div>
            <span className="tabnum text-[11px] text-[var(--label-tertiary)] w-8 text-right">{pct}%</span>
          </div>
        );
        const pctTot = tot.total ? Math.round((tot.entregue / tot.total) * 100) : 0;
        return (
          <div key={b.campo} className="apple-card p-3 mb-4" style={{ borderTop: `3px solid ${cor}` }}>
            <button type="button" onClick={b.alternar} className="w-full flex items-center justify-between gap-2 text-left">
              <span className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: cor }}>{b.titulo}</span>
              <span className="text-[12px] text-[var(--label-secondary)] tabnum">
                <b style={{ color: "#15803d" }}>{tot.entregue}</b> entregues · <b style={{ color: cor }}>{tot.aguardando}</b> aguardando
                {tot.atrasado > 0 && <> · <b style={{ color: "#d70015" }}>{tot.atrasado}</b> atrasados</>} · {tot.semEnvio} sem envio
                <span className="ml-2 text-[var(--system-blue)] font-medium">{b.aberto ? "Ocultar" : `Ver por ${b.rotulo.toLowerCase()}`}</span>
              </span>
            </button>
            {b.aberto && (
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="text-[11px] text-[var(--label-tertiary)] uppercase tracking-[0.04em]">
                      <th className="text-left font-semibold py-1.5 pr-2">{b.rotulo}</th>
                      <th className="text-right font-semibold px-2">Refs</th>
                      <th className="text-right font-semibold px-2">Entregue</th>
                      <th className="text-right font-semibold px-2">Aguardando</th>
                      <th className="text-right font-semibold px-2">Atrasado</th>
                      <th className="text-right font-semibold px-2">Sem envio</th>
                      <th className="text-left font-semibold pl-2 min-w-[120px]">% entregue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.linhas.map(l => {
                      const pct = l.total ? Math.round((l.entregue / l.total) * 100) : 0;
                      const ativo = filtrado.length === 1 && filtrado[0] === l.forn;
                      const filtravel = l.forn !== b.vazio;
                      return (
                        <tr key={l.forn} onClick={() => filtravel && sf2(b.campo, ativo ? [] : [l.forn])}
                          title={filtravel ? (ativo ? `Tirar o filtro de ${b.rotulo.toLowerCase()}` : `Mostrar só este ${b.rotulo.toLowerCase()} no quadro`) : undefined}
                          className={`border-t border-[var(--separator)] ${filtravel ? "cursor-pointer hover:bg-[var(--bg-secondary)]" : ""}`}
                          style={ativo ? { background: cor + "14" } : undefined}>
                          <td className="py-1.5 pr-2 font-medium text-[var(--label-primary)]">{l.forn}</td>
                          <td className="text-right px-2 tabnum">{l.total}</td>
                          <td className="text-right px-2 font-semibold">{num(l.entregue, "#15803d")}</td>
                          <td className="text-right px-2 font-semibold">{num(l.aguardando, cor)}</td>
                          <td className="text-right px-2 font-semibold">{num(l.atrasado, "#d70015")}</td>
                          <td className="text-right px-2">{num(l.semEnvio, "var(--label-secondary)")}</td>
                          <td className="pl-2">{barra(pct)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[var(--separator-opaque)] font-bold">
                      <td className="py-1.5 pr-2 text-[var(--label-primary)]">Total</td>
                      <td className="text-right px-2 tabnum">{tot.total}</td>
                      <td className="text-right px-2">{num(tot.entregue, "#15803d")}</td>
                      <td className="text-right px-2">{num(tot.aguardando, cor)}</td>
                      <td className="text-right px-2">{num(tot.atrasado, "#d70015")}</td>
                      <td className="text-right px-2">{num(tot.semEnvio, "var(--label-secondary)")}</td>
                      <td className="pl-2">{barra(pctTot)}</td>
                    </tr>
                  </tfoot>
                </table>
                <p className="text-[11px] text-[var(--label-tertiary)] mt-2">Entregue = piloto recebida ou etapa posterior. Aguardando = desenvolvimento enviado (etapa 2); atrasado = previsão do piloto vencida. Sem envio = ainda em desenvolvimento. Segue os filtros e a coleção escolhidos; clique numa linha para filtrar o quadro.</p>
              </div>
            )}
          </div>
        );
      })}
      {mostrarResumo && ([
        { titulo: "Mostruário por fornecedor", rotulo: "Fornecedor", campo: "fornecedor", vazio: "Sem fornecedor" },
        { titulo: "Mostruário por grupo de produto", rotulo: "Grupo", campo: "grupo", vazio: "Sem grupo" },
      ] as const).map(b => (
        <PainelMostruario key={b.campo} {...b} refs={filtrados} estadoDe={estadoDe} mostInfoDe={mostInfoDe} hoje={hoje}
          filtrado={fl[b.campo] || []} onFiltrar={v => sf2(b.campo, v)} />
      ))}
      {mostrarResumo && (
        <PainelRepil refs={filtrados} estadoDe={estadoDe} statusPorRef={statusPorRef} hoje={hoje}
          onDetalhe={ref => setDetalhe(ref)} />
      )}
      {itensAtivos.length > 0 && (
        <div className="flex items-center gap-2 mb-3 text-[12px]">
          <span className="inline-flex items-center gap-1 bg-blue-50 text-[var(--system-blue)] rounded-lg px-2.5 py-1 font-medium">
            <span className="text-blue-300">Resumo:</span>{itensAtivos.map(i => i.label).join(", ")}
            <button onClick={() => setResumoAtivos([])} className="ml-0.5 text-blue-300 hover:text-[var(--system-blue)]" aria-label="Remover filtro do resumo">×</button>
          </span>
          <span className="text-[var(--label-tertiary)]">{noQuadro.length} de {filtrados.length}</span>
        </div>
      )}

      {selecionando && (
        <div className="sticky z-20 mb-3 apple-card px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border border-[var(--system-blue)]" style={{ top: 8 }}>
          <span className="text-[13px] font-semibold tabnum">{sel.size} {sel.size === 1 ? "selecionada" : "selecionadas"}</span>
          <button type="button" onClick={() => setSel(new Set(noQuadro.map((r: any) => String(r.ref).trim())))} className="text-[12px] font-medium text-[var(--system-blue)]">
            Selecionar todas as {noQuadro.length} visíveis
          </button>
          {sel.size > 0 && <button type="button" onClick={() => setSel(new Set())} className="text-[12px] font-medium text-[var(--label-secondary)]">Limpar</button>}
          <div className="flex-1" />
          <label htmlFor="fx-lote" className="text-[12px] text-[var(--label-secondary)]">Mover para</label>
          <select id="fx-lote" className="apple-select text-[12px] py-1.5 max-w-full" value="" disabled={!sel.size}
            onChange={e => { const v = Number(e.target.value); if (v) setDlgLote(v); }}>
            <option value="">{sel.size ? "Escolha a etapa…" : "Marque os cards primeiro"}</option>
            {ETAPAS.map(s => (
              <option key={s.n} value={s.n} disabled={!podeMoverPara(s.n, perm)}>{s.n}. {s.t}{podeMoverPara(s.n, perm) ? "" : ` · ${AREA_NOME[s.a]}`}</option>
            ))}
          </select>
        </div>
      )}

      {/* Quadro: rolagem lateral própria; no celular cada coluna quase ocupa a tela e encaixa. */}
      <div className="overflow-x-auto overflow-y-hidden pb-2" style={{ height: "max(520px, calc(100vh - 140px))", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}>
        <div className="flex gap-2.5 h-full" style={{ width: "max-content" }}>
          {ETAPAS.map(et => {
            const cards = porEtapa[et.n] || [];
            const areas = et.a === "EC" ? ["E", "C"] : [et.a];
            const fase = faseDe(et.n);
            return (
              <section key={et.n} aria-label={et.t}
                onDragOver={e => { if (arrastando) { e.preventDefault(); setSobre(et.n); } }}
                onDragLeave={() => setSobre(s => s === et.n ? null : s)}
                onDrop={e => { e.preventDefault(); const ref = arrastando; setArrastando(null); setSobre(null); if (ref && estadoDe(ref).etapa !== et.n) abrirMover(ref, et.n); }}
                className="flex flex-col rounded-[14px] overflow-hidden w-[calc(100vw-56px)] sm:w-[272px]"
                style={{ scrollSnapAlign: "start", maxHeight: "100%", background: `${fase.cor}0f`, borderTop: `3px solid ${fase.cor}`, outline: sobre === et.n ? `2px dashed ${fase.cor}` : undefined, outlineOffset: -2 }}>
                <div className="px-3 pt-2 pb-2" style={{ background: `${fase.cor}14` }}>
                  <div className="text-[10px] font-bold uppercase tracking-[0.06em] mb-1 ml-6" style={{ color: fase.cor }}>{fase.nome}</div>
                  <div className="flex items-start gap-2">
                    <span className="text-[11px] font-bold tabnum pt-[2px]" style={{ color: fase.cor }}>{String(et.n).padStart(2, "0")}</span>
                    <span className="flex-1 text-[13px] font-semibold leading-tight">{et.t}</span>
                    <span className="text-[12px] text-[var(--label-secondary)] tabnum bg-[var(--bg-primary)] rounded-full px-2">{cards.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5 ml-6">
                    {areas.map(a => <span key={a} className="text-[10px] font-semibold px-2 py-[1px] rounded-full bg-[var(--bg-primary)] text-[var(--label-secondary)] border border-[var(--separator)]">{AREA_NOME[a as "E" | "C"]}</span>)}
                    {et.auto && et.n !== 1 && <span title={et.auto} className="text-[10px] font-semibold px-2 py-[1px] rounded-full bg-[rgba(0,122,255,0.10)] text-[var(--system-blue)]">automático</span>}
                  </div>
                  {selecionando && cards.length > 0 && (() => {
                    const refsCol = cards.map((r: any) => String(r.ref).trim());
                    const todas = refsCol.every((r: string) => sel.has(r));
                    return (
                      <button type="button" className="text-[11.5px] font-semibold mt-1.5 ml-6" style={{ color: fase.cor }}
                        onClick={() => setSel(prev => { const n = new Set(prev); refsCol.forEach((r: string) => todas ? n.delete(r) : n.add(r)); return n; })}>
                        {todas ? "Desmarcar coluna" : `Selecionar coluna (${cards.length})`}
                      </button>
                    );
                  })()}
                </div>
                <div className="flex-1 overflow-y-auto px-2 pb-2.5 flex flex-col gap-2 min-h-[40px]">
                  {cards.length === 0 && <div className="text-[12px] text-[var(--label-tertiary)] text-center py-4">Nenhuma ref nesta etapa</div>}
                  {cards.map((r: any) => (
                    <Cartao key={r.ref} row={r} mapa={mapa[String(r.ref).trim()]} cores={coresDe(String(r.ref).trim())} most={mostInfoDe(r)}
                      estado={estadoDe(String(r.ref).trim())} hoje={hoje} perm={perm} arrastavel={!!ponteiroFino}
                      onDragStart={() => setArrastando(String(r.ref).trim())} onDragEnd={() => { setArrastando(null); setSobre(null); }}
                      onAvancar={(alvo) => abrirMover(String(r.ref).trim(), alvo)} onDetalhe={() => setDetalhe(String(r.ref).trim())}
                      selecionando={selecionando} marcado={sel.has(String(r.ref).trim())} onAlternar={() => alternar(String(r.ref).trim())}
                      onPrevisao={() => setDlgPrev(String(r.ref).trim())} onRepil={() => setDlgRepil(String(r.ref).trim())}
                      onPilotoReprovado={() => abrirMover(String(r.ref).trim(), 2, true)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {dlg && (
        <DialogoMover ref_={dlg.ref} alvo={dlg.alvo} row={ativos.find((r: any) => String(r.ref).trim() === dlg.ref)} estado={estadoDe(dlg.ref)}
          cores={coresDe(dlg.ref)} hoje={hoje} repilPiloto={dlg.repilPiloto}
          provaSugerida={dlg.alvo === 11 ? provaReprovadaDe(dlg.ref, "PRODUCAO") : dlg.repilPiloto ? provaReprovadaDe(dlg.ref, "PILOTO") : undefined}
          onCancel={() => setDlg(null)} onConfirm={dados => confirmarMover(dlg.ref, dlg.alvo, dados)} />
      )}
      {dlgLote && (
        <DialogoMover ref_="" lote={Array.from(sel).filter(r => estadoDe(r).etapa !== dlgLote).length} alvo={dlgLote} row={null} estado={{ ref: "", etapa: 0, ciclo: 1, desde: null, meta: {} }}
          cores={[]} hoje={hoje} onCancel={() => setDlgLote(null)} onConfirm={dados => confirmarLote(dlgLote, dados)} />
      )}
      {dlgPrev && CAMPO_PREVISAO[estadoDe(dlgPrev).etapa] && (
        <DialogoPrevisao ref_={dlgPrev} row={ativos.find((r: any) => String(r.ref).trim() === dlgPrev)} estado={estadoDe(dlgPrev)} hoje={hoje}
          onCancel={() => setDlgPrev(null)} onSalvar={v => salvarPrevisao(dlgPrev, v)} />
      )}
      {dlgRepil && repilAberta(estadoDe(dlgRepil)) && (
        <DialogoRepil ref_={dlgRepil} row={ativos.find((r: any) => String(r.ref).trim() === dlgRepil)} repil={repilAberta(estadoDe(dlgRepil))!} hoje={hoje}
          onCancel={() => setDlgRepil(null)} onSalvar={(patch, obs) => salvarRepil(dlgRepil, patch, obs)} />
      )}
      {detalhe && (
        <Detalhe ref_={detalhe} row={ativos.find((r: any) => String(r.ref).trim() === detalhe)} mapa={mapa[detalhe]} cores={coresDe(detalhe)}
          estado={estadoDe(detalhe)} eventos={eventos.filter(e => String(e.produto_ref).trim() === detalhe)} perm={perm}
          onClose={() => setDetalhe(null)} onMover={alvo => abrirMover(detalhe, alvo)}
          onPrevisao={() => { setDlgPrev(detalhe); setDetalhe(null); }}
          onRepil={() => { setDlgRepil(detalhe); setDetalhe(null); }} hoje={hoje}
          onOpenFicha={onOpenFicha ? (row) => { setDetalhe(null); onOpenFicha(row); } : undefined} />
      )}
      <ToastContainer />
    </div>
  );
}

/* ── card (mesmas informações do Mapa de Coleção) ── */
function Cartao({ most, row, mapa, cores, estado, hoje, perm, arrastavel, onDragStart, onDragEnd, onAvancar, onDetalhe, selecionando, marcado, onAlternar, onPrevisao, onRepil, onPilotoReprovado }: {
  most?: MostInfo; row: any; mapa: any; cores: string[]; estado: FluxoEstado; hoje: string; perm: PermFluxo; arrastavel: boolean;
  onDragStart: () => void; onDragEnd: () => void; onAvancar: (alvo: number) => void; onDetalhe: () => void;
  selecionando: boolean; marcado: boolean; onAlternar: () => void; onPrevisao: () => void; onRepil: () => void; onPilotoReprovado: () => void;
}) {
  const repil = repilAberta(estado);
  const img = mapa?.imagem_url || mapa?.imagem_frente || mapa?.imagem_modelo || "";
  const tecido = row.tecido || mapa?.tecido || "";
  const comp = row.composicao || mapa?.composicao || "";
  const fornTec = row.forn_tecido || mapa?.forn_tecido || "";
  const dias = estado.desde ? diasEntre(estado.desde, hoje) : null;
  const prox = estado.etapa < TOTAL_ETAPAS ? estado.etapa + 1 : null;
  const pode = prox ? podeMoverPara(prox, perm) : false;
  const tags: { t: string; tom?: "ok" | "warn" | "bad" }[] = [];
  if (dias !== null) tags.push({ t: `${dias} ${dias === 1 ? "dia" : "dias"} aqui`, tom: dias > 14 ? "bad" : dias > 7 ? "warn" : undefined });
  if (estado.ciclo > 1) tags.push({ t: `Repilotagem ${estado.ciclo}`, tom: "warn" });
  if (estado.etapa >= 9 && estado.meta.coresEntregues && cores.length) {
    const n = estado.meta.coresEntregues.length;
    tags.push({ t: `${n} de ${cores.length} ${cores.length === 1 ? "cor entregue" : "cores entregues"}`, tom: n < cores.length ? "warn" : "ok" });
  }
  if (estado.etapa === 19 && estado.meta.preEntrega) {
    const p = prazoPreProducao(estado.meta.preEntrega, hoje);
    tags.push({ t: `Prazo ${fmtBR(p.de).slice(0, 5)}–${fmtBR(p.ate).slice(0, 5)}${p.situacao === "vencido" ? " · vencido" : ""}`, tom: p.situacao === "vencido" ? "bad" : p.situacao === "atencao" ? "warn" : "ok" });
  }
  const TOM: Record<string, string> = { ok: "bg-[rgba(52,199,89,0.14)] text-[#248a3d]", warn: "bg-[rgba(255,159,10,0.16)] text-[#b26a00]", bad: "bg-[rgba(255,59,48,0.12)] text-[#d70015]" };

  return (
    <article draggable={arrastavel && !selecionando} onDragStart={e => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }} onDragEnd={onDragEnd}
      onClickCapture={selecionando ? (e => { e.preventDefault(); e.stopPropagation(); onAlternar(); }) : undefined}
      aria-selected={selecionando ? marcado : undefined}
      className="relative bg-[var(--bg-primary)] rounded-[11px] border overflow-hidden shrink-0"
      style={{ boxShadow: marcado ? "0 0 0 2px var(--system-blue)" : "0 1px 3px rgba(0,0,0,0.06)", borderColor: marcado ? "var(--system-blue)" : "var(--separator)", cursor: selecionando ? "pointer" : arrastavel ? "grab" : undefined }}>
      {selecionando && (
        <span aria-hidden className="absolute top-2 right-2 z-[3] w-[22px] h-[22px] rounded-full flex items-center justify-center border-2"
          style={{ background: marcado ? "var(--system-blue)" : "rgba(255,255,255,0.9)", borderColor: marcado ? "var(--system-blue)" : "#c7c7cc" }}>
          {marcado && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10"/></svg>}
        </span>
      )}
      <button type="button" onClick={onDetalhe} aria-label={`Detalhes da ${row.ref}`}
        className="relative w-full flex items-center justify-center bg-white border-b border-[var(--separator)]" style={{ aspectRatio: "4 / 3", cursor: "zoom-in" }}>
        <TecidoSwatch url={mapa?.tecido_imagem} nome={tecido} size={36} />
        {img
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={img} alt={row.ref} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain", padding: 4 }} />
          : <span className="text-[11px] text-[#aeaeb2]">Sem imagem</span>}
      </button>
      <div className="px-2.5 pt-2 pb-2.5 flex flex-col gap-1">
        {/* Referência, nome e fornecedor sempre visíveis, mesmo sem cadastro completo */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-bold tabnum">{row.ref}</span>
          <button type="button" onClick={onDetalhe} className="text-[11px] font-semibold text-[var(--system-blue)]">Detalhes</button>
        </div>
        <div className="text-[12px] leading-snug text-[var(--label-primary)]" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {row.desc || row.descricao || <span className="text-[var(--label-tertiary)]">Sem descrição</span>}
        </div>
        <div className={`text-[11px] font-semibold ${row.fornecedor ? "text-[var(--system-blue)]" : "text-[var(--label-tertiary)]"}`}>{row.fornecedor || "Sem fornecedor"}</div>
        {(tecido || comp) && <div className="text-[10.5px] text-[var(--label-secondary)] leading-snug">{[tecido, comp].filter(Boolean).join(" · ")}</div>}
        {fornTec && <div className="text-[10.5px] text-[var(--label-tertiary)]">{fornTec}</div>}
        {cores.length > 0 && (
          <div className="flex flex-wrap gap-[3px] mt-0.5">
            {cores.map(c => <span key={c} className="text-[9.5px] font-semibold px-1.5 py-[1px] rounded border border-[var(--separator)] bg-[var(--bg-secondary)] text-[var(--label-secondary)] whitespace-nowrap">{c}</span>)}
          </div>
        )}
        {CAMPO_PREVISAO[estado.etapa] && estado.etapa !== 19 && !repil && (() => {
          const c = CAMPO_PREVISAO[estado.etapa];
          const v = estado.meta[c.meta] as string | undefined;
          const atr = !!v && v < hoje;
          const podeEditar = podeMoverPara(estado.etapa, perm);
          return (
            <button type="button" disabled={!podeEditar} onClick={onPrevisao}
              title={podeEditar ? "Informar ou alterar a previsão" : `Só ${AREA_NOME[etapaInfo(estado.etapa).a]} altera`}
              className={`self-start mt-1 text-[10.5px] font-semibold px-1.5 py-[2px] rounded-md tabnum inline-flex items-center gap-1 disabled:cursor-default ${atr ? TOM.bad : v ? "bg-[var(--bg-secondary)] text-[var(--label-secondary)]" : "border border-dashed border-[var(--separator-opaque)] text-[var(--system-blue)]"}`}>
              {v ? `${estado.etapa === 2 ? "Piloto" : "Mostr."} prev. ${fmtBR(v)}${atr ? " · atrasado" : ""}` : "+ Informar previsão"}
              {v && podeEditar && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>}
            </button>
          );
        })()}
        {most && most.total > 0 && estado.etapa >= 5 && estado.etapa <= 9 && (
          most.tipo
            ? <span className="self-start mt-1 text-[10px] font-bold px-1.5 py-[2px] rounded-md" style={{ background: MOST_TOM[most.tipo].bg, color: MOST_TOM[most.tipo].color }}
                title={most.tipo === "PARCIAL" ? `Pedir: ${most.pedir.join(", ")}` : undefined}>{MOST_RESUMO[most.tipo]}{most.sem ? ` · ${most.sem} sem definir` : ""}</span>
            : <span className="self-start mt-1 text-[10px] font-semibold px-1.5 py-[2px] rounded-md border border-dashed border-[#E0A800] text-[#8A5A00]">Mostruário: pedir, usar antigo ou bandeira de cor?</span>
        )}
        {repil && (() => {
          // Repilotando: previsão (vermelho se vencida) ou "recebida, aguardando prova".
          const atr = repilAtrasada(repil, hoje);
          const etEdita = repil.tipo === "PILOTO" ? 2 : 11;
          const podeEditar = podeMoverPara(etEdita, perm);
          const nome = repil.tipo === "PILOTO" ? "Repil. piloto" : "Repil.";
          return (
            <button type="button" disabled={!podeEditar} onClick={onRepil}
              title={podeEditar ? "Prova, previsão e chegada da repilotagem" : `Só ${AREA_NOME[etapaInfo(etEdita).a]} altera`}
              className={`self-start mt-1 text-[10.5px] font-semibold px-1.5 py-[2px] rounded-md tabnum inline-flex items-center gap-1 disabled:cursor-default ${repil.recebida ? "bg-[rgba(0,122,255,0.10)] text-[var(--system-blue)]" : atr ? TOM.bad : TOM.warn}`}>
              {repil.recebida ? `${nome} recebida ${fmtBR(repil.recebida).slice(0, 5)} · aguardando prova` : `${nome} prev. ${fmtBR(repil.prev)}${atr ? " · atrasada" : ""}`}
              {podeEditar && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>}
            </button>
          );
        })()}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {tags.map(t => <span key={t.t} className={`text-[10.5px] font-semibold px-1.5 py-[2px] rounded-md tabnum ${t.tom ? TOM[t.tom] : "bg-[var(--bg-secondary)] text-[var(--label-secondary)]"}`}>{t.t}</span>)}
          </div>
        )}
        {selecionando ? null : prox ? (
          <div className="flex items-center gap-2 mt-1.5">
            <button type="button" disabled={!pode} onClick={() => onAvancar(prox)}
              className="apple-btn-primary text-[12px] py-1 px-2.5 disabled:opacity-40 disabled:cursor-not-allowed">
              {prox === 11 ? "Resultado da prova ▸" : "Avançar ▸"}
            </button>
            {!pode
              ? <span className="text-[10.5px] text-[var(--label-tertiary)] leading-tight">{AREA_NOME[etapaInfo(prox).a]} move para “{etapaInfo(prox).t}”</span>
              : etapaInfo(prox).auto && <span className="text-[10.5px] text-[var(--label-tertiary)] leading-tight">Também avança sozinho</span>}
          </div>
        ) : null}
        {!selecionando && (estado.etapa === 3 || estado.etapa === 4) && podeMoverPara(2, perm) ? (
          <button type="button" onClick={onPilotoReprovado} className="self-start text-[11px] font-semibold text-[#b26a00] mt-0.5">↺ Piloto reprovado — repilotar</button>
        ) : null}
        {selecionando || prox ? null : <span className="text-[10.5px] font-semibold px-1.5 py-[2px] rounded-md self-start bg-[rgba(52,199,89,0.14)] text-[#248a3d] mt-1">Concluído</span>}
      </div>
    </article>
  );
}

/* ── diálogo de mudança de etapa ── */
function Folha({ titulo, sub, children, onClose }: { titulo: string; sub?: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-black/35 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onClick={e => e.stopPropagation()}
        className="bg-[var(--bg-primary)] w-full sm:max-w-[460px] max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-5 flex flex-col gap-4"
        style={{ paddingBottom: "calc(20px + env(safe-area-inset-bottom, 0px))" }}>
        <div>
          <h2 className="text-[16px] font-semibold leading-snug">{titulo}</h2>
          {sub && <p className="text-[12.5px] text-[var(--label-secondary)] mt-0.5">{sub}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

const Rotulo = ({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) =>
  <label htmlFor={htmlFor} className="text-[11px] uppercase tracking-[0.05em] text-[var(--label-secondary)] font-semibold">{children}</label>;

function DialogoMover({ ref_, alvo, row, estado, cores, hoje, onCancel, onConfirm, lote, provaSugerida, repilPiloto = false }: {
  ref_: string; alvo: number; row: any; estado: FluxoEstado; cores: string[]; hoje: string; lote?: number; provaSugerida?: string; repilPiloto?: boolean;
  onCancel: () => void; onConfirm: (d: { data: string; meta: Partial<FluxoMeta>; todasCores?: boolean; repil?: DadosRepil }) => Promise<void>;
}) {
  // Repilotagem (produção = 11, piloto = "Piloto reprovado"): data da prova
  // reprovada e previsão = prova + 30 dias, que acompanha a prova até alguém
  // mexer nela.
  const comRepil = alvo === 11 || repilPiloto;
  const [repilProva, setRepilProva] = useState(provaSugerida || "");
  const [repilPrev, setRepilPrev] = useState("");
  const [todasCores, setTodasCores] = useState(true);
  const et = etapaInfo(alvo);
  const [data, setData] = useState(hoje);
  const [prev, setPrev] = useState("");
  const [marcadas, setMarcadas] = useState<string[]>(estado.meta.coresEntregues?.length ? estado.meta.coresEntregues : cores);
  const [preEntrega, setPreEntrega] = useState(hoje);
  const [salvando, setSalvando] = useState(false);
  const prazo = preEntrega ? prazoPreProducao(preEntrega, hoje) : null;
  const bloqueado = salvando || !data || lote === 0;

  const confirmar = async () => {
    setSalvando(true);
    const meta: Partial<FluxoMeta> = {};
    if (et.ask === "prevPiloto" && !repilPiloto) meta.prevPiloto = prev || undefined;
    if (et.ask === "prevMost") meta.prevMost = prev || undefined;
    if (et.ask === "cores") meta.coresEntregues = marcadas;
    if (et.ask === "preprod") meta.preEntrega = preEntrega;
    const repil: DadosRepil | undefined = comRepil
      ? { tipo: repilPiloto ? "PILOTO" : undefined, prova: repilProva || (lote !== undefined ? undefined : data), prev: repilPrev || undefined }
      : undefined;
    await onConfirm({ data, meta, todasCores, repil });
    setSalvando(false);
  };

  return (
    <Folha titulo={repilPiloto ? "Piloto reprovado — repilotar" : `${String(alvo).padStart(2, "0")} · ${et.t}`} onClose={onCancel}
      sub={lote !== undefined
        ? (lote ? `${lote} ${lote === 1 ? "ref selecionada" : "refs selecionadas"} · mesma data e mesmas respostas para todas` : "As refs selecionadas já estão nesta etapa.")
        : `${ref_} · ${row?.desc || row?.descricao || ""}`}>
      <div className="flex flex-col gap-1.5">
        <Rotulo htmlFor="fx-data">Data da mudança</Rotulo>
        <input id="fx-data" type="date" value={data} max={hoje} onChange={e => setData(e.target.value)} className="apple-input" />
        <p className="text-[12px] text-[var(--label-secondary)]">Vem com a data de hoje. Corrija se aconteceu antes.</p>
      </div>
      {comRepil && (() => {
        const provaEf = repilProva || (lote !== undefined ? "" : data);
        const prevEf = repilPrev || (provaEf ? prevPadraoRepil(provaEf) : "");
        return (
          <div className="flex flex-col gap-3 rounded-xl px-3 py-3 bg-[rgba(255,159,10,0.10)]">
            <div className="flex flex-col gap-1.5">
              <Rotulo htmlFor="fx-rp-prova">Data da prova reprovada</Rotulo>
              <input id="fx-rp-prova" type="date" value={provaEf} max={hoje} onChange={e => setRepilProva(e.target.value)} className="apple-input" />
              {lote !== undefined && !repilProva && <p className="text-[12px] text-[var(--label-secondary)]">Em branco: usa a prova reprovada da ficha de cada ref (ou a data da mudança).</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Rotulo htmlFor="fx-rp-prev">Previsão de entrega da repilotagem</Rotulo>
              <input id="fx-rp-prev" type="date" value={prevEf} onChange={e => setRepilPrev(e.target.value)} className="apple-input" />
              <p className="text-[12px] text-[var(--label-secondary)]">
                Padrão: {PRAZO_REPIL_DIAS} dias depois da prova{provaEf ? ` (${fmtBR(prevPadraoRepil(provaEf))})` : ""}. Altere se o fornecedor passar outra data.
                {repilPrev && <button type="button" onClick={() => setRepilPrev("")} className="ml-1.5 font-semibold text-[var(--system-blue)]">Voltar ao padrão</button>}
              </p>
            </div>
            {repilPiloto && <p className="text-[12px] text-[var(--label-secondary)]">O card volta para “02 · AGUARDANDO PILOTO”. Quando a nova piloto chegar, avance para “03 · PILOTO RECEBIDA” — essa é a data de recebimento da repilotagem.</p>}
          </div>
        );
      })()}
      {(et.ask === "prevPiloto" || et.ask === "prevMost") && !repilPiloto && (
        <div className="flex flex-col gap-1.5">
          <Rotulo htmlFor="fx-prev">{et.ask === "prevPiloto" ? "Previsão de entrega do piloto" : "Previsão de entrega do mostruário"}</Rotulo>
          <input id="fx-prev" type="date" value={prev} onChange={e => setPrev(e.target.value)} className="apple-input" />
          <p className="text-[12px] text-[var(--label-secondary)]">Opcional. Se ainda não tiver, deixe em branco e informe depois pelo card.</p>
        </div>
      )}
      {et.ask === "cores" && lote !== undefined && (
        <label className="flex items-center gap-2 text-[13px] px-3 py-2 rounded-lg bg-[var(--bg-secondary)]">
          <input type="checkbox" checked={todasCores} onChange={e => setTodasCores(e.target.checked)} />
          Todas as cores da ficha chegaram
        </label>
      )}
      {et.ask === "cores" && lote === undefined && (
        <div className="flex flex-col gap-1.5">
          <Rotulo>Quais cores chegaram?</Rotulo>
          {cores.length ? (
            <div className="flex flex-col gap-1.5">
              {cores.map(c => (
                <label key={c} className="flex items-center gap-2 text-[13px] px-3 py-2 rounded-lg bg-[var(--bg-secondary)]">
                  <input type="checkbox" checked={marcadas.includes(c)} onChange={e => setMarcadas(m => e.target.checked ? [...m, c] : m.filter(x => x !== c))} />
                  {c}
                </label>
              ))}
            </div>
          ) : <p className="text-[12px] text-[var(--label-secondary)]">A ficha ainda não tem cores no 1º tecido.</p>}
          <p className="text-[12px] text-[var(--label-secondary)]">As que não chegaram ficam pendentes no card.</p>
        </div>
      )}
      {et.ask === "preprod" && (
        <div className="flex flex-col gap-1.5">
          <Rotulo htmlFor="fx-pre">Data de entrega da pré-produção</Rotulo>
          <input id="fx-pre" type="date" value={preEntrega} onChange={e => setPreEntrega(e.target.value)} className="apple-input" />
          {prazo && <p className="text-[12px] text-[var(--label-secondary)]">Prazo: de {fmtBR(prazo.de)} a {fmtBR(prazo.ate)} (3 a 5 dias úteis inteiros depois da entrega).</p>}
        </div>
      )}
      {alvo === 11 && (
        <p className="text-[12px] text-[var(--label-secondary)]">Abre o ciclo {lote !== undefined ? "seguinte de cada ref" : estado.ciclo + 1} de prova de produção, sem apagar as datas do anterior. Quando a nova prova ganhar data na ficha, o card volta sozinho para “PROVA DE PRODUÇÃO”.</p>
      )}
      {et.auto && et.n !== 1 && <p className="text-[12px] text-[var(--label-secondary)]"><b>Esta etapa também avança sozinha:</b> {et.auto.replace(/^[^:]+: /, "")}.</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="apple-btn-secondary text-[13px]">Cancelar</button>
        <button type="button" onClick={confirmar} disabled={bloqueado} className="apple-btn-primary text-[13px] disabled:opacity-40">{salvando ? "Movendo…" : lote ? `Mover ${lote}` : "Mover"}</button>
      </div>
    </Folha>
  );
}

function DialogoPrevisao({ ref_, row, estado, hoje, onCancel, onSalvar }: {
  ref_: string; row: any; estado: FluxoEstado; hoje: string; onCancel: () => void; onSalvar: (v: string) => Promise<void>;
}) {
  const campo = CAMPO_PREVISAO[estado.etapa];
  const atual = (estado.meta[campo.meta] as string | undefined) || "";
  const [v, setV] = useState(atual);
  const [salvando, setSalvando] = useState(false);
  const prazo = estado.etapa === 19 && v ? prazoPreProducao(v, hoje) : null;
  return (
    <Folha titulo={campo.rotulo} sub={`${ref_} · ${row?.desc || row?.descricao || ""}`} onClose={onCancel}>
      <div className="flex flex-col gap-1.5">
        <Rotulo htmlFor="fx-prev-ed">{atual ? `Atual: ${fmtBR(atual)}` : "Ainda não informada"}</Rotulo>
        <input id="fx-prev-ed" type="date" value={v} onChange={e => setV(e.target.value)} className="apple-input" />
        {prazo && <p className="text-[12px] text-[var(--label-secondary)]">Prazo: de {fmtBR(prazo.de)} a {fmtBR(prazo.ate)}.</p>}
        <p className="text-[12px] text-[var(--label-secondary)]">A mudança fica registrada no histórico do card.</p>
      </div>
      <div className="flex justify-end gap-2">
        {atual && <button type="button" disabled={salvando} onClick={async () => { setSalvando(true); await onSalvar(""); setSalvando(false); }} className="apple-btn-secondary text-[13px] mr-auto">Apagar</button>}
        <button type="button" onClick={onCancel} className="apple-btn-secondary text-[13px]">Cancelar</button>
        <button type="button" disabled={salvando || !v || v === atual} onClick={async () => { setSalvando(true); await onSalvar(v); setSalvando(false); }} className="apple-btn-primary text-[13px] disabled:opacity-40">{salvando ? "Salvando…" : "Salvar"}</button>
      </div>
    </Folha>
  );
}

function Detalhe({ ref_, row, mapa, cores, estado, eventos, perm, onClose, onMover, onOpenFicha, onPrevisao, onRepil, hoje }: {
  ref_: string; row: any; mapa: any; cores: string[]; estado: FluxoEstado; eventos: FluxoEvento[]; perm: PermFluxo;
  onClose: () => void; onMover: (alvo: number) => void; onOpenFicha?: (row: any) => void; onPrevisao: () => void; onRepil: () => void; hoje: string;
}) {
  const repil = repilAberta(estado);
  const historicoRepil = repilotagensDe(estado);
  const campoPrev = CAMPO_PREVISAO[estado.etapa];
  const valorPrev = campoPrev ? (estado.meta[campoPrev.meta] as string | undefined) : undefined;
  const img = mapa?.imagem_url || mapa?.imagem_frente || mapa?.imagem_modelo || "";
  const hist = [...eventos].reverse();
  return (
    <Folha titulo={`${ref_} · ${row?.desc || row?.descricao || "Sem descrição"}`} sub={`${row?.fornecedor || "Sem fornecedor"} · etapa ${estado.etapa}: ${etapaInfo(estado.etapa).t}`} onClose={onClose}>
      {img && (
        <div className="relative rounded-xl border border-[var(--separator)] bg-white flex items-center justify-center" style={{ aspectRatio: "4 / 3" }}>
          <TecidoSwatch url={mapa?.tecido_imagem} nome={row?.tecido} size={52} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt={ref_} style={{ width: "100%", height: "100%", objectFit: "contain", padding: 6 }} />
        </div>
      )}
      <div className="text-[12.5px] text-[var(--label-secondary)] leading-relaxed">
        {[row?.tecido, row?.composicao, row?.forn_tecido].filter(Boolean).join(" · ")}
        {cores.length > 0 && <div>Cores: {cores.join(", ")}</div>}
        {estado.meta.coresEntregues && <div>Mostruário entregue: {estado.meta.coresEntregues.join(", ") || "nenhuma cor"}</div>}
        {campoPrev && !repil && (
          <div className="flex items-center gap-2 mt-1">
            <span>{campoPrev.rotulo}: <b className="text-[var(--label-primary)]">{valorPrev ? fmtBR(valorPrev) : "não informada"}</b></span>
            {podeMoverPara(estado.etapa, perm) && <button type="button" onClick={onPrevisao} className="text-[12px] font-semibold text-[var(--system-blue)]">{valorPrev ? "Alterar" : "Informar"}</button>}
          </div>
        )}
        {historicoRepil.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-0.5">
            {historicoRepil.map(r => {
              const aberta = !!repil && r.tipo === repil.tipo && r.n === repil.n;
              return (
                <div key={`${r.tipo}${r.n}`} className="flex flex-wrap items-center gap-x-2">
                  <span>{aberta ? "🟠 " : ""}{r.n}ª repilotagem de {REPIL_TIPO_NOME[r.tipo].toLowerCase()}: prova reprovada <b className="text-[var(--label-primary)]">{fmtBR(r.prova)}</b> · prev. <b className={repilAtrasada(r, hoje) ? "text-[#d70015]" : "text-[var(--label-primary)]"}>{fmtBR(r.prev)}</b>
                    {r.recebida ? <> · recebida <b className="text-[var(--label-primary)]">{fmtBR(r.recebida)}</b></> : " · não chegou"}
                    {r.novaProva && <> · nova prova <b className="text-[var(--label-primary)]">{fmtBR(r.novaProva)}</b></>}</span>
                  {aberta && podeMoverPara(r.tipo === "PILOTO" ? 2 : 11, perm) && <button type="button" onClick={onRepil} className="text-[12px] font-semibold text-[var(--system-blue)]">Alterar</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Rotulo>Histórico</Rotulo>
        {hist.length ? (
          <ol className="flex flex-col">
            {hist.map((h, i) => (
              <li key={i} className="grid gap-2.5 py-1.5 border-b border-[var(--separator)] last:border-0 text-[12.5px]" style={{ gridTemplateColumns: "76px 1fr" }}>
                <span className="tabnum text-[var(--label-secondary)] text-[11.5px]">{fmtBR(h.data)}</span>
                <span>{h.etapa}. {etapaInfo(h.etapa).t}{h.ciclo > 1 ? ` (ciclo ${h.ciclo})` : ""}
                  <span className="block text-[11.5px] text-[var(--label-secondary)]">{h.auto ? "Automático" : h.por}{h.obs ? ` · ${h.obs}` : ""}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : <p className="text-[12px] text-[var(--label-secondary)]">Nenhum movimento ainda. A ref está no início do fluxo.</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Rotulo htmlFor="fx-mv">Mover para outra etapa</Rotulo>
        <select id="fx-mv" className="apple-select" value="" onChange={e => { const v = Number(e.target.value); if (v) onMover(v); }}>
          <option value="">Escolha…</option>
          {ETAPAS.filter(s => s.n !== estado.etapa).map(s => (
            <option key={s.n} value={s.n} disabled={!podeMoverPara(s.n, perm)}>{s.n}. {s.t}{podeMoverPara(s.n, perm) ? "" : ` · ${AREA_NOME[s.a]}`}</option>
          ))}
        </select>
        <p className="text-[12px] text-[var(--label-secondary)]">Para pular ou voltar etapas. As de outra área aparecem bloqueadas.</p>
      </div>
      <div className="flex justify-end gap-2">
        {onOpenFicha && row && <button type="button" onClick={() => onOpenFicha(row)} className="apple-btn-secondary text-[13px]">Abrir ficha</button>}
        <button type="button" onClick={onClose} className="apple-btn-primary text-[13px]">Fechar</button>
      </div>
    </Folha>
  );
}

/* ── repilotagem em aberto: prova, previsão e chegada ── */
function DialogoRepil({ ref_, row, repil, hoje, onCancel, onSalvar }: {
  ref_: string; row: any; repil: Repil; hoje: string; onCancel: () => void; onSalvar: (patch: Partial<Repil>, obs: string) => Promise<void>;
}) {
  const [prova, setProva] = useState(repil.prova);
  const [prev, setPrev] = useState(repil.prev || prevPadraoRepil(repil.prova));
  const [chegou, setChegou] = useState(!!repil.recebida);
  const [recebida, setRecebida] = useState(repil.recebida || hoje);
  const [salvando, setSalvando] = useState(false);
  const piloto = repil.tipo === "PILOTO";
  const padrao = prova ? prevPadraoRepil(prova) : "";
  const salvar = async () => {
    setSalvando(true);
    const patch: Partial<Repil> = { prova, prev };
    const partes: string[] = [];
    if (prova !== repil.prova) partes.push(`prova reprovada ${fmtBR(prova)}`);
    if (prev !== repil.prev) partes.push(`previsão ${fmtBR(prev)}`);
    if (!piloto) {
      const rec = chegou ? recebida : undefined;
      patch.recebida = rec;
      if (rec !== repil.recebida) partes.push(rec ? `recebida em ${fmtBR(rec)}` : "chegada desmarcada");
    }
    await onSalvar(patch, `Repilotagem de ${REPIL_TIPO_NOME[repil.tipo].toLowerCase()}: ${partes.join(" · ") || "sem mudança"}`);
    setSalvando(false);
  };
  return (
    <Folha titulo={`${repil.n}ª repilotagem de ${REPIL_TIPO_NOME[repil.tipo].toLowerCase()}`} sub={`${ref_} · ${row?.desc || row?.descricao || ""}`} onClose={onCancel}>
      <div className="flex flex-col gap-1.5">
        <Rotulo htmlFor="fx-r-prova">Data da prova reprovada</Rotulo>
        <input id="fx-r-prova" type="date" value={prova} max={hoje} onChange={e => { const v = e.target.value; if (prev === padrao && v) setPrev(prevPadraoRepil(v)); setProva(v); }} className="apple-input" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Rotulo htmlFor="fx-r-prev">Previsão de entrega</Rotulo>
        <input id="fx-r-prev" type="date" value={prev} onChange={e => setPrev(e.target.value)} className="apple-input" />
        <p className="text-[12px] text-[var(--label-secondary)]">
          Padrão: {PRAZO_REPIL_DIAS} dias depois da prova{padrao ? ` (${fmtBR(padrao)})` : ""}.
          {padrao && prev !== padrao && <button type="button" onClick={() => setPrev(padrao)} className="ml-1.5 font-semibold text-[var(--system-blue)]">Voltar ao padrão</button>}
        </p>
      </div>
      {piloto ? (
        <p className="text-[12px] text-[var(--label-secondary)]">A chegada da piloto é marcada movendo o card para “03 · PILOTO RECEBIDA”; a nova prova, para “04 · PILOTO EM PROVA”.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label className="flex items-center gap-2 text-[13px] px-3 py-2 rounded-lg bg-[var(--bg-secondary)]">
            <input type="checkbox" checked={chegou} onChange={e => setChegou(e.target.checked)} />
            Repilotagem recebida
          </label>
          {chegou && <input type="date" aria-label="Data de recebimento" value={recebida} max={hoje} onChange={e => setRecebida(e.target.value)} className="apple-input" />}
          <p className="text-[12px] text-[var(--label-secondary)]">O card continua em “Produção repilotando” até a nova prova ganhar data na ficha.</p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="apple-btn-secondary text-[13px]">Cancelar</button>
        <button type="button" disabled={salvando || !prova || !prev || (chegou && !recebida)} onClick={salvar} className="apple-btn-primary text-[13px] disabled:opacity-40">{salvando ? "Salvando…" : "Salvar"}</button>
      </div>
    </Folha>
  );
}

/* ── Repilotagens: o que está repilotando, o que já chegou e o histórico ── */
type FiltroRepil = "aberto" | "recebidas" | "todas";
function PainelRepil({ refs, estadoDe, statusPorRef, hoje, onDetalhe }: {
  refs: any[]; estadoDe: (ref: string) => FluxoEstado; statusPorRef: Record<string, string>; hoje: string; onDetalhe: (ref: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [filtro, setFiltro] = useState<FiltroRepil>("aberto");
  const [tipo, setTipo] = useState<RepilTipo | "">("");
  const cor = "#c2410c";

  type Linha = { row: any; ref: string; r: Repil; aberta: boolean; situacao: string; dias: number; atrasada: boolean };
  const linhas: Linha[] = [];
  refs.forEach((row: any) => {
    const ref = String(row.ref).trim();
    const e = estadoDe(ref);
    const ab = repilAberta(e);
    repilotagensDe(e).forEach(r => {
      const aberta = !!ab && ab.tipo === r.tipo && ab.n === r.n;
      const atrasada = aberta && repilAtrasada(r, hoje);
      const situacao = r.novaProva ? `Nova prova em ${fmtBR(r.novaProva)}`
        : !aberta ? "Encerrada (card saiu da etapa)"
        : r.recebida ? "Recebida — aguardando prova"
        : atrasada ? "Repilotando — atrasada" : "Repilotando";
      const fimDias = r.recebida || r.novaProva || hoje;
      linhas.push({ row, ref, r, aberta, situacao, dias: diasEntre(r.prova, fimDias), atrasada });
    });
  });
  const visiveis = linhas
    .filter(l => !tipo || l.r.tipo === tipo)
    .filter(l => filtro === "todas" ? true : filtro === "recebidas" ? l.aberta && !!l.r.recebida : l.aberta)
    .sort((a, b) => Number(b.atrasada) - Number(a.atrasada) || (a.r.prev || "").localeCompare(b.r.prev || "") || a.ref.localeCompare(b.ref));
  const abertas = linhas.filter(l => l.aberta);
  const nRepil = abertas.filter(l => !l.r.recebida).length;
  const nRec = abertas.filter(l => !!l.r.recebida).length;
  const nAtr = abertas.filter(l => l.atrasada).length;

  // Status do SKU x etapa do quadro fora de sincronia.
  const statusSemEtapa = refs.filter((x: any) => { const ref = String(x.ref).trim(); return statusPorRef[ref] === STATUS_ESTILO.REPILOTANDO_PRODUCAO && estadoDe(ref).etapa !== 11; }).map((x: any) => String(x.ref).trim());
  const etapaSemStatus = refs.filter((x: any) => { const ref = String(x.ref).trim(); return estadoDe(ref).etapa === 11 && statusPorRef[ref] !== STATUS_ESTILO.REPILOTANDO_PRODUCAO; }).map((x: any) => String(x.ref).trim());

  // Colunas da lista (menu "Colunas", lembra a escolha). Ref sempre aparece.
  const COLS_R: { key: string; label: string; dir?: boolean; td: (l: Linha) => React.ReactNode; xls: (l: Linha) => string | number }[] = [
    { key: "ref",       label: "Ref",           td: l => <span className="font-bold">{l.ref}</span>, xls: l => l.ref },
    { key: "desc",      label: "Descrição",     td: l => <span className="block max-w-[220px] truncate">{l.row.desc || l.row.descricao || "—"}</span>, xls: l => l.row.desc || l.row.descricao || "" },
    { key: "forn",      label: "Fornecedor",    td: l => l.row.fornecedor || "—", xls: l => l.row.fornecedor || "" },
    { key: "grupo",     label: "Grupo",         td: l => l.row.grupo || "—", xls: l => l.row.grupo || "" },
    { key: "tipo",      label: "Tipo",          td: l => REPIL_TIPO_NOME[l.r.tipo], xls: l => REPIL_TIPO_NOME[l.r.tipo] },
    { key: "n",         label: "Nº",  dir: true, td: l => `${l.r.n}ª`, xls: l => l.r.n },
    { key: "prova",     label: "Prova reprov.", td: l => fmtBR(l.r.prova), xls: l => fmtBR(l.r.prova) },
    { key: "prev",      label: "Previsão",      td: l => <span className="font-semibold" style={{ color: l.atrasada ? "#d70015" : undefined }}>{l.r.prev ? fmtBR(l.r.prev) : "—"}</span>, xls: l => l.r.prev ? fmtBR(l.r.prev) : "" },
    { key: "dias",      label: "Dias", dir: true, td: l => l.dias, xls: l => l.dias },
    { key: "recebida",  label: "Recebida",      td: l => l.r.recebida ? fmtBR(l.r.recebida) : "—", xls: l => l.r.recebida ? fmtBR(l.r.recebida) : "" },
    { key: "novaProva", label: "Nova prova",    td: l => l.r.novaProva ? fmtBR(l.r.novaProva) : "—", xls: l => l.r.novaProva ? fmtBR(l.r.novaProva) : "" },
    { key: "situacao",  label: "Situação",      td: l => <span className="font-semibold whitespace-nowrap" style={{ color: l.atrasada ? "#d70015" : l.r.recebida && l.aberta ? "var(--system-blue)" : l.aberta ? cor : "var(--label-secondary)" }}>{l.situacao}</span>, xls: l => l.situacao },
  ];
  const colunas = useColunas("plm_cols_repilotagens", COLS_R.map(c => ({ key: c.key, label: c.label })), ["ref"], ["grupo"]);
  const colsVis = COLS_R.filter(c => colunas.visivel(c.key));
  const exportar = () => {
    exportToExcel(`repilotagens_${hoje}`, colsVis.map(c => c.label), visiveis.map(l => colsVis.map(c => c.xls(l))));
  };

  const pilula = (ativo: boolean) => `px-2.5 py-1 rounded-full text-[11.5px] font-medium border transition-all ${ativo ? "text-white" : "bg-transparent text-[var(--label-secondary)] border-[var(--separator-opaque)]"}`;
  return (
    <div className="apple-card p-3 mb-4" style={{ borderTop: `3px solid ${cor}` }}>
      <button type="button" onClick={() => setAberto(v => !v)} className="w-full flex items-center justify-between gap-2 text-left">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: cor }}>Repilotagens</span>
        <span className="text-[12px] text-[var(--label-secondary)] tabnum">
          <b style={{ color: cor }}>{nRepil}</b> repilotando · <b style={{ color: "var(--system-blue)" }}>{nRec}</b> recebidas aguardando prova
          {nAtr > 0 && <> · <b style={{ color: "#d70015" }}>{nAtr}</b> atrasadas</>}
          {(statusSemEtapa.length + etapaSemStatus.length) > 0 && <> · <b style={{ color: "#b26a00" }}>{statusSemEtapa.length + etapaSemStatus.length}</b> fora de sincronia</>}
          <span className="ml-2 text-[var(--system-blue)] font-medium">{aberto ? "Ocultar" : "Ver lista"}</span>
        </span>
      </button>
      {aberto && (
        <div className="mt-2.5 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {([["aberto", "Em aberto"], ["recebidas", "Recebidas, aguardando prova"], ["todas", "Todas (histórico)"]] as [FiltroRepil, string][]).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFiltro(k)} className={pilula(filtro === k)} style={filtro === k ? { background: cor, borderColor: cor } : undefined}>{l}</button>
            ))}
            <span className="w-2" />
            {([["", "Piloto e produção"], ["PILOTO", "Piloto"], ["PRODUCAO", "Produção"]] as [RepilTipo | "", string][]).map(([k, l]) => (
              <button key={k || "t"} type="button" onClick={() => setTipo(k)} className={pilula(tipo === k)} style={tipo === k ? { background: "var(--label-primary)", borderColor: "var(--label-primary)" } : undefined}>{l}</button>
            ))}
            <span className="ml-auto" />
            {colunas.menu}
            <button type="button" onClick={exportar} disabled={!visiveis.length} className="apple-btn-secondary text-[12px] py-1 px-3 disabled:opacity-40">Exportar Excel</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" style={{ minWidth: colsVis.length * 85 }}>
              <thead>
                <tr className="text-[11px] text-[var(--label-tertiary)] uppercase tracking-[0.04em]">
                  {colsVis.map(c => <th key={c.key} className={`font-semibold py-1.5 px-2 ${c.dir ? "text-right" : "text-left"}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {visiveis.map(l => (
                  <tr key={`${l.ref}-${l.r.tipo}-${l.r.n}`} onClick={() => onDetalhe(l.ref)} className="border-t border-[var(--separator)] cursor-pointer hover:bg-[var(--bg-secondary)]">
                    {colsVis.map(c => <td key={c.key} className={`py-1.5 px-2 tabnum ${c.dir ? "text-right" : ""}`}>{c.td(l)}</td>)}
                  </tr>
                ))}
                {!visiveis.length && <tr><td colSpan={colsVis.length} className="py-6 text-center text-[var(--label-tertiary)]">Nenhuma repilotagem neste filtro.</td></tr>}
              </tbody>
            </table>
          </div>
          {(statusSemEtapa.length > 0 || etapaSemStatus.length > 0) && (
            <div className="rounded-lg px-3 py-2 text-[12px] bg-[rgba(255,159,10,0.10)] flex flex-col gap-1">
              <b className="text-[#8A5A00]">Fora de sincronia (status do Desenvolvimento x quadro)</b>
              {statusSemEtapa.length > 0 && <span>Status “REPILOTANDO PRODUÇÃO”, mas o card não está em 11: {statusSemEtapa.map(r => <button key={r} type="button" onClick={() => onDetalhe(r)} className="font-semibold text-[var(--system-blue)] mr-1.5 tabnum">{r}</button>)}</span>}
              {etapaSemStatus.length > 0 && <span>Card em 11 (repilotando), mas o status é outro: {etapaSemStatus.map(r => <button key={r} type="button" onClick={() => onDetalhe(r)} className="font-semibold text-[var(--system-blue)] mr-1.5 tabnum">{r}</button>)}</span>}
            </div>
          )}
          <p className="text-[11px] text-[var(--label-tertiary)]">Previsão padrão: {PRAZO_REPIL_DIAS} dias depois da prova reprovada (dá pra alterar no card). Dias = da prova reprovada até a chegada (ou até hoje). Segue os filtros e a coleção escolhidos; clique numa linha para ver o card.</p>
        </div>
      )}
    </div>
  );
}

/* ── Mostruário por fornecedor / grupo ──
   Olha cada cor (SKU) com o pedir x usar antigo:
   SKU: usa mostruário/produção antiga · entregue (card em 09+ e a cor entre
   as entregues) · atrasado (não chegou e a previsão do mostruário venceu) ·
   pendente (não chegou, ainda no prazo ou sem previsão).
   Ref: entregue = todas as cores entregues ou usando o antigo; pendente cor =
   parte coberta (entregue ou antigo) e parte ainda não; mostruário pendente =
   nenhuma cor coberta. */
export type SitMost = { ref: "ENTREGUE" | "PEND_COR" | "PENDENTE" | null; antigo: number; bandeira: number; entregue: number; atrasado: number; pendente: number; semDef: number; total: number };
export const SIT_REF_ROTULO = { ENTREGUE: "Ref. entregue", PEND_COR: "Ref. pendente cor", PENDENTE: "Ref. mostruário pendente" } as const;

export function situacaoMost(mi: MostInfo, e: FluxoEstado, hoje: string): SitMost {
  const s: SitMost = { ref: null, antigo: 0, bandeira: 0, entregue: 0, atrasado: 0, pendente: 0, semDef: 0, total: mi.acoes.length };
  const entregues = e.meta.coresEntregues;
  mi.acoes.forEach(({ cor, acao }) => {
    if (acao === "ANTIGO") { s.antigo++; return; }
    if (acao === "BANDEIRA") { s.bandeira++; return; }
    if (e.etapa >= 9 && (!entregues || entregues.includes(cor))) { s.entregue++; return; }
    if (!acao) s.semDef++;
    if (e.meta.prevMost && e.meta.prevMost < hoje) s.atrasado++; else s.pendente++;
  });
  const cobertas = s.antigo + s.bandeira + s.entregue;
  s.ref = !s.total ? null : cobertas === s.total ? "ENTREGUE" : cobertas > 0 ? "PEND_COR" : "PENDENTE";
  return s;
}

type LinhaMost = { g: string; refs: number; refEnt: number; refCor: number; refPend: number; skus: number; antigo: number; bandeira: number; entregue: number; atrasado: number; pendente: number; semDef: number };
const zeroMost = (g: string): LinhaMost => ({ g, refs: 0, refEnt: 0, refCor: 0, refPend: 0, skus: 0, antigo: 0, bandeira: 0, entregue: 0, atrasado: 0, pendente: 0, semDef: 0 });
function PainelMostruario({ titulo, rotulo, campo, vazio, refs, estadoDe, mostInfoDe, hoje, filtrado, onFiltrar }: {
  titulo: string; rotulo: string; campo: string; vazio: string; refs: any[]; estadoDe: (ref: string) => FluxoEstado;
  mostInfoDe: (row: any) => MostInfo; hoje: string; filtrado: string[]; onFiltrar: (v: string[]) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const cor = FASES[1].cor;
  const VERDE = "#15803d", LARANJA = "#b26a00", VERMELHO = "#d70015";
  const COLS_M = [
    { key: "refs",     label: "Refs",                      grupo: "ref" },
    { key: "refEnt",   label: "Ref. entregue",             grupo: "ref", c: VERDE },
    { key: "refCor",   label: "Ref. pendente cor",         grupo: "ref", c: LARANJA },
    { key: "refPend",  label: "Ref. mostruário pendente",  grupo: "ref", c: cor },
    { key: "pct",      label: "% refs entregues",          grupo: "ref" },
    { key: "skus",     label: "SKUs",                      grupo: "sku" },
    { key: "antigo",   label: "SKU usa most./prod. antiga", grupo: "sku", c: MOST_TOM.ANTIGO.bg },
    { key: "bandeira", label: "SKU usa bandeira de cor",  grupo: "sku", c: MOST_TOM.BANDEIRA.bg },
    { key: "entregue", label: "SKU mostruário entregue",   grupo: "sku", c: VERDE },
    { key: "atrasado", label: "SKU mostruário atrasado",   grupo: "sku", c: VERMELHO },
    { key: "pendente", label: "SKU mostruário pendente",   grupo: "sku", c: cor },
    { key: "semDef",   label: "SKU sem definir pedir/antigo", grupo: "sku", c: "#8A5A00" },
  ] as const;
  const colunas = useColunas("plm_cols_mostruario_fluxo_v2", COLS_M.map(c => ({ key: c.key, label: c.label })), [], ["semDef"]);

  const m: Record<string, LinhaMost> = {};
  refs.forEach((x: any) => {
    const g = String(x[campo] || "").trim() || vazio;
    const st = situacaoMost(mostInfoDe(x), estadoDe(String(x.ref).trim()), hoje);
    const l = (m[g] ||= zeroMost(g));
    if (!st.ref) return; // ref sem cor no Tec.01
    l.refs++;
    if (st.ref === "ENTREGUE") l.refEnt++; else if (st.ref === "PEND_COR") l.refCor++; else l.refPend++;
    l.skus += st.total; l.antigo += st.antigo; l.bandeira += st.bandeira; l.entregue += st.entregue; l.atrasado += st.atrasado; l.pendente += st.pendente; l.semDef += st.semDef;
  });
  const linhas = Object.values(m).filter(l => l.refs).sort((a, b) => (b.refPend + b.refCor) - (a.refPend + a.refCor) || a.g.localeCompare(b.g, "pt-BR"));
  if (!linhas.length) return null;
  const tot = linhas.reduce((s, l) => {
    const n = { ...s };
    (Object.keys(l) as (keyof LinhaMost)[]).forEach(k => { if (k !== "g") (n as any)[k] += l[k]; });
    return n;
  }, zeroMost("Total"));
  const pct = (l: LinhaMost) => l.refs ? Math.round((l.refEnt / l.refs) * 100) : 0;
  const num = (n: number, c?: string) => <span className="tabnum" style={{ color: n ? c : "var(--label-quaternary)" }}>{n}</span>;
  const barra = (v: number) => (
    <div className="flex items-center gap-2">
      <div className="h-[5px] flex-1 rounded-full bg-[var(--bg-secondary)] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${v}%`, background: VERDE }} /></div>
      <span className="tabnum text-[11px] text-[var(--label-tertiary)] w-8 text-right">{v}%</span>
    </div>
  );
  const vis = COLS_M.filter(c => colunas.visivel(c.key));
  const cel = (l: LinhaMost, c: typeof COLS_M[number]) => c.key === "pct" ? barra(pct(l)) : num(l[c.key], "c" in c ? c.c : "var(--label-primary)");
  const sep = (i: number) => i > 0 && vis[i - 1].grupo !== vis[i].grupo ? { borderLeft: "2px solid var(--separator-opaque)" } : undefined;

  return (
    <div className="apple-card p-3 mb-4" style={{ borderTop: `3px solid ${cor}` }}>
      <button type="button" onClick={() => setAberto(v => !v)} className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-left">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: cor }}>{titulo}</span>
        <span className="text-[12px] text-[var(--label-secondary)] tabnum flex flex-wrap items-center gap-x-1.5 justify-end">
          <span className="font-semibold text-[var(--label-tertiary)]">Ref:</span>
          <span><b style={{ color: VERDE }}>{tot.refEnt}</b> entregues</span>·
          <span><b style={{ color: LARANJA }}>{tot.refCor}</b> pendente cor</span>·
          <span><b style={{ color: cor }}>{tot.refPend}</b> mostruário pendente</span>
          <span className="mx-1 text-[var(--separator-opaque)]">|</span>
          <span className="font-semibold text-[var(--label-tertiary)]">SKU:</span>
          <span><b style={{ color: MOST_TOM.ANTIGO.bg }}>{tot.antigo}</b> usa most./prod. antiga</span>·
          <span><b style={{ color: MOST_TOM.BANDEIRA.bg }}>{tot.bandeira}</b> usa bandeira de cor</span>·
          <span><b style={{ color: VERDE }}>{tot.entregue}</b> entregues</span>·
          <span><b style={{ color: VERMELHO }}>{tot.atrasado}</b> atrasados</span>·
          <span><b style={{ color: cor }}>{tot.pendente}</b> pendentes</span>
          <span className="ml-2 text-[var(--system-blue)] font-medium">{aberto ? "Ocultar" : `Ver por ${rotulo.toLowerCase()}`}</span>
        </span>
      </button>
      {aberto && (
        <div className="mt-2">
          <div className="flex justify-end mb-1.5">{colunas.menu}</div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-[11px] text-[var(--label-tertiary)] uppercase tracking-[0.04em]">
                  <th className="text-left font-semibold py-1.5 pr-2">{rotulo}</th>
                  {vis.map((c, i) => <th key={c.key} style={sep(i)} className={`font-semibold px-2 ${c.key === "pct" ? "text-left min-w-[120px]" : "text-right"}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {linhas.map(l => {
                  const ativo = filtrado.length === 1 && filtrado[0] === l.g;
                  const filtravel = l.g !== vazio;
                  return (
                    <tr key={l.g} onClick={() => filtravel && onFiltrar(ativo ? [] : [l.g])}
                      title={filtravel ? (ativo ? `Tirar o filtro de ${rotulo.toLowerCase()}` : `Mostrar só este ${rotulo.toLowerCase()} no quadro`) : undefined}
                      className={`border-t border-[var(--separator)] ${filtravel ? "cursor-pointer hover:bg-[var(--bg-secondary)]" : ""}`}
                      style={ativo ? { background: cor + "14" } : undefined}>
                      <td className="py-1.5 pr-2 font-medium text-[var(--label-primary)]">{l.g}</td>
                      {vis.map((c, i) => <td key={c.key} style={sep(i)} className={`px-2 ${c.key === "pct" ? "" : "text-right font-semibold"}`}>{cel(l, c)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--separator-opaque)] font-bold">
                  <td className="py-1.5 pr-2 text-[var(--label-primary)]">Total</td>
                  {vis.map((c, i) => <td key={c.key} style={sep(i)} className={`px-2 ${c.key === "pct" ? "" : "text-right"}`}>{cel(tot, c)}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-[var(--label-tertiary)] mt-2">
            <b>Ref.</b> entregue = todas as cores entregues ou usando mostruário/produção antiga · pendente cor = parte das cores entregue (ou usando o antigo) e parte ainda não · mostruário pendente = nenhuma cor entregue nem usando o antigo.
            {" "}<b>SKU</b> (cada cor): entregue = mostruário entregue (etapa 09) com a cor marcada · atrasado = não chegou e a previsão do mostruário venceu · pendente = não chegou e ainda está no prazo (ou sem previsão). Cor sem marcar pedir/antigo conta como pendente. Cores canceladas no LINE não entram. Clique numa linha para filtrar o quadro.
          </p>
        </div>
      )}
    </div>
  );
}
