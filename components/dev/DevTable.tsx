"use client";
import { useState, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import InlineCell from "@/components/ui/InlineCell";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import COLUMNS from "@/lib/columns";
import { fetchCadastros, fetchTecidos, fetchNomesTabelasMedidas, updateProdutoFields, insertProduto, deleteProduto, cloneProduto, criarAlerta, novoGrupoAlerta, aplicarMostruarioLiberadoNoFluxo } from "@/lib/db";
import { useAuth } from "@/lib/auth-context";
import { exportToExcel, fmtExcelDate } from "@/lib/export-excel";
import { TEMPORADA_ATUAL, ehTemporadaAtual, temporadaAtualEm, STATUS_ESTILO, STATUS_COMPRAS_OPTS } from "@/lib/constants";
import { fmtBRL, nomeUsuario } from "@/lib/utils";

// Status em que qualquer alteração dispara o popup de alerta pros outros usuários.
// Contadores por status ao lado do total (cores fixas de status da identidade).
const STATUS_RESUMO: [string, string, string][] = [
  ["DESENVOLVIMENTO", "Desenvolvimento", "#3655EA"],
  ["MOSTRUÁRIO LIBERADO", "Mostruário", "#F0BC1F"],
  ["PRODUÇÃO LIBERADA", "Produção", "#138350"],
  ["REPILOTANDO PRODUÇÃO", "Repilotando", "#F07A2A"],
  ["CANCELADO", "Cancelado", "#D3342E"],
];
const STATUS_ALERTA = [STATUS_ESTILO.MOSTARIO_LIBERADO, STATUS_ESTILO.PRODUCAO_LIBERADA, STATUS_ESTILO.REPILOTANDO_PRODUCAO] as string[];
import ScrollTable from "@/components/ui/ScrollTable";
import ColecaoPills from "@/components/ui/ColecaoPills";
import BulkEditBar, { type BulkField } from "@/components/ui/BulkEditBar";
import MultiSelect, { normalizarFiltros, comFiltro } from "@/components/ui/MultiSelect";
import FichaExportLote from "@/components/ficha/FichaExportLote";
import { naColecao, colecoesComTemporadas, type TemporadasPorRef } from "@/lib/colecao";
import { STATUS_PRECO_OPTS, STATUS_PRECO_STYLE, PRICE_COLS, getPriceVal, casaFiltro, VAZIO, PREENCHIDO, VAZIA } from "@/lib/filtros-preco";
import { LINE_COLS, LineStatusCell, LineDataCell, LineObsCell, thLineStyle, tdLineStyle } from "@/components/line/LineCells";
import { useLines, mudarStatusLine, gravarLine } from "@/lib/line-store";
import { getLine, coresCanceladasNoLine, corCancelada, planoObs, temporadaChave, LINE_OPCOES, type LineNum } from "@/lib/line";
import { useMostruarios, gravarMostruario } from "@/lib/mostruario-store";
import { resumoDasCores, getMost, MOST_RESUMO, MOST_ROTULO, MOST_POR_ROTULO, type CorTemporada, type MostAcao } from "@/lib/mostruario";
import { MostResumoPill } from "@/components/mostruario/MostruarioUI";

// "2026-03-13" -> "13/03/26" (compacto para a lista de pedidos)
function fmtDataBR(iso?: string): string {
  if (!iso) return "";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : String(iso);
}

type Props = { rows: any[]; setRows: (fn: any) => void; onOpenFicha: (row: any) => void; userEmail?: string; readOnly?: boolean; permPrefix?: string; hiddenColumns?: string[]; temporadasPorRef?: TemporadasPorRef;
  // Cores de cada ref (Tec.01), para o total do Mostruário: normal e clássico por temporada.
  variantes?: Record<string, string[]>; variantesPorColecao?: Record<string, Record<string, string[]>> };
// Coluna Mostruário (total da ref): fica entre o Status / Piloto e os LINEs.
const MOST_COL = { key: "_most", label: "Mostruário", width: 230 };
const MOST_SEM = "não definido";
// Forn. tecido é só leitura (vem do cadastro do tecido), mas também filtra.
const FC = COLUMNS.filter(c => (c.type === "select" && c.cad && c.key !== "colecao") || c.key === "forn_tecido");
const ALWAYS_VISIBLE = ["ref"];
// Em Preços estas colunas começam ocultas (dá para ligar em "Colunas").
const OCULTAS_PADRAO_COMPRAS = ["tecido", "composicao", "forn_tecido", "subgrupo", "operacao"];

// ── Colunas de status exclusivas de Compras ───────────────────────────────
// Na tela de Preços o "SEM CUSTO" e o "EM NEGOCIAÇÃO" usam as cores do tema.
const SP_PRECO_STYLE: Record<string,{bg:string;color:string}> = { ...STATUS_PRECO_STYLE, "SEM CUSTO": {bg:"#F3EFEA",color:"var(--label-secondary)"}, "EM NEGOCIAÇÃO": {bg:"rgba(0,122,255,0.12)",color:"var(--system-blue)"} };
const SP_COMPRAS_STYLE: Record<string,{bg:string;color:string}> = {
  "PEDIDO MOST. COLOCADO":     {bg:"#FDEBDD",  color:"#8A3A08"},
  "MOSTRUÁRIO ENTREGUE":       {bg:"#EBEEFD", color:"#2B44BB"},
  "PED. DE PRODUÇÃO COLOCADO": {bg:"rgba(175,82,222,0.12)", color:"#7c2eaa"},
  "PRODUÇÃO ENTREGUE":         {bg:"#E2F2E9",  color:"#0E6A40"},
};
const COMPRAS_STATUS_COLS = [
  {key:"status_preco",   label:"Status Preço",   width:165, opts:STATUS_PRECO_OPTS,   styles:SP_PRECO_STYLE},
  {key:"status_compras", label:"Status Compras", width:210, opts:STATUS_COMPRAS_OPTS, styles:SP_COMPRAS_STYLE},
];

const MULT_KEYS = new Set(["markup_inicial", "_markup_target", "_markup_final"]);



export default function DevTable({ rows, setRows, onOpenFicha, userEmail, readOnly = false, permPrefix = "", hiddenColumns = [], temporadasPorRef = {}, variantes = {}, variantesPorColecao = {} }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.app_metadata?.role === "admin";
  const perms: Record<string, boolean> = user?.app_metadata?.permissions || {};
  const canEdit   = (key: string) => isAdmin || perms[permPrefix + key] === true;
  const canAdd    = isAdmin || perms[permPrefix + "can_add"] === true;
  const canDelete = isAdmin || perms[permPrefix + "can_delete"] === true;
  // LINE 1 / LINE 2: edita só no Estilo › Desenvolvimento (permissão "line").
  const lines = useLines();
  const canEditLine = !readOnly && permPrefix !== "compras_" && (isAdmin || perms["line"] === true);
  // Mostruário por cor (pedir x usar antigo): aqui o total da ref; escolher
  // um valor marca todas as cores de uma vez. Permissão do "Piloto / mostr.".
  const mostMapa = useMostruarios();
  const canEditMost = !readOnly && permPrefix !== "compras_" && canEdit("piloto_most");

  const colsStorageKey = `plm_cols_${permPrefix || "estilo"}`;
  const filtersKey = `plm_filters_${permPrefix || "estilo"}`;

  const loadFilters = () => {
    if (typeof window === "undefined") return { q: "", fl: {}, colecaoAtiva: null as string | null, sort: null as { key: string; dir: "asc" | "desc" } | null };
    try { return JSON.parse(localStorage.getItem(filtersKey) || "{}"); } catch { return {}; }
  };
  const saved = loadFilters();

  const [cad, setCad] = useState<Record<string, any>>({});
  const [q, setQ] = useState<string>(saved.q || "");
  const [fl, setFl] = useState<Record<string,string[]>>(normalizarFiltros(saved.fl));
  const [sf, setSf] = useState(false);
  // Coleções marcadas nos botões (várias ao mesmo tempo). Com uma só, ela vira
  // a "temporada" usada ao abrir a ficha do clássico.
  const [colecoesAtivas, setColecoesAtivas] = useState<string[]>(Array.isArray(saved.colecoesAtivas) ? saved.colecoesAtivas : saved.colecaoAtiva ? [saved.colecaoAtiva] : []);
  const colecaoAtiva = colecoesAtivas.length === 1 ? colecoesAtivas[0] : null;
  const [dupAlert, setDupAlert] = useState<string|null>(null);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(saved.sort || null);
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(`plm_cols_${permPrefix || "estilo"}`) || "{}"); }
    catch { return {}; }
  });
  const [showColMenu, setShowColMenu] = useState(false);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Exportação em lote: um PDF por referência, com o nome "REF - DD-MM-AAAA".
  const [showExportLote, setShowExportLote] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [exportSections, setExportSections] = useState({ ficha: true, estamparia: true, liberacao: true, graduacao: true, cotacao: false });
  // SKUs criados agora: nascem vazios, então não passariam por nenhum filtro.
  // Ficam fixados no topo da lista até sair da tela, pra dar pra preencher.
  const [novos, setNovos] = useState<Set<number>>(new Set());
  const [cloneSource, setCloneSource] = useState<any>(null);
  const [cloneRef, setCloneRef] = useState("");
  const ac = Object.values(fl).filter(v => v.length).length;

  // Estoque atual (map ref -> total) e futuro/a receber (map ref -> pendente),
  // ambos do Linx via rota server-side /api/linx/estoque (a chave nunca chega
  // ao browser).
  const [estoqueMap, setEstoqueMap] = useState<Record<string, number> | null>(null);
  const [futuroMap, setFuturoMap] = useState<Record<string, number>>({});
  const [estoqueDetalhe, setEstoqueDetalhe] = useState<import("@/lib/linx-client").EstoqueDetalhe | null>(null);
  const [estoqueDetalheRef, setEstoqueDetalheRef] = useState<string | null>(null);
  const [estoqueDetalheLoading, setEstoqueDetalheLoading] = useState(false);

  useEffect(() => {
    let active = true;
    import("@/lib/linx-client").then(({ fetchEstoqueTotals }) =>
      fetchEstoqueTotals()
        .then(({ totals, futuros }) => { if (active) { setEstoqueMap(totals); setFuturoMap(futuros); } })
        .catch(() => { if (active) setEstoqueMap({}); })
    );
    return () => { active = false; };
  }, []);

  const abrirEstoqueDetalhe = async (ref: string) => {
    setEstoqueDetalheRef(ref);
    setEstoqueDetalhe(null);
    setEstoqueDetalheLoading(true);
    try {
      const { fetchEstoqueDetalhe } = await import("@/lib/linx-client");
      const d = await fetchEstoqueDetalhe(ref);
      setEstoqueDetalhe(d);
    } catch {
      setEstoqueDetalhe(null);
    } finally {
      setEstoqueDetalheLoading(false);
    }
  };

  // Column visibility helpers
  const isColVisible = (key: string) => {
    if (ALWAYS_VISIBLE.includes(key)) return true;
    if (hiddenColumns.includes(key)) return false;
    if (visibleCols[key] === undefined && permPrefix === "compras_" && OCULTAS_PADRAO_COMPRAS.includes(key)) return false;
    return visibleCols[key] !== false;
  };
  const toggleCol = (key: string) => setVisibleCols(p => ({ ...p, [key]: !isColVisible(key) }));
  const toggleableCols = [
    ...COLUMNS.filter(c => !ALWAYS_VISIBLE.includes(c.key) && !hiddenColumns.includes(c.key)),
    MOST_COL,
    ...LINE_COLS,
    ...(permPrefix === "compras_" ? [...COMPRAS_STATUS_COLS, ...PRICE_COLS] : []),
  ];
  const hiddenCount = toggleableCols.filter(c => !isColVisible(c.key)).length;

  // Na tabela a Ficha vem antes da Referência, e as duas (mais o checkbox)
  // ficam travadas na esquerda ao rolar pro lado — no celular é o que se usa
  // pra achar o produto e abrir a ficha. O deslocamento de cada coluna travada
  // depende da largura real das anteriores, então é medido no cabeçalho.
  const COLS_TABELA = permPrefix === "compras_"
    // Preços: Ficha (travada à esquerda, como no Desenvolvimento), Referência,
    // Descrição, status/campos de preço e depois o resto.
    ? ["link_ficha", "ref", "desc"].map(k => COLUMNS.find(c => c.key === k)!).concat(COLUMNS.filter(c => !["link_ficha", "ref", "desc"].includes(c.key)))
    : [...COLUMNS.filter(c => c.key === "link_ficha"), ...COLUMNS.filter(c => c.key !== "link_ficha")];
  const posPrecos = permPrefix === "compras_" ? "desc" : null;
  // As colunas LINE vêm logo depois de "Piloto / mostr."; se ela estiver
  // oculta, depois da próxima visível da lista (a Referência nunca some).
  const ancoraLine = ["piloto_most", "status", "colecao", "ref"].find(k => isColVisible(k)) || "ref";
  const precoTds = (row: any) => PRICE_COLS.filter(c => isColVisible(c.key)).map(c => {
          const isMult = MULT_KEYS.has(c.key);
          if (c.computed) {
            const val = getPriceVal(c.key, row);
            return <td key={c.key} style={{width:c.width,minWidth:c.width,textAlign:"right"}}><span className="text-[13px] px-2.5 py-1.5 block text-[var(--label-tertiary)] italic tabnum">{fmtBRL(val,{mult:isMult})}</span></td>;
          }
          const rawVal = row[c.key];
          const canEditPrice = isAdmin || perms["compras_precos"] === true;
          const dispFn = isMult
            ? (v: number) => v.toFixed(2).replace(".", ",") + "×"
            : (v: number) => "R$ " + v.toFixed(2).replace(".", ",");
          return <td key={c.key} style={{width:c.width,minWidth:c.width,textAlign:"right"}}>
            {canEditPrice
              ? <InlineCell value={rawVal ?? ""} type="number" displayFn={dispFn} onChange={v => upd(row.id, c.key, v)} />
              : <span className="text-[13px] px-2.5 py-1.5 block tabnum">{fmtBRL(rawVal != null && rawVal !== "" ? Number(rawVal) : null, {mult:isMult})}</span>
            }
          </td>;
  });

  const thCheckRef = useRef<HTMLTableCellElement>(null);
  const thFichaRef = useRef<HTMLTableCellElement>(null);
  const [stickyLeft, setStickyLeft] = useState({ link_ficha: 0, ref: 0 });
  useLayoutEffect(() => {
    const medir = () => {
      const wCheck = thCheckRef.current?.getBoundingClientRect().width ?? 0;
      const wFicha = thFichaRef.current?.getBoundingClientRect().width ?? 0;
      setStickyLeft(p => (p.link_ficha === wCheck && p.ref === wCheck + wFicha ? p : { link_ficha: wCheck, ref: wCheck + wFicha }));
    };
    medir();
    const ro = new ResizeObserver(medir);
    if (thCheckRef.current) ro.observe(thCheckRef.current);
    if (thFichaRef.current) ro.observe(thFichaRef.current);
    return () => ro.disconnect();
  });
  const isStickyCol = (key: string) => key === "ref" || key === "link_ficha";
  const ultimaSticky = "ref";

  const toggleSort = (k: string) => {
    setSort(prev => {
      if (!prev || prev.key !== k) return { key: k, dir: "asc" };
      if (prev.dir === "asc") return { key: k, dir: "desc" };
      return null; // terceiro clique: remove ordenação
    });
  };

  useEffect(() => {
    (async () => {
      const [cadastros, tecidos, tabNomes] = await Promise.all([
        fetchCadastros(), fetchTecidos(), fetchNomesTabelasMedidas(),
      ]);
      setCad({ ...cadastros, tecido: tecidos.map((t: any) => t.nome), tab_medidas: tabNomes, _tecidoData: tecidos });
    })();
  }, []);

  useEffect(() => {
    localStorage.setItem(colsStorageKey, JSON.stringify(visibleCols));
  }, [visibleCols, colsStorageKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(filtersKey, JSON.stringify({ q, fl, colecoesAtivas, sort }));
  }, [q, fl, colecoesAtivas, sort, filtersKey]);

  useEffect(() => {
    if (!showColMenu) return;
    const handler = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) setShowColMenu(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showColMenu]);

  const colecoes = useMemo(() => colecoesComTemporadas(rows, temporadasPorRef), [rows, temporadasPorRef]);

  // Temporada em que LINE e mostruário da ref são lidos e gravados: a
  // coleção filtrada nos botões; ref com uma temporada só, ela mesma. Ref com
  // mais de uma temporada e nenhuma (ou várias) filtrada = null: mostra, mas
  // não edita — senão gravaria na temporada errada. "" = coleção do produto.
  const tempDe = (r: any): string | null => {
    const ts = temporadasPorRef[r.ref] || [];
    const classico = /cl.ssic/i.test(r.colecao || "");
    if (colecaoAtiva) return temporadaChave(r.colecao, colecaoAtiva === r.colecao || !ts.includes(colecaoAtiva) ? "" : colecaoAtiva);
    const opcoes = classico ? ts : ["", ...ts.filter(t => t !== r.colecao)];
    if (opcoes.length <= 1) return opcoes[0] ?? "";
    // Sem filtro: a temporada em desenvolvimento agora (lib/constants).
    if (!classico && ehTemporadaAtual(r.colecao)) return "";
    const atual = temporadaAtualEm(ts);
    if (atual) return atual;
    return null;
  };
  const AVISO_TEMPORADA = `Esta referência tem mais de uma temporada e nenhuma é a ${TEMPORADA_ATUAL}: escolha a temporada nos botões de coleção para preencher.`;

  // Cores da ref que entram no total do Mostruário: as do Tec.01 da temporada
  // (sem temporada definida, todas), menos as canceladas no LINE.
  const coresMost = (r: any, t: string | null): CorTemporada[] => {
    const porTemp = variantesPorColecao[r.ref] || {};
    // "" = ficha da coleção do próprio produto (a mesma que as Variantes mostram);
    // sem ela, todas as cores da ref.
    const daTemp = (x: string): CorTemporada[] => x ? (porTemp[x] || []).map(cor => ({ cor, temporada: x })) : (porTemp[r.colecao]?.length ? porTemp[r.colecao] : (variantes[r.ref] || [])).map(cor => ({ cor, temporada: "" }));
    const classico = /cl.ssic/i.test(r.colecao || "");
    let l: CorTemporada[];
    if (t !== null) l = daTemp(t);
    else l = [...(classico ? [] : daTemp("")), ...Object.keys(porTemp).filter(x => x !== r.colecao).flatMap(daTemp)];
    return l.filter(x => x.cor && !corCancelada(lines, r.id, x.cor, x.temporada));
  };

  // Os campos de LINE moram em outra tabela (produto_line); entram na linha só
  // para filtrar, ordenar e exportar. O mesmo vale para o total do Mostruário.
  const rowsL = useMemo(() => rows.map((r: any) => {
    const o: any = { ...r };
    const t = tempDe(r);
    o._temp = t;
    const cm = coresMost(r, t);
    const res = resumoDasCores(mostMapa, r.id, cm);
    o._most = res.total ? (res.texto || MOST_SEM) : "";
    o._mostRes = res;
    o._mostCores = cm;
    ([1, 2] as LineNum[]).forEach(n => {
      const l = getLine(lines, r.id, "", n, t ?? "");
      o[`line${n}_status`] = l?.status || "";
      o[`line${n}_data`] = l?.data || "";
      o[`line${n}_obs`] = l?.obs || "";
    });
    return o;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, lines, mostMapa, variantes, variantesPorColecao, colecaoAtiva, temporadasPorRef]);

  const filtered = useMemo(() => {
    // Os recém-criados saem da filtragem e voltam fixados no topo (ver `novos`).
    let r = novos.size ? rowsL.filter((x: any) => !novos.has(x.id)) : rowsL;
    // Clássico com ficha na temporada filtrada também entra (ver lib/colecao).
    if (colecoesAtivas.length) r = r.filter((x: any) => colecoesAtivas.some(c => naColecao(x, c, temporadasPorRef)));
    Object.entries(fl).forEach(([k,v]) => { if(v.length) r = r.filter((x:any) => casaFiltro(x, k, v)); });
    if(q) { const s=q.toLowerCase(); r = r.filter((x:any) => (x.ref+x.desc+x.tecido+x.composicao+x.fornecedor+x.forn_tecido+x.estilista+x.tab_medidas).toLowerCase().includes(s)); }
    if (sort) {
      const col = COLUMNS.find(c => c.key === sort.key);
      const isNum = col?.type === "number";
      r = [...r].sort((a, b) => {
        const av = a[sort.key] ?? "", bv = b[sort.key] ?? "";
        if (isNum) {
          const an = parseFloat(av) || 0, bn = parseFloat(bv) || 0;
          return sort.dir === "asc" ? an - bn : bn - an;
        }
        const cmp = String(av).localeCompare(String(bv), "pt-BR", { numeric: true, sensitivity: "base" });
        return sort.dir === "asc" ? cmp : -cmp;
      });
    }
    if (!novos.size) return r;
    return [...rowsL.filter((x: any) => novos.has(x.id)), ...r];
  }, [rowsL, fl, q, sort, colecoesAtivas, novos, temporadasPorRef]);

  // Edições seguidas na mesma linha são uma coisa só na cabeça de quem faz —
  // ajustar preço, depois fornecedor, depois data é UMA mexida no SKU. Dentro
  // da janela abaixo elas compartilham o grupo, e quem recebe vê um aviso só
  // com a lista, em vez de um popup por célula.
  const JANELA_GRUPO_MS = 30_000;
  const grupoRef = useRef<{ ref: string; id: string; ts: number } | null>(null);
  const grupoPara = (ref: string) => {
    const agora = Date.now();
    const atual = grupoRef.current;
    if (atual && atual.ref === ref && agora - atual.ts < JANELA_GRUPO_MS) {
      atual.ts = agora;
      return atual.id;
    }
    grupoRef.current = { ref, id: novoGrupoAlerta(), ts: agora };
    return grupoRef.current.id;
  };

  // Popup de alerta pros outros usuários quando um SKU já liberado/repilotando tem campo alterado.
  const alertarCampoAlterado = (prevRow: any, campoKey: string, valorAnterior: any, valorNovo: any) => {
    if (!prevRow || !user || !STATUS_ALERTA.includes(prevRow.status)) return;
    if (String(valorAnterior ?? "") === String(valorNovo ?? "")) return;
    const label = COLUMNS.find(c => c.key === campoKey)?.label || campoKey;
    criarAlerta({
      produtoRef: prevRow.ref,
      categoria: campoKey === "status" ? "STATUS" : "CAMPO",
      campo: label,
      valorAnterior: String(valorAnterior ?? ""),
      valorNovo: String(valorNovo ?? ""),
      statusProduto: prevRow.status,
      alteradoPorNome: nomeUsuario(user),
      alteradoPorUserId: user.id,
      grupoId: grupoPara(prevRow.ref),
    });
  };

  const upd = async (id:number, k:string, v:string|number|null, quiet = false): Promise<string|null> => {
    // Apara aqui também (o db.ts já apara ao gravar): sem isso a checagem de
    // duplicata abaixo compara " 23090002 " com "23090002" e deixa passar, e a
    // tela fica mostrando o valor com espaço até recarregar.
    if (typeof v === "string") v = v.trim();
    // Validate unique ref
    if (k === "ref" && v) {
      const dup = rows.find((r:any) => r.ref === v && r.id !== id);
      if (dup) {
        setDupAlert(`Referência "${v}" já existe no produto "${dup.desc}"`);
        setTimeout(() => setDupAlert(null), 4000);
        return "referência duplicada"; // Don't save
      }
    }

    const prevRow = rows.find((r:any) => r.id === id);
    const tecidoInfo = k === "tecido" ? (cad._tecidoData||[]).find((t:any)=>t.nome===v) : null;

    // Trocar o tecido arrasta fornecedor e composição junto. Os três vão numa
    // gravação só: separados, uma falha no meio deixava o SKU com o tecido novo
    // e a composição do antigo — e a propagação pra ficha rodava com o par
    // tecido/fornecedor ainda pela metade.
    const patch: Record<string, any> = { [k]: v };
    if (tecidoInfo) { patch.forn_tecido = tecidoInfo.forn; patch.composicao = tecidoInfo.comp || ""; }

    setRows((p:any[]) => p.map((r:any) => r.id === id ? { ...r, ...patch } : r));

    const err = await updateProdutoFields(id, patch);
    if (err) {
      if (!quiet) showError(`Erro ao salvar: ${err}`);
      setRows((p:any[]) => p.map((r:any) => {
        if (r.id !== id || !prevRow) return r;
        const desfeito = { ...r };
        Object.keys(patch).forEach(campo => { desfeito[campo] = prevRow[campo]; });
        return desfeito;
      }));
      return err;
    }
    alertarCampoAlterado(prevRow, k, prevRow?.[k], v);
    // Liberou para mostruário: o Controle de Fluxo acompanha sozinho, em vez de
    // alguém repetir a mão o que já foi decidido aqui.
    if (k === "status" && v === STATUS_ESTILO.MOSTARIO_LIBERADO && prevRow?.ref) {
      await aplicarMostruarioLiberadoNoFluxo(prevRow.ref);
    }
    return null;
  };

  const { confirm, Dialog: ConfirmDialog } = useConfirm();
  const { success, error: showError, Container: ToastContainer } = useToast();

  const add = async () => {
    // A referência é única no banco (produtos_ref_unique) e o SKU novo nasce
    // sem referência — então só cabe UM SKU em branco por vez. Se já existe um,
    // reaproveita: fixa ele no topo em vez de tentar criar outro e falhar.
    const emBranco = rows.find((r:any) => !String(r.ref ?? "").trim());
    if (emBranco) {
      setNovos(p => new Set(p).add(emBranco.id));
      success("Já havia um SKU sem referência — fixado no topo pra preencher");
      return;
    }

    const blank: any = {};
    COLUMNS.forEach(c => { if(c.type!=="action") blank[c.key] = ""; });
    blank.status = STATUS_ESTILO.DESENVOLVIMENTO;
    const { data: result, error } = await insertProduto(blank);
    if (error) {
      showError(/duplicate key|produtos_ref_unique/i.test(error)
        ? "Já existe um SKU sem referência. Preencha a referência dele antes de criar outro."
        : `Erro ao criar SKU: ${error}`);
      return;
    }
    if (result) {
      const newRow = { ...blank, id: result.id, ref: result.ref || "" };
      setRows((p:any) => [...p, newRow]);
      setNovos(p => new Set(p).add(result.id));
      const filtrando = ac > 0 || !!q || colecoesAtivas.length > 0;
      success(filtrando ? "SKU criado — fixado no topo da lista" : "SKU criado com sucesso");
    }
  };

  const del = async (id:number) => {
    const confirmed = await confirm({
      title: "Excluir SKU?",
      message: "Esta ação não pode ser desfeita. Todos os dados associados serão removidos.",
      confirmLabel: "Excluir",
      cancelLabel: "Cancelar",
      variant: "danger",
    });
    if (!confirmed) return;
    const target = rows.find((r:any) => r.id === id);
    setRows((p:any[]) => p.filter((r:any) => r.id!==id));
    setNovos(p => { if (!p.has(id)) return p; const n = new Set(p); n.delete(id); return n; });
    const error = await deleteProduto(id, target?.ref);
    if (error) {
      showError(`Erro ao excluir: ${error}`);
      setRows((p:any[]) => [...p]);
    } else {
      success("SKU excluído");
    }
  };

  const handleClone = async () => {
    if (!cloneSource || !cloneRef.trim()) return;
    const dup = rows.find((r:any) => r.ref === cloneRef.trim());
    if (dup) {
      showError(`Referência "${cloneRef.trim()}" já existe.`);
      return;
    }
    const { data, error, erroFicha } = await cloneProduto(cloneSource.id, cloneRef.trim());
    if (error) {
      showError(`Erro ao clonar: ${error}`);
      return;
    }
    if (data) {
      const newRow = { ...cloneSource, id: data.id, ref: data.ref, status: STATUS_ESTILO.DESENVOLVIMENTO };
      setRows((p:any) => [...p, newRow]);
      if (erroFicha) showError(`SKU clonado, mas a ficha não copiou inteira: ${erroFicha}`);
      else success("SKU e ficha clonados");
    }
    setCloneSource(null);
    setCloneRef("");
  };

  // Colunas que dá pra alterar em massa: as mesmas que a pessoa edita na
  // célula (respeitando permissão e a aba). Referência fica de fora — é única.
  const bulkFields: BulkField[] = readOnly ? [] : (permPrefix === "compras_"
    ? [
        // Todas as colunas editáveis, mesmo as ocultas no menu "Colunas".
        ...COMPRAS_STATUS_COLS.filter(sc => canEdit(sc.key)).map(sc => ({ key: sc.key, label: sc.label, type: "select" as const, options: sc.opts })),
        ...((isAdmin || perms["compras_precos"] === true) ? PRICE_COLS.filter(pc => !pc.computed).map(pc => ({ key: pc.key, label: pc.label, type: "number" as const })) : []),
      ]
    : COLS_TABELA
        .filter(c => c.key !== "ref" && ["text", "number", "select"].includes(c.type) && !hiddenColumns.includes(c.key) && canEdit(c.key))
        .map(c => ({
          key: c.key, label: c.label, type: c.type as BulkField["type"],
          options: c.type === "select" ? (c.key === "status" && !(cad.status||[]).length ? [STATUS_ESTILO.DESENVOLVIMENTO, STATUS_ESTILO.MOSTARIO_LIBERADO, STATUS_ESTILO.PRODUCAO_LIBERADA, STATUS_ESTILO.CANCELADO] : (cad[c.cad!] || [])) : undefined,
        }))
        .concat(canEditMost ? [{ key: "_most", label: "Mostruário (todas as cores)", type: "select" as BulkField["type"], options: [MOST_ROTULO.PEDIR, MOST_ROTULO.ANTIGO, MOST_ROTULO.BANDEIRA] }] : [])
        .concat(canEditLine ? LINE_COLS.map(lc => ({ key: lc.key, label: lc.label, type: (lc.campo === "status" ? "select" : lc.campo === "data" ? "date" : "text") as BulkField["type"], options: lc.campo === "status" ? [...LINE_OPCOES] : undefined })) : []));

  // Mostruário da ref inteira: marca todas as cores (as do total) de uma vez.
  const updMost = async (id: number, valor: string | number | null): Promise<string | null> => {
    const r = rowsL.find((x: any) => x.id === id);
    if (r && r._temp === null) return AVISO_TEMPORADA;
    const cores: CorTemporada[] = r?._mostCores || [];
    if (!cores.length) return "sem cor no Tec.01 da ficha";
    const acao: MostAcao | null = MOST_POR_ROTULO[String(valor ?? "")] || null;
    return gravarMostruario(cores.map(c => ({ produtoId: id, temporada: c.temporada, cor: c.cor })), acao, nomeUsuario(user));
  };

  // Exportação: "PRETO: PEDIR MOSTRUÁRIO | AZUL: USAR MOSTRUÁRIO ANTIGO".
  const porCorTexto = (row: any) => (row._mostCores || []).map((c: CorTemporada) => {
    const a = getMost(mostMapa, row.id, c.temporada, c.cor);
    return `${c.cor}${c.temporada && !colecaoAtiva ? ` (${c.temporada})` : ""}: ${a ? MOST_ROTULO[a] : "—"}`;
  }).join(" | ");

  // LINE em massa: mesmo caminho da célula (data do dia, Status atual da ref
  // quando cancela/volta, texto novo desmarca o "corrigido").
  const updLine = async (id: number, key: string, valor: string | number | null): Promise<string | null> => {
    const m = key.match(/^line([12])_(status|data|obs)$/);
    if (!m) return "coluna desconhecida";
    const n = Number(m[1]) as LineNum;
    const row = rows.find((r: any) => r.id === id);
    const t = row ? tempDe(row) : "";
    if (t === null) return AVISO_TEMPORADA;
    if (m[2] === "status") {
      const r = await mudarStatusLine({ produtoId: id, cor: "", line: n, novo: String(valor ?? ""), statusProduto: row?.status || "", temporada: t });
      if (r.novoStatusProduto !== undefined) setRows((p: any[]) => p.map((x: any) => x.id === id ? { ...x, status: r.novoStatusProduto } : x));
      return r.erro;
    }
    if (m[2] === "data") return gravarLine(id, "", n, { data: valor ? String(valor) : null }, t);
    return gravarLine(id, "", n, planoObs(getLine(lines, id, "", n, t), String(valor ?? "")), t);
  };

  // Mesmo caminho da edição célula a célula (upd): alerta de SKU liberado,
  // tecido arrastando fornecedor/composição, fluxo do mostruário, desfazer se falhar.
  const handleBulkEdit = async (campo: BulkField, valor: string | number | null) => {
    const ids = rows.filter((r:any) => selected.has(r.id)).map((r:any) => r.id);
    if (!ids.length) return;
    const erros: string[] = [];
    for (let i = 0; i < ids.length; i += 6) {
      const lote = await Promise.all(ids.slice(i, i + 6).map((id: number) => campo.key === "_most" ? updMost(id, valor) : campo.key.startsWith("line") ? updLine(id, campo.key, valor) : upd(id, campo.key, valor, true)));
      lote.forEach((e, j) => { if (e) erros.push(`${rows.find((r:any) => r.id === ids[i + j])?.ref || ids[i + j]}: ${e}`); });
    }
    const ok = ids.length - erros.length;
    if (erros.length) showError(`${campo.label}: ${ok} de ${ids.length} salvos. Falhou — ${erros.slice(0, 3).join(" · ")}${erros.length > 3 ? "…" : ""}`);
    else { success(`${campo.label} alterado em ${ok} SKU${ok !== 1 ? "s" : ""}`); setSelected(new Set()); }
  };

  // Marcar linhas serve pra alterar em massa e pra exportar fichas.
  const podeSelecionar = !readOnly && (canAdd || bulkFields.length > 0);
  const toggleSelect = (id: number) => setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleSelectAll = () => setSelected(selected.size === filtered.length ? new Set() : new Set(filtered.map((r:any) => r.id)));

  const opts = (k:string):string[] => cad[k] || [];
  const uv = (k:string):string[] => Array.from(new Set(rows.map((r:any)=>r[k]).filter(Boolean))).sort();
  const sf2 = (k:string,v:string[]) => setFl(p=>comFiltro(p,k,v));
  const filtrosDef: { key: string; label: string; options: string[] }[] = [
    ...FC.filter(c => !hiddenColumns.includes(c.key)).map(c => ({ key: c.key, label: c.label, options: uv(c.key) })),
    { key: "_most", label: "Mostruário", options: [MOST_RESUMO.PEDIR, MOST_RESUMO.ANTIGO, MOST_RESUMO.BANDEIRA, MOST_RESUMO.PARCIAL, MOST_RESUMO.MISTO, MOST_SEM, VAZIO] },
    { key: "line1_status", label: "LINE 1", options: [...LINE_OPCOES, VAZIO] },
    { key: "line2_status", label: "LINE 2", options: [...LINE_OPCOES, VAZIO] },
    ...(permPrefix === "compras_" ? [
      ...COMPRAS_STATUS_COLS.map(sc => ({ key: sc.key, label: sc.label, options: [...sc.opts, ...uv(sc.key).filter(o => !sc.opts.includes(o)), VAZIO] })),
      ...PRICE_COLS.map(pc => ({ key: pc.key, label: pc.label, options: [PREENCHIDO, VAZIA] })),
    ] : []),
  ];

  const handleExport = () => {
    const visReg  = COLUMNS.filter(c => isColVisible(c.key) && c.type !== "action");
    const visStat = permPrefix === "compras_" ? COMPRAS_STATUS_COLS.filter(c => isColVisible(c.key)) : [];
    const visPrice= permPrefix === "compras_" ? PRICE_COLS.filter(c => isColVisible(c.key)) : [];
    const visLine = LINE_COLS.filter(c => isColVisible(c.key));
    const visMost = isColVisible(MOST_COL.key);
    const headers = [
      ...visReg.map(c => c.label),
      ...(visMost ? [MOST_COL.label, "Mostruário por cor"] : []),
      ...visLine.map(c => c.label),
      ...visStat.map(c => c.label),
      ...visPrice.map(c => c.label),
    ];
    const dataRows = filtered.map(row => [
      ...visReg.map(c => {
        if (c.type === "readonly") return row[c.key] || "";
        return row[c.key] ?? "";
      }),
      ...(visMost ? [row._most || "", porCorTexto(row)] : []),
      ...visLine.map(c => c.campo === "data" ? fmtExcelDate(row[c.key]) : (row[c.key] || "")),
      ...visStat.map(c => row[c.key] || ""),
      ...visPrice.map(c => {
        if (c.computed) { const v = getPriceVal(c.key, row); return v !== null ? v : ""; }
        return row[c.key] != null && row[c.key] !== "" ? Number(row[c.key]) : "";
      }),
    ]);
    const section = permPrefix === "compras_" ? "compras" : "estilo";
    const date = new Date().toLocaleDateString("pt-BR").replace(/\//g,"-");
    exportToExcel(`desenvolvimento_${section}_${date}`, headers, dataRows);
  };

  return (
    <div>
      {/* Banner modo visualização ou compras */}
      {(readOnly || permPrefix) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(0,122,255,0.06)", border: "1px solid rgba(0,122,255,0.18)", borderRadius: 10, padding: "10px 16px", marginBottom: 16, fontSize: 13, color: "var(--system-blue)", fontWeight: 500 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
          {readOnly
            ? <>Modo visualização — edição disponível apenas em <strong style={{ marginLeft: 4 }}>Estilo › Desenvolvimento</strong></>
            : <>Seção Compras — campos do produto são somente leitura · edite em <strong style={{marginLeft:4}}>Estilo › Desenvolvimento</strong></>}
        </div>
      )}
      {/* Seletor de coleção */}
      <ColecaoPills colecoes={colecoes} ativas={colecoesAtivas} onChange={setColecoesAtivas} />

      {/* Duplicate ref alert */}
      {dupAlert && (
        <div className="mb-3 px-4 py-3 rounded-xl bg-[rgba(255,59,48,0.08)] border border-[rgba(255,59,48,0.2)] text-[var(--system-red)] text-[13px] font-medium flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          {dupAlert}
        </div>
      )}

      <div className="flex gap-2 mb-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px]">
          <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--label-tertiary)] pointer-events-none" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" placeholder="Buscar referência, descrição, tecido, fornecedor..." value={q} onChange={e=>setQ(e.target.value)} className="apple-input w-full !pl-10 pr-3"/>
        </div>
        <button onClick={()=>setSf(!sf)} className={`apple-input flex items-center gap-2 cursor-pointer transition-all ${sf||ac>0?"!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold":""}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>
          Filtros{ac>0&&<span className="bg-[var(--system-blue)] text-white text-[10px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center">{ac}</span>}
        </button>
        {/* Column visibility toggle */}
        <div className="relative" ref={colMenuRef}>
          <button onClick={()=>setShowColMenu(v=>!v)} className={`apple-input flex items-center gap-2 cursor-pointer transition-all ${showColMenu||hiddenCount>0?"!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold":""}`}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
            Colunas{hiddenCount>0&&<span className="bg-[var(--system-blue)] text-white text-[10px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center">{hiddenCount}</span>}
          </button>
          {showColMenu&&(
            <div className="absolute top-full left-0 mt-1 z-50 apple-card p-3 shadow-xl" style={{minWidth:260,maxHeight:380,overflowY:"auto"}}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Mostrar colunas</span>
                <div className="flex gap-2">
                  <button onClick={()=>setVisibleCols(Object.fromEntries(toggleableCols.map(c=>[c.key,true])))} className="text-[11px] text-[var(--system-blue)] font-medium">Todas</button>
                  <span className="text-[var(--separator)]">·</span>
                  <button onClick={()=>setVisibleCols(Object.fromEntries(toggleableCols.map(c=>[c.key,false])))} className="text-[11px] text-[var(--label-tertiary)] font-medium">Nenhuma</button>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-secondary)] cursor-not-allowed opacity-60 select-none">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
                  <span className="text-[12px] text-[var(--label-secondary)]">Referência</span>
                  <span className="ml-auto text-[10px] text-[var(--label-quaternary)]">sempre visível</span>
                </label>
                {toggleableCols.map(c=>(
                  <label key={c.key} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-secondary)] cursor-pointer select-none">
                    <input type="checkbox" checked={isColVisible(c.key)} onChange={()=>toggleCol(c.key)} className="w-3.5 h-3.5 accent-[var(--system-blue)]"/>
                    <span className="text-[12px] text-[var(--label-primary)]">{c.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
        <button onClick={handleExport} className="apple-input flex items-center gap-2 cursor-pointer transition-all hover:!border-[var(--system-green)] hover:text-[var(--system-green)]" title="Exportar para Excel">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          Exportar
        </button>
        {!readOnly && canAdd && <button onClick={add} className="apple-btn-primary">+ Novo SKU</button>}
        {!readOnly && !isAdmin && <span style={{ fontSize: 11, color: "var(--label-tertiary)" }}>Apenas campos com permissão podem ser editados</span>}
      </div>

      {sf&&(<div className="apple-card p-4 mb-4 bg-[var(--bg-secondary)]"><div className="flex items-center justify-between mb-3"><span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Filtrar por</span>{ac>0&&<button onClick={()=>{setFl({});setQ("");}} className="text-[12px] text-[var(--system-blue)] font-medium">Limpar todos</button>}</div><div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">{filtrosDef.map(c=>(<div key={c.key}><label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">{c.label}</label><MultiSelect value={fl[c.key]||[]} options={c.options} onChange={v=>sf2(c.key,v)} className="text-[12px] py-1.5"/></div>))}</div></div>)}

      {ac>0&&!sf&&(<div className="flex flex-wrap gap-1.5 mb-3">{Object.entries(fl).map(([k,v])=>{if(!v.length)return null;const c=filtrosDef.find(x=>x.key===k)||COLUMNS.find(x=>x.key===k);return(<span key={k} className="inline-flex items-center gap-1 bg-blue-50 text-[var(--system-blue)] rounded-lg px-2.5 py-1 text-[12px] font-medium"><span className="text-blue-300">{c?.label}:</span>{v.join(", ")}<button onClick={()=>sf2(k,[])} className="ml-0.5 text-blue-300 hover:text-[var(--system-blue)]">×</button></span>);})} <button onClick={()=>{setFl({});setQ("");}} className="text-[12px] text-[var(--label-tertiary)] px-2 py-1">Limpar</button></div>)}

      {/* Clone modal */}
      {cloneSource && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.4)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center"}} onClick={()=>setCloneSource(null)}>
          <div className="apple-card" style={{width:360,padding:"28px 24px"}} onClick={e=>e.stopPropagation()}>
            <div style={{fontSize:16,fontWeight:700,marginBottom:4}}>Clonar SKU</div>
            <div style={{fontSize:13,color:"var(--label-secondary)",marginBottom:16}}>Copiando <strong>{cloneSource.ref}</strong> — {cloneSource.desc}</div>
            <label style={{fontSize:12,fontWeight:600,color:"var(--label-secondary)",textTransform:"uppercase",letterSpacing:"0.04em",display:"block",marginBottom:6}}>Nova referência</label>
            <input autoFocus className="apple-input" style={{width:"100%",marginBottom:16}} placeholder="Ex: 1234" value={cloneRef} onChange={e=>setCloneRef(e.target.value)} onKeyDown={e=>e.key==="Enter"&&handleClone()}/>
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
              <button className="apple-btn-secondary" onClick={()=>setCloneSource(null)}>Cancelar</button>
              <button className="apple-btn-primary" onClick={handleClone} disabled={!cloneRef.trim()}>Clonar</button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk action bar */}
      {/* Escolha das seções — mesmas quatro da exportação individual, para o
          lote sair igual ao que a pessoa já conhece. */}
      {showExportLote && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[6px] no-print" onClick={()=>setShowExportLote(false)}>
          <div role="dialog" aria-modal="true" className="bg-[var(--bg-primary)] rounded-2xl w-full max-w-[440px] shadow-[0_24px_80px_rgba(0,0,0,0.3)] overflow-hidden" onClick={e=>e.stopPropagation()}>
            <div className="px-6 pt-5">
              <h3 style={{fontSize:16,fontWeight:700,margin:0}}>Exportar {selected.size} ficha{selected.size!==1?"s":""}</h3>
              <p className="text-[12px] text-[var(--label-secondary)] mt-1">Sai um PDF por referência, nomeado como <strong>REF - dia-mês-ano</strong>. O navegador vai pedir para salvar cada um.</p>
            </div>
            <div className="px-6 py-4 space-y-3">
              {([
                ["ficha","Ficha Técnica","Dados do produto, tecidos, aviamentos, pilotagem"],
                ["estamparia","Estamparia","Artes, técnicas, simulações e fotos"],
                ["liberacao","Liberação","Tabela de medidas, provas e graduação"],
                ["graduacao","Graduação de Produção","Só sai em ficha de produção aprovada"],
              ] as [string,string,string][]).map(([key,label,desc])=>(
                <label key={key} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${(exportSections as any)[key]?"border-[var(--system-blue)] bg-[rgba(0,122,255,0.04)]":"border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                  <input type="checkbox" checked={(exportSections as any)[key]} onChange={e=>setExportSections(prev=>({...prev,[key]:e.target.checked}))} className="mt-0.5 w-4 h-4 accent-[var(--system-blue)]"/>
                  <div>
                    <div className="text-[13px] font-semibold">{label}</div>
                    <div className="text-[11px] text-[var(--label-tertiary)]">{desc}</div>
                  </div>
                </label>
              ))}
              <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${exportSections.cotacao?"border-[var(--system-orange)] bg-[rgba(240,122,42,0.06)]":"border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                <input type="checkbox" checked={exportSections.cotacao} onChange={e=>setExportSections(prev=>({...prev,cotacao:e.target.checked}))} className="mt-0.5 w-4 h-4 accent-[var(--system-orange)]"/>
                <div>
                  <div className="text-[13px] font-semibold">FAZER COTAÇÃO</div>
                  <div className="text-[11px] text-[var(--label-tertiary)]">O fornecedor da peça não aparece no PDF</div>
                </div>
              </label>
            </div>
            <div className="px-6 pb-5 flex gap-2.5 justify-end">
              <button onClick={()=>setShowExportLote(false)} className="apple-btn-secondary">Cancelar</button>
              <button onClick={()=>{setShowExportLote(false);setExportando(true);}} disabled={!exportSections.ficha&&!exportSections.estamparia&&!exportSections.liberacao} className="apple-btn-primary disabled:opacity-40">Exportar</button>
            </div>
          </div>
        </div>
      )}

      {/* Lote na mesma temporada que a tabela mostra (tempDe): é nela que o
          mostruário e o LINE foram marcados. */}
      {exportando && (
        <FichaExportLote
          rows={rows.filter((r:any)=>selected.has(r.id)).map((r:any)=>{const t=colecaoAtiva&&r.colecao!==colecaoAtiva?colecaoAtiva:tempDe(r);return t?{...r,_temporada:t}:r;})}
          sections={exportSections}
          onDone={()=>setExportando(false)}
        />
      )}

      {selected.size > 0 && !readOnly && (
        <BulkEditBar count={selected.size} noun="SKU" fields={bulkFields} onApply={handleBulkEdit} onCancel={()=>setSelected(new Set())}>
          <button onClick={()=>setShowExportLote(true)} title="Gera um PDF por referência, com o nome já pronto" style={{fontSize:12,fontWeight:600,padding:"5px 14px",borderRadius:6,background:"rgba(255,255,255,0.2)",color:"#fff",border:"1px solid rgba(255,255,255,0.4)",cursor:"pointer"}}>Exportar fichas</button>
        </BulkEditBar>
      )}

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-4"><span className="text-[28px] font-bold tabnum tracking-[-0.03em]">{filtered.length}</span><span className="text-[14px] text-[var(--label-secondary)]">SKU{filtered.length!==1&&"s"}</span>{ac>0&&<span className="text-[12px] text-[var(--label-tertiary)]">de {rows.length}</span>}{permPrefix!=="compras_"&&STATUS_RESUMO.map(([st,rot,cor])=>{const n=filtered.filter((r:any)=>r.status===st).length;return <span key={st} className="inline-flex items-center gap-1.5 self-center text-[12px] px-2.5 py-0.5 rounded-full bg-[var(--bg-primary)] border border-[var(--separator-opaque)] text-[var(--label-primary)]"><span style={{width:8,height:8,borderRadius:"50%",background:cor}}/>{rot} {n}</span>;})}<span className="text-[11px] text-[var(--label-quaternary)] ml-auto italic hidden sm:inline">duplo-clique para editar · salva automaticamente</span></div>

      <ScrollTable><table className="plm-table" style={{width:"max-content",minWidth:"100%"}}>
      <caption className="sr-only">Tabela de SKUs com filtros e opções de edição</caption>
      <thead><tr>
        {podeSelecionar && <th ref={thCheckRef} style={{width:36,padding:"0 8px",position:"sticky",left:0,zIndex:3,background:"var(--bg-primary)"}}><input type="checkbox" aria-label="Selecionar todos" checked={selected.size===filtered.length&&filtered.length>0} onChange={toggleSelectAll} style={{cursor:"pointer"}}/></th>}
        {COLS_TABELA.filter(c=>isColVisible(c.key)).flatMap(c=>{
        const sortable = c.type !== "action";
        const isActive = sort?.key === c.key;
        const isSticky = isStickyCol(c.key);
        const isMobileHidden = ["forn", "composicao", "taxa_cliente", "estilista", "operacao", "fornecedor"].includes(c.key);
        const mainTh = (
          <th key={c.key} ref={c.key==="link_ficha"?thFichaRef:undefined} className={isMobileHidden ? "hidden sm:table-cell" : ""} style={{width:c.width,minWidth:c.width,textAlign:c.type==="number"?"right":"left",...(isSticky?{position:"sticky",left:stickyLeft[c.key as "ref"|"link_ficha"],zIndex:3,background:"var(--bg-primary)",...(c.key===ultimaSticky?{boxShadow:"2px 0 4px rgba(0,0,0,0.06)"}:{})}:{})}}>
            {sortable ? (
              <button onClick={() => toggleSort(c.key)} className={`inline-flex items-center gap-1 select-none cursor-pointer hover:text-[var(--label-primary)] transition-colors ${isActive ? "text-[var(--system-blue)]" : ""}`}>
                <span>{c.label}</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={isActive ? "opacity-100" : "opacity-30"}>
                  {isActive && sort?.dir === "desc" ? <path d="M6 9l6 6 6-6"/> : <path d="M18 15l-6-6-6 6"/>}
                </svg>
              </button>
            ) : c.label}
          </th>
        );
        if (c.key === ancoraLine) {
          const mostTh = isColVisible(MOST_COL.key) ? [(
            <th key={MOST_COL.key} style={{ width: MOST_COL.width, minWidth: MOST_COL.width }}>
              <button onClick={() => toggleSort(MOST_COL.key)} className={`inline-flex items-center gap-1 select-none cursor-pointer hover:text-[var(--label-primary)] transition-colors ${sort?.key===MOST_COL.key?"text-[var(--system-blue)]":""}`} title="Pedir mostruário x usar mostruário antigo — total das cores da referência">
                <span>{MOST_COL.label}</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={sort?.key===MOST_COL.key?"opacity-100":"opacity-30"}>
                  {sort?.key===MOST_COL.key&&sort?.dir==="desc"?<path d="M6 9l6 6 6-6"/>:<path d="M18 15l-6-6-6 6"/>}
                </svg>
              </button>
            </th>
          )] : [];
          return [mainTh, ...mostTh, ...LINE_COLS.filter(lc => isColVisible(lc.key)).map((lc, i, arr) => (
            <th key={lc.key} style={thLineStyle(lc.line, lc.width, i === 0 || arr[i - 1].line !== lc.line)}>
              <button onClick={() => toggleSort(lc.key)} className="inline-flex items-center gap-1 select-none cursor-pointer" style={{ color: "inherit" }}>
                <span>{lc.label}</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={sort?.key===lc.key?"opacity-100":"opacity-30"}>
                  {sort?.key===lc.key&&sort?.dir==="desc"?<path d="M6 9l6 6 6-6"/>:<path d="M18 15l-6-6-6 6"/>}
                </svg>
              </button>
            </th>
          ))];
        }
        if (c.key === posPrecos) {
          return [mainTh, ...COMPRAS_STATUS_COLS.filter(sc => isColVisible(sc.key)).map(sc => (
            <th key={sc.key} style={{width:sc.width,minWidth:sc.width}}>
              <button onClick={() => toggleSort(sc.key)} className={`inline-flex items-center gap-1 select-none cursor-pointer hover:text-[var(--label-primary)] transition-colors ${sort?.key===sc.key?"text-[var(--system-blue)]":""}`}>
                <span>{sc.label}</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={sort?.key===sc.key?"opacity-100":"opacity-30"}>
                  {sort?.key===sc.key&&sort?.dir==="desc"?<path d="M6 9l6 6 6-6"/>:<path d="M18 15l-6-6-6 6"/>}
                </svg>
              </button>
            </th>
          )), ...PRICE_COLS.filter(pc => isColVisible(pc.key)).map(pc => (
            <th key={pc.key} style={{width:pc.width,minWidth:pc.width,textAlign:"right"}}>
              <span className={pc.computed ? "text-[var(--label-tertiary)] italic" : ""}>{pc.label}</span>
            </th>
          ))];
        }
        return [mainTh];
      })}
      <th style={{width:120,minWidth:120,textAlign:"right"}}>
        <span className="inline-flex items-center gap-1" title="Estoque atual no Linx (todas as cores e filiais). Em verde, o que está a receber (pedidos de compra/produção pendentes).">
          Estoque
          <span className="text-[9px] font-semibold px-1 py-0.5 rounded bg-[rgba(0,122,255,0.1)] text-[var(--system-blue)]">Linx</span>
        </span>
      </th>
      <th style={{width:36}}/></tr></thead><tbody>
        {filtered.map((row:any)=>(<tr key={row.id} style={selected.has(row.id)?{background:"rgba(0,122,255,0.06)"}:novos.has(row.id)?{background:"rgba(255,204,0,0.10)"}:{}}>
          {podeSelecionar && <td style={{width:36,padding:"0 8px",position:"sticky",left:0,zIndex:2,background:"var(--bg-primary)"}}><input type="checkbox" aria-label={`Selecionar SKU ${row.ref}`} checked={selected.has(row.id)} onChange={()=>toggleSelect(row.id)} style={{cursor:"pointer"}}/></td>}
          {COLS_TABELA.filter(c=>isColVisible(c.key)).flatMap(c=>{
          const isSticky = isStickyCol(c.key);
          const mainTd = <td key={c.key} style={{width:c.width,minWidth:c.width,...(isSticky?{position:"sticky",left:stickyLeft[c.key as "ref"|"link_ficha"],zIndex:2,background:"var(--bg-primary)",...(c.key===ultimaSticky?{boxShadow:"2px 0 4px rgba(0,0,0,0.04)"}:{})}:{})}}>{c.type==="action"?<div style={{display:"flex",gap:4}}><button onClick={()=>onOpenFicha(colecaoAtiva&&row.colecao!==colecaoAtiva?{...row,_temporada:colecaoAtiva}:row)} className="apple-btn-secondary text-[12px] py-1 px-3">Abrir</button>{!readOnly&&canAdd&&permPrefix!=="compras_"&&<button onClick={()=>{setCloneSource(row);setCloneRef("");}} title="Clonar SKU" className="apple-btn-secondary text-[12px] py-1 px-2"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg></button>}</div>:c.type==="readonly"?<span className="text-[13px] px-2.5 py-1.5 block text-[var(--label-secondary)]">{row[c.key]||"—"}</span>:(readOnly||permPrefix==="compras_")?<span style={{fontSize:13,padding:"6px 10px",display:"block",color:"var(--label-secondary)"}}>{row[c.key]||"—"}</span>:canEdit(c.key)?<InlineCell value={row[c.key]} type={c.type} options={c.cad?opts(c.cad):undefined} isStatus={c.key==="status"} onChange={v=>upd(row.id,c.key,v)}/>:<span style={{fontSize:13,padding:"6px 10px",display:"block",color:"var(--label-tertiary)",cursor:"default"}} title="Sem permissão para editar">{row[c.key]||"—"}</span>}</td>;
          if (c.key === ancoraLine) {
            const mostTd = isColVisible(MOST_COL.key) ? [(() => {
              const res = row._mostRes;
              const pill = <MostResumoPill resumo={res} comContagem />;
              const titulo = porCorTexto(row);
              return (
                <td key={MOST_COL.key} style={{ width: MOST_COL.width, minWidth: MOST_COL.width }} title={row._temp === null && canEditMost ? `${AVISO_TEMPORADA}\n${titulo}` : titulo || "Sem cor no Tec.01 da ficha"}>
                  {canEditMost && res.total && row._temp !== null
                    ? <InlineCell value={res.tipo === "PEDIR" || res.tipo === "ANTIGO" || res.tipo === "BANDEIRA" ? MOST_ROTULO[res.tipo as MostAcao] : ""} type="select" options={[MOST_ROTULO.PEDIR, MOST_ROTULO.ANTIGO, MOST_ROTULO.BANDEIRA]} displayEl={pill}
                        onChange={async v => { const e = await updMost(row.id, v); if (e) showError(`Mostruário: ${e}`); }} />
                    : <div className="px-1 py-0.5">{pill}</div>}
                </td>
              );
            })()] : [];
            return [mainTd, ...mostTd, ...LINE_COLS.filter(lc => isColVisible(lc.key)).map((lc, i, arr) => {
              const tl: string = row._temp ?? "";
              const reg = getLine(lines, row.id, "", lc.line, tl);
              const base = { produtoId: row.id, cor: "", line: lc.line, reg, temporada: tl, canEdit: canEditLine && row._temp !== null, onErro: (m: string) => showError(m) };
              let cel: React.ReactNode;
              if (lc.campo === "status") {
                const canc = coresCanceladasNoLine(lines, row.id, lc.line, tl);
                const extra = canc.length ? <span className="text-[11px] font-semibold text-[#A8221D] whitespace-nowrap" title={`Canceladas no LINE ${lc.line}: ${canc.join(", ")}`}>{canc.length} cor{canc.length > 1 ? "es" : ""} canc.</span> : null;
                cel = <LineStatusCell {...base} statusProduto={row.status} extra={extra}
                  onStatusProduto={novo => setRows((p: any[]) => p.map((r: any) => r.id === row.id ? { ...r, status: novo } : r))} />;
              } else if (lc.campo === "data") cel = <LineDataCell {...base} />;
              else cel = <LineObsCell {...base} titulo={`${row.ref} — ${row.desc || ""}`} />;
              return <td key={lc.key} style={tdLineStyle(lc.line, lc.width, i === 0 || arr[i - 1].line !== lc.line)} title={canEditLine && row._temp === null ? AVISO_TEMPORADA : undefined}>{cel}</td>;
            })];
          }
          if (c.key === posPrecos) {
            return [mainTd, ...COMPRAS_STATUS_COLS.filter(sc => isColVisible(sc.key)).map(sc => {
              const sv = row[sc.key] || "";
              const ss = sc.styles[sv];
              const pill = sv ? <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap" style={ss?{background:ss.bg,color:ss.color}:{background:"rgba(142,142,147,0.12)",color:"var(--label-tertiary)"}}>{sv}</span> : <span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>;
              return <td key={sc.key} style={{width:sc.width,minWidth:sc.width}}>
                {canEdit(sc.key)
                  ? <InlineCell value={sv} type="select" options={sc.opts} displayEl={pill} onChange={v=>upd(row.id,sc.key,String(v))}/>
                  : <div className="px-1 py-0.5">{pill}</div>}
              </td>;
            }), ...precoTds(row)];
          }
          return [mainTd];
        })}
        <td style={{textAlign:"right"}}>{(() => {
          if (estoqueMap === null) return <span className="text-[12px] text-[var(--label-quaternary)] px-2.5 tabnum">…</span>;
          const rk = String(row.ref).trim();
          const total = estoqueMap[rk];
          const futuro = futuroMap[rk] || 0;
          if (total === undefined && futuro === 0) return <span className="text-[13px] text-[var(--label-quaternary)] px-2.5">—</span>;
          const atual = total ?? 0;
          return (
            <button
              onClick={() => abrirEstoqueDetalhe(rk)}
              title="Ver estoque por cor e filial + pedidos a receber"
              className="px-2.5 py-1 rounded-md hover:bg-[rgba(0,122,255,0.08)] transition-colors inline-flex flex-col items-end leading-tight"
            >
              <span className="text-[13px] tabnum font-semibold" style={{ color: atual > 0 ? "var(--system-blue)" : "var(--label-tertiary)" }}>
                {atual.toLocaleString("pt-BR")}
              </span>
              {futuro > 0 && (
                <span className="text-[11px] tabnum font-semibold" style={{ color: "var(--system-green)" }} title="A receber (pedidos pendentes)">
                  +{futuro.toLocaleString("pt-BR")}
                </span>
              )}
            </button>
          );
        })()}</td>
        <td className="text-center">{!readOnly&&canDelete&&<button onClick={()=>del(row.id)} className="text-[var(--label-quaternary)] hover:text-[var(--system-red)] rounded-lg w-7 h-7 inline-flex items-center justify-center transition-colors"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}</td></tr>))}
        {filtered.length===0&&<tr><td colSpan={COLUMNS.length+2} className="py-16 text-center text-[var(--label-tertiary)] text-[14px]">Nenhum item encontrado</td></tr>}
      </tbody></table></ScrollTable>

      {/* Modal: detalhe de estoque do Linx por cor e filial */}
      {estoqueDetalheRef && (
        <div onClick={() => setEstoqueDetalheRef(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200 }}>
          <div onClick={e => e.stopPropagation()} className="apple-card" style={{ width: 460, maxHeight: "85vh", overflowY: "auto", padding: 24 }}>
            <div className="flex items-center justify-between mb-1">
              <div className="text-[16px] font-bold">Estoque atual — {estoqueDetalheRef}</div>
              <button onClick={() => setEstoqueDetalheRef(null)} className="text-[var(--label-tertiary)] hover:text-[var(--label-primary)] w-7 h-7 flex items-center justify-center">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="text-[11px] text-[var(--label-tertiary)] mb-4">Fonte: Linx · atualiza a cada ~5 min</div>

            {estoqueDetalheLoading ? (
              <div className="plm-loading" style={{ padding: "32px 0" }}><div className="plm-loading-spinner" /></div>
            ) : !estoqueDetalhe || estoqueDetalhe.semDados ? (
              <div className="py-8 text-center text-[13px] text-[var(--label-tertiary)]">Este produto não tem estoque no Linx.</div>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl px-4 py-3" style={{ background: "rgba(0,122,255,0.08)" }}>
                    <div className="text-[11px] font-medium text-[var(--label-secondary)]">Estoque atual</div>
                    <div className="text-[26px] font-bold tabnum" style={{ color: "var(--system-blue)" }}>{estoqueDetalhe.total.toLocaleString("pt-BR")}</div>
                  </div>
                  <div className="rounded-xl px-4 py-3" style={{ background: "rgba(52,199,89,0.10)" }}>
                    <div className="text-[11px] font-medium text-[var(--label-secondary)]">A receber (futuro)</div>
                    <div className="text-[26px] font-bold tabnum" style={{ color: "var(--system-green)" }}>{(estoqueDetalhe.futuro || 0).toLocaleString("pt-BR")}</div>
                  </div>
                </div>

                {estoqueDetalhe.pedidos && estoqueDetalhe.pedidos.length > 0 && (
                  <div>
                    <div className="text-[12px] font-semibold uppercase text-[var(--label-tertiary)] mb-2">Pedidos a receber</div>
                    <div className="flex flex-col gap-1.5">
                      {estoqueDetalhe.pedidos.map((p, i) => (
                        <div key={`${p.numero}-${p.cor}-${i}`} className="flex items-center gap-2 text-[13px]">
                          <span className="tabnum text-[var(--label-tertiary)]" style={{ minWidth: 74 }}>{p.numero}</span>
                          <span className="text-[var(--label-secondary)] flex-1 truncate">{p.corNome}<span className="text-[var(--label-quaternary)]"> ({p.cor})</span></span>
                          <span className="text-[11px] text-[var(--label-tertiary)] tabnum">{fmtDataBR(p.data)}</span>
                          <span className="tabnum font-semibold" style={{ color: "var(--system-green)", minWidth: 44, textAlign: "right" }}>+{p.qtd.toLocaleString("pt-BR")}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-[12px] font-semibold uppercase text-[var(--label-tertiary)] mb-2">Por cor</div>
                  <div className="flex flex-col gap-1.5">
                    {estoqueDetalhe.porCor.map(c => (
                      <div key={c.cor} className="flex items-center gap-2 text-[13px]">
                        <span className="text-[var(--label-secondary)] flex-1 truncate">{c.nome}<span className="text-[var(--label-quaternary)]"> ({c.cor})</span></span>
                        <span className="tabnum font-semibold">{c.qtd.toLocaleString("pt-BR")}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[12px] font-semibold uppercase text-[var(--label-tertiary)] mb-2">Por filial</div>
                  <div className="flex flex-col gap-1.5">
                    {estoqueDetalhe.porFilial.map(f => (
                      <div key={f.filial} className="flex items-center gap-2 text-[13px]">
                        <span className="text-[var(--label-secondary)] flex-1 truncate">{f.filial}</span>
                        <span className="tabnum font-semibold">{f.qtd.toLocaleString("pt-BR")}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog />
      <ToastContainer />
    </div>
  );
}
