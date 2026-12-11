"use client";
import { useState, useMemo, useEffect, useRef, useLayoutEffect } from "react";
import { COR_PALETTE } from "@/lib/cor-palette";
import InlineCell from "@/components/ui/InlineCell";
import StatusPill from "@/components/ui/StatusPill";
import { updateProdutoField, fetchVarianteCompras, upsertVarianteCompra } from "@/lib/db";
import { exportToExcel, fmtExcelDate } from "@/lib/export-excel";
import ScrollTable from "@/components/ui/ScrollTable";
import ResumoCoresGrupo from "@/components/dev/ResumoCoresGrupo";
import ColecaoPills from "@/components/ui/ColecaoPills";
import { useColunas } from "@/components/ui/ColunasMenu";
import MultiSelect, { comFiltro } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/Toast";
import BulkEditBar, { type BulkField } from "@/components/ui/BulkEditBar";
import COLUMNS from "@/lib/columns";
import { casaFiltro, VAZIO } from "@/lib/filtros-preco";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { STATUS_ESTILO } from "@/lib/constants";
import { adicionarCorNaFicha, fetchNcmPorFicha, fetchCadastros, criarAlerta, fetchPantonesVariantes, salvarPantoneVariante, type PantoneVariante } from "@/lib/db";
import { LINE_COLS, LineStatusCell, LineDataCell, LineObsCell, thLineStyle, tdLineStyle } from "@/components/line/LineCells";
import { useLines, mudarStatusLine, gravarLine } from "@/lib/line-store";
import { getLine, planoObs, temporadaChave, LINE_OPCOES, type LineNum } from "@/lib/line";
import { useMostruarios, gravarMostruario } from "@/lib/mostruario-store";
import { getMost, MOST_ROTULO, type MostAcao } from "@/lib/mostruario";
import { MostToggle } from "@/components/mostruario/MostruarioUI";

// Colunas ESTILO
const VC=[{key:"_ficha",label:"Ficha",w:140},{key:"ref",label:"Referência",w:120},{key:"desc",label:"Descrição",w:260},{key:"cor",label:"Cor",w:180},{key:"_pantone",label:"Cód. forn. / Pantone",w:170},{key:"colecao",label:"Coleção",w:140},{key:"tecido",label:"Tecido",w:200},{key:"composicao",label:"Composição",w:160},{key:"forn_tecido",label:"Forn. tecido",w:140},{key:"status",label:"Status",w:180},{key:"_most",label:"Mostruário",w:300},{key:"fornecedor",label:"Fornecedor",w:140},{key:"grupo",label:"Grupo",w:120},{key:"subgrupo",label:"Subgrupo",w:200},{key:"grade",label:"Grade",w:110},{key:"linha",label:"Linha",w:120},{key:"categoria",label:"Categoria",w:140},{key:"subcategoria",label:"Subcategoria",w:140},{key:"_ncm",label:"NCM",w:120}];
// Mostruário da cor: pedir x usar antigo (lib/mostruario.ts). O valor da
// linha (_most) é o rótulo, para filtrar, ordenar e exportar.
// Temporada do mostruário: a coleção do próprio produto vira "" (mesma chave
// do Desenvolvimento, da ficha e do Fluxo).
const tempMost = (r: any): string => temporadaChave(r._colProduto ?? r.colecao, r._temporada);
const MOST_POR_ROTULO: Record<string, MostAcao> = { [MOST_ROTULO.PEDIR]: "PEDIR", [MOST_ROTULO.ANTIGO]: "ANTIGO", [MOST_ROTULO.BANDEIRA]: "BANDEIRA" };
// Colunas COMPRAS
const VC_COMPRAS=[
  {key:"_ficha",        label:"Ficha",           w:70 },
  {key:"ref",           label:"Referência",     w:120},
  {key:"desc",          label:"Descrição",       w:260},
  {key:"cor",           label:"Cor",             w:180},
  {key:"_pantone",      label:"Cód. forn. / Pantone", w:170},
  {key:"colecao",       label:"Coleção",         w:140},
  {key:"qtd_compra1",   label:"Qtd. Compra 1",  w:115, colType:"number"},
  {key:"pedido1",       label:"Pedido 1",        w:120, colType:"text"  },
  {key:"data_entrega1", label:"Entrega 1",       w:115, colType:"date"  },
  {key:"qtd_compra2",   label:"Qtd. Compra 2",  w:115, colType:"number"},
  {key:"pedido2",       label:"Pedido 2",        w:120, colType:"text"  },
  {key:"data_entrega2", label:"Entrega 2",       w:115, colType:"date"  },
  {key:"status_compras",label:"Status Compras",  w:215},
  {key:"status",        label:"Status",          w:180},
  {key:"_most",         label:"Mostruário",      w:300},
  {key:"fornecedor",    label:"Fornecedor",      w:140},
  {key:"grupo",         label:"Grupo",           w:120},
];

// Campos armazenados por variante (não por produto)
const COMPRA_FIELDS = new Set(["qtd_compra1","pedido1","data_entrega1","qtd_compra2","pedido2","data_entrega2"]);

// Estilo: os mesmos filtros do Desenvolvimento, mais Cor, Coleção e os LINEs.
const FC_DEV = COLUMNS.filter(c => (c.type === "select" && c.cad && c.key !== "colecao") || c.key === "forn_tecido");
// Coleção fica na barra de botões do topo, como no Desenvolvimento.
const FK=["cor",...FC_DEV.map(c=>c.key),"_most","line1_status","_conf_line1","line2_status","_conf_line2"];
// Onde o LINE foi conferido: na própria cor, ou só na referência (Desenvolvimento)
// — aí a cor herda o status e aparece com contorno tracejado.
const CONF_VARIANTE="Na variante", CONF_DEV="Só no desenvolvimento", CONF_NAO="Não conferido";
const FK_COMPRAS=["grupo","status","status_compras","_most","fornecedor","cor"];
const FL:Record<string,string>={...Object.fromEntries(FC_DEV.map(c=>[c.key,c.label])),status:"Status",status_compras:"Status Compras",cor:"Cor",colecao:"Coleção",_most:"Mostruário",line1_status:"LINE 1",line2_status:"LINE 2",_conf_line1:"LINE 1 conferido em",_conf_line2:"LINE 2 conferido em"};
const SP:Record<string,string>={"MOSTRUÁRIO LIBERADO":"pill-green","PRODUÇÃO LIBERADA":"pill-blue","DESENVOLVIMENTO":"pill-orange","REPILOTANDO PRODUÇÃO":"pill-orange","CANCELADO":"pill-red"};
const SC_STYLE:Record<string,{bg:string;color:string}>={
  "PEDIDO MOST. COLOCADO":     {bg:"#FDEBDD",  color:"#8A3A08"},
  "MOSTRUÁRIO ENTREGUE":       {bg:"#EBEEFD", color:"#2B44BB"},
  "PED. DE PRODUÇÃO COLOCADO": {bg:"rgba(175,82,222,0.12)", color:"#7c2eaa"},
  "PRODUÇÃO ENTREGUE":         {bg:"#E2F2E9",  color:"#0E6A40"},
};

type Props={
  rows:any[];
  variantes:Record<string,string[]>;
  variantesPorColecao?:Record<string,Record<string,string[]>>;
  // Temporadas em que a ref tem ficha (mesmo sem cor ainda) — ver lib/colecao.
  temporadasPorRef?:Record<string,string[]>;
  onOpenFicha:(r:any)=>void;
  readOnly?:boolean;
  compras?:boolean;
  setRows?:(fn:any)=>void;
  canEditOrders?:boolean;
  // Recarrega as variantes depois do "+ Cor" (sem esperar o realtime).
  onVariantesMudaram?:()=>void;
};

export default function VariantesTable({rows, variantes, variantesPorColecao={}, temporadasPorRef={}, onOpenFicha, readOnly=false, compras=false, setRows, canEditOrders=false, onVariantesMudaram}:Props){
  const COLS_TODAS = compras ? VC_COMPRAS : VC;
  // Menu "Colunas": todas podem ser ocultadas, inclusive Ficha, Referência e Cor.
  const colunas = useColunas(`plm_cols_variantes_${compras ? "compras" : "estilo"}`, [...COLS_TODAS.map(c => ({ key: c.key, label: c.label })), ...LINE_COLS.map(c => ({ key: c.key, label: c.label }))]);
  const COLS = COLS_TODAS.filter(c => colunas.visivel(c.key));
  const LINES_VIS = LINE_COLS.filter(c => colunas.visivel(c.key));
  // As colunas LINE vêm depois do Status e do Mostruário; com eles ocultos, depois da Cor (ou da última visível).
  const ancoraLine = COLS.some(c => c.key === "_most") ? "_most" : COLS.some(c => c.key === "status") ? "status" : COLS.some(c => c.key === "cor") ? "cor" : (COLS[COLS.length - 1]?.key ?? "cor");

  // ── Compra data: fetched per-variant, stored locally ──────────────────
  // vcMap: Record<"produtoId:cor", {qtd_compra1, pedido1, data_entrega1, qtd_compra2, pedido2, data_entrega2}>
  const [vcMap, setVcMap] = useState<Record<string,any>>({});
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!compras || loadedRef.current) return;
    loadedRef.current = true;
    let active = true;
    fetchVarianteCompras().then(data => {
      if (active) setVcMap(prev => ({ ...data, ...prev }));
    });
    return () => { active = false; };
  }, [compras]);

  const { error: showError, success: showSuccess, Container: ToastContainer } = useToast();

  // ── Cód. fornecedor / Pantone: o mesmo campo PANTONE / CÓDIGO do Tec.01 na
  // ficha. Lê e grava lá, então ficha, lista e PDF mostram sempre o mesmo.
  const [pantMap, setPantMap] = useState<Record<string, PantoneVariante>>({});
  const [ncmMap, setNcmMap] = useState<Record<string, string>>({});
  useEffect(() => {
    let vivo = true;
    fetchPantonesVariantes().then(m => { if (vivo) setPantMap(m); }).catch(e => console.error("pantones:", e));
    fetchNcmPorFicha().then(m => { if (vivo) setNcmMap(m); }).catch(e => console.error("ncm:", e));
    return () => { vivo = false; };
  }, [variantes, variantesPorColecao]);
  const pantoneDe = (r: any): { chave: string; p: PantoneVariante } | null => {
    if (!r.cor || r.cor === "—") return null;
    const k = `${r.ref}|${r._temporada || ""}|${r.cor}`;
    if (pantMap[k]) return { chave: k, p: pantMap[k] };
    // Ref que deixou de ser clássico: a ficha está salva com temporada.
    const alt = Object.keys(pantMap).find(x => x.startsWith(`${r.ref}|`) && x.endsWith(`|${r.cor}`));
    return alt ? { chave: alt, p: pantMap[alt] } : null;
  };
  const salvarPantone = async (r: any, valor: string) => {
    const achado = pantoneDe(r);
    if (!achado) { showError("Esta cor não está no Tec.01 da ficha."); return; }
    const antes = achado.p.valor;
    const novo = String(valor ?? "").trim();
    if (novo === antes) return;
    setPantMap(m => ({ ...m, [achado.chave]: { ...achado.p, valor: novo } }));
    const err = await salvarPantoneVariante(achado.p.fichaId, achado.p.varKey, novo);
    if (err) { showError(`Erro ao salvar o código: ${err}`); setPantMap(m => ({ ...m, [achado.chave]: { ...achado.p, valor: antes } })); }
  };

  // ── LINE por cor e botão "+ Cor" (só no Estilo) ──────────────────────
  const { user } = useAuth();
  const isAdmin = user?.app_metadata?.role === "admin";
  const perms: Record<string, boolean> = user?.app_metadata?.permissions || {};
  const lines = useLines();
  const canEditLine = !readOnly && !compras && (isAdmin || perms["line"] === true);
  // Mostruário por cor: mesma permissão do "Piloto / mostr." do Desenvolvimento.
  const mostMapa = useMostruarios();
  const canEditMost = !readOnly && !compras && (isAdmin || perms["piloto_most"] === true);
  const marcarMost = async (r: any, acao: MostAcao | null): Promise<string | null> => {
    if (r.cor === "—") return "referência sem cor";
    const e = await gravarMostruario([{ produtoId: r.id, temporada: tempMost(r), cor: r.cor }], acao, nomeUsuario(user));
    return e;
  };
  const podeAddCor = !readOnly && !compras;
  const [corOpts, setCorOpts] = useState<string[]>([]);
  const [addCor, setAddCor] = useState<{ row: any; cor: string; busca: string; salvando: boolean } | null>(null);
  useEffect(() => {
    if (!podeAddCor) return;
    fetchCadastros().then((c: any) => setCorOpts(c?.cor || [])).catch(() => {});
  }, [podeAddCor]);
  const confirmarAddCor = async () => {
    if (!addCor?.cor) return;
    const r = addCor.row;
    setAddCor(a => a && { ...a, salvando: true });
    const res = await adicionarCorNaFicha(r.ref, addCor.cor, r._temporada || null);
    if (res.erro) { showError(res.erro); setAddCor(a => a && { ...a, salvando: false }); return; }
    // Mesmo aviso que a ficha dá quando muda a cor de um SKU já liberado.
    const liberados = [STATUS_ESTILO.MOSTARIO_LIBERADO, STATUS_ESTILO.PRODUCAO_LIBERADA, STATUS_ESTILO.REPILOTANDO_PRODUCAO] as string[];
    if (user && liberados.includes(r.status)) {
      criarAlerta({ produtoRef: r.ref, categoria: "COR", campo: "Cores — tecido principal (+ Cor nas Variantes)", valorAnterior: (res.coresAntes || []).join(", "), valorNovo: (res.coresDepois || []).join(", "), statusProduto: r.status, alteradoPorNome: nomeUsuario(user), alteradoPorUserId: user.id });
    }
    showSuccess(`${addCor.cor} adicionada em ${r.ref}${r._temporada ? ` (${r._temporada})` : ""} — já está na ficha e no PDF`);
    setAddCor(null);
    onVariantesMudaram?.();
  };

  // Linx -> qtd / pedido / entrega de cada cor (lib/variante-compras-sync.ts).
  const [linxBusy, setLinxBusy] = useState(false);
  const atualizarDoLinx = async () => {
    setLinxBusy(true);
    try {
      const r = await fetch("/api/linx/variante-compras", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setVcMap(await fetchVarianteCompras());
      const extra = [
        j.zeradasEntregues ? `${j.zeradasEntregues} pedido(s) entregue(s) zerado(s)` : "",
        j.semEspaco?.length ? `${j.semEspaco.length} cor(es) com mais de 2 pedidos em aberto (só os 2 primeiros entram)` : "",
        j.semVariante?.length ? `${j.semVariante.length} cor(es) do Linx sem cor na ficha` : "",
      ].filter(Boolean).join(" · ");
      showSuccess(`Linx: ${j.variantesAtualizadas} variante(s) atualizada(s).${extra ? ` ${extra}.` : ""}`);
      if (j.semVariante?.length) console.info("Cores do Linx sem variante na ficha:", j.semVariante);
      if (j.semEspaco?.length) console.info("Cores com mais de 2 pedidos em aberto:", j.semEspaco);
    } catch (e: any) {
      showError(`Não foi possível atualizar do Linx: ${e?.message || e}`);
    } finally {
      setLinxBusy(false);
    }
  };

  const updOrder = async (r: any, field: string, value: any, quiet = false): Promise<string | null> => {
    if (COMPRA_FIELDS.has(field)) {
      const key = `${r.id}:${r.cor}`;
      const prevValue = vcMap[key]?.[field];
      // Optimistic update
      setVcMap(prev => ({
        ...prev,
        [key]: { ...(prev[key] ?? {}), [field]: value }
      }));
      // Persist
      const err = await upsertVarianteCompra(r.id, r.cor, field, value);
      if (err) {
        if (!quiet) showError(`Erro ao salvar: ${err}`);
        setVcMap(prev => ({ ...prev, [key]: { ...(prev[key] ?? {}), [field]: prevValue } }));
      }
      return err;
    } else {
      const prevRow = rows.find((row:any) => row.id === r.id);
      setRows?.((p:any[]) => p.map((row:any) => row.id===r.id ? {...row,[field]:value} : row));
      const err = await updateProdutoField(r.id, field, value);
      if (err) {
        if (!quiet) showError(`Erro ao salvar: ${err}`);
        setRows?.((p:any[]) => p.map((row:any) => row.id === r.id && prevRow ? { ...row, [field]: prevRow[field] } : row));
      }
      return err;
    }
  };

  const handleExport = () => {
    const expCols = (COLS as any[]).filter(c => c.key !== "_ficha").flatMap((c: any) => c.key === ancoraLine ? [c, ...LINES_VIS.map(lc => ({ key: lc.key, label: lc.label, colType: lc.campo === "data" ? "date" : undefined }))] : [c]);
    const headers = expCols.map((c:any) => c.label);
    const dataRows = filtered.map((r:any) => expCols.map((c:any) => {
      if (c.key === "cor") return r.cor === "—" ? "" : r.cor;
      if (c.colType === "date") return fmtExcelDate(r[c.key]);
      if (c.colType === "number") return r[c.key] != null && r[c.key] !== "" ? Number(r[c.key]) : "";
      return r[c.key] ?? "";
    }));
    const section = compras ? "compras" : "estilo";
    const date = new Date().toLocaleDateString("pt-BR").replace(/\//g,"-");
    exportToExcel(`variantes_${section}_${date}`, headers, dataRows);
  };

  const FILTERS = compras ? FK_COMPRAS : FK;
  const [q,setQ]=useState("");
  const [fl,setFl]=useState<Record<string,string[]>>({});
  const [sf,setSf]=useState(false);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const ac=Object.values(fl).filter(v=>v.length).length;
  // Coleções marcadas na barra do topo. Na variante, a coleção do clássico é a
  // temporada da ficha onde a cor está — então filtra pela coleção da linha.
  const colStorageKey = `plm_var_colecoes_${compras ? "compras" : "estilo"}`;
  const [colecoesAtivas, setColecoesAtivas] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try { const v = JSON.parse(localStorage.getItem(colStorageKey) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(colStorageKey, JSON.stringify(colecoesAtivas)); } catch {} }, [colecoesAtivas, colStorageKey]);

  const toggleSort = (k: string) => {
    setSort(prev => {
      if (!prev || prev.key !== k) return { key: k, dir: "asc" };
      if (prev.dir === "asc") return { key: k, dir: "desc" };
      return null;
    });
  };

  // Build variant rows, merging per-variant compra data from vcMap
  const vr = useMemo(() => {
    const o: any[] = [];
    const mkCompraFields = (vc: any) => ({
      qtd_compra1:   vc.qtd_compra1   ?? null,
      pedido1:       vc.pedido1       ?? "",
      data_entrega1: vc.data_entrega1 ?? "",
      qtd_compra2:   vc.qtd_compra2   ?? null,
      pedido2:       vc.pedido2       ?? "",
      data_entrega2: vc.data_entrega2 ?? "",
    });
    rows.forEach((p: any) => {
      // Ref de outra coleção que ganhou temporada (ex.: VERÃO 27 com temporada
      // INVERNO 27) se comporta como clássico: cor por temporada.
      const isClassic = /cl.ssic/i.test(p.colecao || "") || !!variantesPorColecao[p.ref];
      if (isClassic) {
        // Clássicos: uma linha por (temporada, cor) — cada cor pertence à
        // temporada da ficha em que foi cadastrada, não à coleção do produto.
        const porTemporada = variantesPorColecao[p.ref] || {};
        const temporadas = Object.keys(porTemporada);
        if (!temporadas.length) {
          const vc = vcMap[`${p.id}:—`] ?? {};
          o.push({ ...p, cor: "—", _vid: `${p.ref}-`, ...mkCompraFields(vc) });
        } else {
          temporadas.forEach(temporada => {
            (porTemporada[temporada] || []).forEach(x => {
              const vc = vcMap[`${p.id}:${x}`] ?? {};
              o.push({ ...p, cor: x, colecao: temporada, _temporada: temporada, _colProduto: p.colecao, _vid: `${p.ref}-${temporada}-${x}`, ...mkCompraFields(vc) });
            });
          });
        }
      } else {
        const cores = variantes[p.ref] ?? [];
        if (!cores.length) {
          const vc = vcMap[`${p.id}:—`] ?? {};
          o.push({ ...p, cor: "—", _vid: `${p.ref}-`, ...mkCompraFields(vc) });
        } else {
          cores.forEach(x => {
            const vc = vcMap[`${p.id}:${x}`] ?? {};
            o.push({ ...p, cor: x, _vid: `${p.ref}-${x}`, ...mkCompraFields(vc) });
          });
        }
      }
      // Ficha de temporada ainda sem cor no Tec.01 (ex.: clássico com ficha
      // VERÃO 28 recém-aberta): a ref entra na temporada como "—", senão some
      // do filtro de coleção. O "+ Cor" dessa linha grava na ficha da temporada.
      (temporadasPorRef[p.ref] || []).forEach(temporada => {
        if (temporada === p.colecao || variantesPorColecao[p.ref]?.[temporada]?.length) return;
        const vc = vcMap[`${p.id}:—`] ?? {};
        o.push({ ...p, cor: "—", colecao: temporada, _temporada: temporada, _colProduto: p.colecao, _vid: `${p.ref}-${temporada}-`, ...mkCompraFields(vc) });
      });
    });
    // LINE da cor; sem LINE próprio, a cor segue o da referência (é esse o
    // valor que filtra e ordena).
    return o.map(r => {
      const ac = r.cor !== "—" ? getMost(mostMapa, r.id, tempMost(r), r.cor) : null;
      // NCM da ficha da temporada da linha; sem ele, o de qualquer ficha da ref.
      const ncm = ncmMap[`${r.ref}|${r._temporada || ""}`] || ncmMap[`${r.ref}|${r.colecao || ""}`] || ncmMap[`${r.ref}|`]
        || Object.entries(ncmMap).find(([k]) => k.startsWith(`${r.ref}|`))?.[1] || "";
      const x: any = { ...r, _pantone: pantoneDe(r)?.p.valor || "", _most: ac ? MOST_ROTULO[ac] : "", _ncm: ncm };
      ([1, 2] as LineNum[]).forEach(n => {
        const proprio = r.cor !== "—" ? getLine(lines, r.id, r.cor, n, r._temporada || "") : undefined;
        const daRef = getLine(lines, r.id, "", n, r._temporada || "");
        x[`line${n}_status`] = proprio?.status || daRef?.status || "";
        x[`_conf_line${n}`] = proprio?.status ? CONF_VARIANTE : daRef?.status ? CONF_DEV : CONF_NAO;
        x[`line${n}_data`] = proprio?.data || "";
        x[`line${n}_obs`] = proprio?.obs || "";
      });
      return x;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, variantes, variantesPorColecao, temporadasPorRef, vcMap, lines, pantMap, mostMapa, ncmMap]);

  const colecoesVar = useMemo(() => Array.from(new Set(vr.map((r: any) => r.colecao).filter(Boolean))).sort((a: any, b: any) => String(b).localeCompare(String(a), "pt-BR", { numeric: true })) as string[], [vr]);
  // Compra x Variante: cor cancelada no LINE não se compra. Vale o LINE mais
  // recente (LINE 2, senão LINE 1) — o da própria cor ou, sem ele, o da ref.
  const canceladaNoLine = (x: any) => (x.line2_status || x.line1_status) === "CANCELADO";
  const ocultasCanceladas = useMemo(() => compras ? vr.filter((x: any) => x.cor !== "—" && canceladaNoLine(x)).length : 0, [vr, compras]);
  const filtered = useMemo(() => {
    let r = vr;
    if (compras) r = r.filter((x: any) => !(x.cor !== "—" && canceladaNoLine(x)));
    if (colecoesAtivas.length) r = r.filter((x: any) => colecoesAtivas.includes(x.colecao));
    Object.entries(fl).forEach(([k,v]) => {
      if (!v.length) return;
      r = r.filter(x => casaFiltro(x, k, v));
    });
    if(q){ const s=q.toLowerCase(); r=r.filter(x=>(x.ref+x.desc+x.cor+x._pantone+x.tecido+x.composicao+x.fornecedor).toLowerCase().includes(s)); }
    if (sort) {
      r = [...r].sort((a, b) => {
        const av = a[sort.key] ?? "", bv = b[sort.key] ?? "";
        const cmp = String(av).localeCompare(String(bv), "pt-BR", { numeric: true, sensitivity: "base" });
        return sort.dir === "asc" ? cmp : -cmp;
      });
    }
    return r;
  }, [vr, fl, q, sort, colecoesAtivas, compras]);

  const uv = (k: string): string[] => k === "_most" ? [MOST_ROTULO.PEDIR, MOST_ROTULO.ANTIGO, MOST_ROTULO.BANDEIRA, VAZIO] : k.startsWith("_conf_line") ? [CONF_VARIANTE, CONF_DEV, CONF_NAO] : k.startsWith("line") ? [...LINE_OPCOES, VAZIO] : Array.from(new Set(vr.map(r => r[k]).filter((v: any) => v && v !== "—"))).sort();
  const sf2 = (k: string, v: string[]) => setFl(p => comFiltro(p, k, v));

  // Alterar em massa: marca as cores e grava o mesmo pedido/qtd/entrega em todas.
  // Compras: pedidos/qtd/entrega. Estilo: LINE de cada cor e Cód. forn. / Pantone.
  const podeSelecionar = compras ? canEditOrders : !readOnly;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSelect = (vid: string) => setSelected(p => { const n = new Set(p); n.has(vid) ? n.delete(vid) : n.add(vid); return n; });
  const todosMarcados = filtered.length > 0 && filtered.every(r => selected.has(r._vid));
  const toggleSelectAll = () => setSelected(todosMarcados ? new Set() : new Set(filtered.map(r => r._vid)));
  // Sempre todas as colunas editáveis, mesmo as ocultas no menu "Colunas".
  const bulkFields: BulkField[] = compras
    ? (COLS_TODAS as any[]).filter(c => c.colType).map(c => ({ key: c.key, label: c.label, type: c.colType }))
    : [
        { key: "_pantone", label: "Cód. forn. / Pantone", type: "text" as const },
        ...(canEditMost ? [{ key: "_most", label: "Mostruário", type: "select" as const, options: [MOST_ROTULO.PEDIR, MOST_ROTULO.ANTIGO, MOST_ROTULO.BANDEIRA] }] : []),
        ...(canEditLine ? LINE_COLS.map(lc => ({ key: lc.key, label: lc.label, type: (lc.campo === "status" ? "select" : lc.campo === "data" ? "date" : "text") as BulkField["type"], options: lc.campo === "status" ? [...LINE_OPCOES] : undefined })) : []),
      ];
  // Grava um campo de UMA variante (Estilo), pelo mesmo caminho da célula.
  const updVarEstilo = async (r: any, key: string, valor: string | number | null): Promise<string | null> => {
    if (r.cor === "—") return "referência sem cor";
    if (key === "_pantone") {
      const achado = pantoneDe(r);
      if (!achado) return "cor fora do Tec.01 da ficha";
      const novo = String(valor ?? "").trim();
      const err = await salvarPantoneVariante(achado.p.fichaId, achado.p.varKey, novo);
      if (!err) setPantMap(m => ({ ...m, [achado.chave]: { ...achado.p, valor: novo } }));
      return err;
    }
    if (key === "_most") return marcarMost(r, MOST_POR_ROTULO[String(valor ?? "")] || null);
    const m = key.match(/^line([12])_(status|data|obs)$/);
    if (!m) return "coluna desconhecida";
    const n = Number(m[1]) as LineNum;
    const t = r._temporada || "";
    if (m[2] === "status") return (await mudarStatusLine({ produtoId: r.id, cor: r.cor, line: n, novo: String(valor ?? ""), statusProduto: r.status || "", temporada: t })).erro;
    if (m[2] === "data") return gravarLine(r.id, r.cor, n, { data: valor ? String(valor) : null }, t);
    return gravarLine(r.id, r.cor, n, planoObs(getLine(lines, r.id, r.cor, n, t), String(valor ?? "")), t);
  };
  const handleBulkEdit = async (campo: BulkField, valor: string | number | null) => {
    const alvo = vr.filter(r => selected.has(r._vid));
    const erros: string[] = [];
    // Pantone: várias cores da mesma ficha gravam no mesmo JSON — uma de cada
    // vez, senão uma gravação apaga a outra.
    const passo = campo.key === "_pantone" ? 1 : 6;
    for (let i = 0; i < alvo.length; i += passo) {
      const lote = await Promise.all(alvo.slice(i, i + passo).map(r => compras ? updOrder(r, campo.key, valor, true) : updVarEstilo(r, campo.key, valor)));
      lote.forEach((e, j) => { if (e) erros.push(`${alvo[i + j].ref} ${alvo[i + j].cor}: ${e}`); });
    }
    const ok = alvo.length - erros.length;
    if (erros.length) showError(`${campo.label}: ${ok} de ${alvo.length} salvos. Falhou — ${erros.slice(0, 3).join(" · ")}${erros.length > 3 ? "…" : ""}`);
    else { showSuccess(`${campo.label} alterado em ${ok} variante${ok !== 1 ? "s" : ""}`); setSelected(new Set()); }
  };

  // Colunas LINE logo depois do Status. Cor sem LINE próprio mostra o da
  // referência tracejado (herdado); a linha "—" (ref sem cor) só mostra.
  const lineThs = () => LINES_VIS.map((lc, i) => (
    <th key={lc.key} style={thLineStyle(lc.line, lc.width, i === 0 || LINES_VIS[i - 1].line !== lc.line)}>
      <button onClick={() => toggleSort(lc.key)} className="inline-flex items-center gap-1 select-none cursor-pointer" style={{ color: "inherit" }}>
        <span>{lc.label}</span>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={sort?.key===lc.key?"opacity-100":"opacity-30"}>
          {sort?.key===lc.key&&sort?.dir==="desc"?<path d="M6 9l6 6 6-6"/>:<path d="M18 15l-6-6-6 6"/>}
        </svg>
      </button>
    </th>
  ));
  const lineTds = (r: any) => LINES_VIS.map((lc, i) => {
    const semCor = r.cor === "—";
    const tl = r._temporada || "";
    const reg = semCor ? undefined : getLine(lines, r.id, r.cor, lc.line, tl);
    const daRef = getLine(lines, r.id, "", lc.line, tl);
    const base = { produtoId: r.id, cor: r.cor, line: lc.line, reg, temporada: tl, canEdit: canEditLine && !semCor, onErro: (m: string) => showError(m) };
    const cel = lc.campo === "status" ? <LineStatusCell {...base} herdado={daRef?.status || undefined} />
      : lc.campo === "data" ? <LineDataCell {...base} />
      : <LineObsCell {...base} titulo={`${r.ref} — ${r.cor}${r._temporada ? ` (${r._temporada})` : ""}`} />;
    return <td key={lc.key} style={tdLineStyle(lc.line, lc.width, i === 0 || LINES_VIS[i - 1].line !== lc.line)}>{cel}</td>;
  });
  // Ficha e Referência (e a caixinha de marcar) ficam presas à esquerda ao
  // rolar para o lado, como no Desenvolvimento. O deslocamento da Referência
  // depende da largura real das anteriores, então é medido no cabeçalho.
  const thCheckRef = useRef<HTMLTableCellElement>(null);
  const thFichaRef = useRef<HTMLTableCellElement>(null);
  const [stickyLeft, setStickyLeft] = useState({ _ficha: 0, ref: 0 });
  useLayoutEffect(() => {
    const medir = () => {
      const wCheck = thCheckRef.current?.getBoundingClientRect().width ?? 0;
      const wFicha = thFichaRef.current?.getBoundingClientRect().width ?? 0;
      setStickyLeft(p => (p._ficha === wCheck && p.ref === wCheck + wFicha ? p : { _ficha: wCheck, ref: wCheck + wFicha }));
    };
    medir();
    const ro = new ResizeObserver(medir);
    if (thCheckRef.current) ro.observe(thCheckRef.current);
    if (thFichaRef.current) ro.observe(thFichaRef.current);
    return () => ro.disconnect();
  });
  const stickyStyle = (key: string, head: boolean, marcado = false): React.CSSProperties => {
    if (key !== "_ficha" && key !== "ref") return {};
    return { position: "sticky", left: stickyLeft[key as "_ficha" | "ref"], zIndex: head ? 5 : 2,
      background: head ? "var(--bg-secondary)" : marcado ? "#EDF4FF" : "var(--bg-primary)",
      ...(key === "ref" ? { boxShadow: "2px 0 4px rgba(0,0,0,0.06)" } : {}) };
  };
  // Resumo de cor por grupo: quantas variantes de cada cor há em cada grupo,
  // sobre o que está filtrado (coleção, filtros, busca). "—" = ref sem cor.
  const [verResumo, setVerResumo] = useState<boolean>(() => { try { return localStorage.getItem("plm_var_resumo_grupo") === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("plm_var_resumo_grupo", verResumo ? "1" : "0"); } catch {} }, [verResumo]);
  const coresFiltradas = addCor ? corOpts.filter(c => c.toLowerCase().includes(addCor.busca.trim().toLowerCase())) : [];

  return (
    <div>
      <ColecaoPills colecoes={colecoesVar} ativas={colecoesAtivas} onChange={setColecoesAtivas} />
      <div className="flex gap-2 mb-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px]"><svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--label-tertiary)] pointer-events-none" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><input type="text" placeholder="Buscar referência, cor, tecido..." value={q} onChange={e=>setQ(e.target.value)} className="apple-input w-full !pl-10"/></div>
        <button onClick={()=>setSf(!sf)} className={`apple-input flex items-center gap-2 cursor-pointer ${sf||ac>0?"!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold":""}`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg>Filtros{ac>0&&<span className="bg-[var(--system-blue)] text-white text-[10px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center">{ac}</span>}</button>
        {colunas.menu}
        <button onClick={()=>setVerResumo(v=>!v)} className={`apple-input flex items-center gap-2 cursor-pointer ${verResumo?"!border-[var(--system-blue)] !bg-blue-50 text-[var(--system-blue)] font-semibold":""}`} title="Quantas variantes de cada cor há em cada grupo de produto, sobre o que está filtrado">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/></svg>
          Resumo por grupo
        </button>
        <button onClick={handleExport} className="apple-input flex items-center gap-2 cursor-pointer transition-all hover:!border-[var(--system-green)] hover:text-[var(--system-green)]" title="Exportar para Excel">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          Exportar
        </button>
      </div>
      {sf&&(<div className="apple-card p-4 mb-4 bg-[var(--bg-secondary)]"><div className="flex items-center justify-between mb-3"><span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Filtrar por</span>{ac>0&&<button onClick={()=>{setFl({});setQ("");}} className="text-[12px] text-[var(--system-blue)] font-medium">Limpar</button>}</div><div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">{FILTERS.map(k=>(<div key={k}><label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">{FL[k]}</label><MultiSelect value={fl[k]||[]} options={uv(k)} onChange={v=>sf2(k,v)} className="text-[12px] py-1.5"/></div>))}</div></div>)}
      {ac>0&&!sf&&(<div className="flex flex-wrap gap-1.5 mb-3">{Object.entries(fl).map(([k,v])=>{if(!v.length)return null;return(<span key={k} className="inline-flex items-center gap-1 bg-blue-50 text-[var(--system-blue)] rounded-lg px-2.5 py-1 text-[12px] font-medium"><span className="text-blue-300">{FL[k]}:</span>{v.join(", ")}<button onClick={()=>sf2(k,[])} className="ml-0.5 text-blue-300">×</button></span>);})}<button onClick={()=>{setFl({});setQ("");}} className="text-[12px] text-[var(--label-tertiary)] px-2">Limpar</button></div>)}

      {verResumo && <ResumoCoresGrupo linhas={filtered} legenda={colecoesAtivas.join(", ")} onClose={()=>setVerResumo(false)} />}

      {podeSelecionar && selected.size > 0 && <BulkEditBar count={selected.size} noun="variante" feminino fields={bulkFields} onApply={handleBulkEdit} onCancel={()=>setSelected(new Set())} />}

      <div className="flex items-baseline gap-3 mb-4"><span className="text-[28px] font-bold tabnum tracking-[-0.03em]">{filtered.length}</span><span className="text-[14px] text-[var(--label-secondary)]">variante{filtered.length!==1&&"s"}</span>{(ac>0||colecoesAtivas.length>0)&&<span className="text-[12px] text-[var(--label-tertiary)]">de {vr.length}</span>}<span className="text-[11px] text-[var(--label-quaternary)] ml-auto">Cores cadastradas na ficha técnica{compras&&ocultasCanceladas>0?` · ${ocultasCanceladas} cancelada${ocultasCanceladas>1?"s":""} no LINE fora da lista`:""}</span>{compras&&canEditOrders&&(<button onClick={atualizarDoLinx} disabled={linxBusy} title="Puxa do Linx a quantidade, o número do pedido e a data de entrega de cada cor. Pedido entregue: qtd 0, pedido e data em branco. Também roda sozinho todo dia de manhã." className="apple-btn-secondary text-[12px] py-1.5 px-3 self-center disabled:opacity-50">{linxBusy?"Atualizando…":"↻ Atualizar do Linx"}</button>)}</div>

      <ScrollTable><table className="plm-table" style={{width:"max-content",minWidth:"100%"}}><thead><tr>{podeSelecionar&&<th ref={thCheckRef} style={{width:36,padding:"0 8px",position:"sticky",left:0,zIndex:5,background:"var(--bg-secondary)"}}><input type="checkbox" aria-label="Selecionar todas" checked={todosMarcados} onChange={toggleSelectAll} style={{cursor:"pointer"}}/></th>}{COLS.flatMap(c=>{
        const sortable = c.key !== "_ficha";
        const isActive = sort?.key === c.key;
        const th = (
          <th key={c.key} ref={c.key==="_ficha"?thFichaRef:undefined} style={{width:c.w,minWidth:c.w,...stickyStyle(c.key,true)}}>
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
        return c.key === ancoraLine ? [th, ...lineThs()] : [th];
      })}</tr></thead><tbody>
        {filtered.map((r:any)=>(<tr key={r._vid} style={selected.has(r._vid)?{background:"rgba(0,122,255,0.06)"}:{}}>{podeSelecionar&&<td style={{width:36,padding:"0 8px",position:"sticky",left:0,zIndex:2,background:"var(--bg-primary)"}}><input type="checkbox" aria-label={`Selecionar ${r.ref} ${r.cor}`} checked={selected.has(r._vid)} onChange={()=>toggleSelect(r._vid)} style={{cursor:"pointer"}}/></td>}{COLS.flatMap((c:any)=>[(<td key={c.key} style={{width:c.w,minWidth:c.w,textAlign:c.colType==="number"?"right":"left",...stickyStyle(c.key,false,selected.has(r._vid))}}>
          {c.key==="_ficha"
            ?<div style={{display:"flex",gap:4}}><button onClick={()=>onOpenFicha(r)} className="apple-btn-secondary text-[12px] py-1 px-3">Abrir</button>{podeAddCor&&<button onClick={()=>setAddCor({row:r,cor:"",busca:"",salvando:false})} title={`Adicionar cor em ${r.ref}${r._temporada?` (${r._temporada})`:""} sem abrir a ficha`} className="apple-btn-secondary text-[12px] py-1 px-2 whitespace-nowrap">+ Cor</button>}</div>
          :c.key==="status"&&r.status
            ?<StatusPill status={r.status} />
          :c.key==="_most"
            ?(r.cor==="—"
              ?<span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>
              :canEditMost
                ?<div className="px-1 py-0.5"><MostToggle valor={MOST_POR_ROTULO[r._most]||null} pequeno onChange={async v=>{const e=await marcarMost(r,v);if(e)showError(`Mostruário: ${e}`);}}/></div>
                :r._most
                  ?<div className="px-1 py-0.5"><MostToggle valor={MOST_POR_ROTULO[r._most]} pequeno disabled onChange={()=>{}}/></div>
                  :<span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>)
          :c.key==="status_compras"
            ?(() => { const s=r.status_compras||""; const st=SC_STYLE[s]; return s?<span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap" style={st?{background:st.bg,color:st.color}:{background:"var(--bg-secondary)",color:"var(--label-tertiary)"}}>{s}</span>:<span className="text-[var(--label-quaternary)] text-[13px] px-2.5">—</span>; })()
          :c.key==="_pantone"
            ?(podeAddCor&&pantoneDe(r)
              ?<InlineCell value={r._pantone||""} type="text" onChange={v=>salvarPantone(r,String(v??""))}/>
              :<span className={`text-[13px] px-2.5 py-1.5 block font-mono ${r._pantone?"":"text-[var(--label-quaternary)]"}`}>{r._pantone||"—"}</span>)
          :c.key==="cor"&&r.cor!=="—"
            ?(() => { const pal = COR_PALETTE[r.cor]; return <span className="inline-flex items-center gap-2 px-2.5 py-1 text-[13px] font-medium text-[var(--label-primary)]"><span style={{ width: 11, height: 11, borderRadius: "50%", flexShrink: 0, background: pal ? pal.bg : "var(--bg-tertiary)", border: "1px solid rgba(0,0,0,0.18)" }} />{r.cor}</span>; })()
          :c.colType
            ?(canEditOrders
              ?<InlineCell value={r[c.key]??""} type={c.colType} displayFn={c.colType==="number"?(v:number)=>v>0?String(Math.round(v)):"—":undefined} onChange={v=>updOrder(r,c.key,v)}/>
              :<span className={`text-[13px] px-2.5 py-1.5 block ${c.colType==="number"?"tabnum":""} ${r[c.key]?"":"text-[var(--label-quaternary)]"}`}>{c.colType==="date"&&r[c.key]?String(r[c.key]).split("-").reverse().join("/"):c.colType==="number"&&r[c.key]?String(Math.round(Number(r[c.key]))):r[c.key]||"—"}</span>)
          :<span className={`text-[13px] px-2.5 py-1 block ${r[c.key]?"":"text-[var(--label-quaternary)]"}`}>{r[c.key]||"—"}</span>}
        </td>), ...(c.key === ancoraLine ? lineTds(r) : [])])}</tr>))}
        {filtered.length===0&&<tr><td colSpan={COLS.length+LINES_VIS.length+(podeSelecionar?1:0)} className="py-16 text-center text-[var(--label-tertiary)]">Nenhuma variante</td></tr>}
      </tbody></table></ScrollTable>
      {addCor && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/40 backdrop-blur-[4px]" onClick={() => !addCor.salvando && setAddCor(null)}>
          <div role="dialog" aria-modal="true" className="bg-[var(--bg-primary)] rounded-2xl w-full max-w-[420px] shadow-[0_24px_80px_rgba(0,0,0,0.25)] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 pt-4 pb-3 border-b border-[var(--separator)]">
              <div className="text-[16px] font-bold">Adicionar cor</div>
              <div className="text-[12px] text-[var(--label-secondary)] mt-0.5">{addCor.row.ref} — {addCor.row.desc}{addCor.row._temporada ? ` · ${addCor.row._temporada}` : ""}</div>
            </div>
            <div className="px-5 py-3">
              <input autoFocus value={addCor.busca} onChange={e => setAddCor(a => a && { ...a, busca: e.target.value })} placeholder="Buscar cor…" className="apple-input w-full mb-2" />
              <div className="max-h-[300px] overflow-y-auto flex flex-col gap-0.5">
                {coresFiltradas.length === 0 && <div className="text-[13px] text-[var(--label-tertiary)] py-3 text-center">Nenhuma cor encontrada</div>}
                {coresFiltradas.map(c => {
                  const pal = COR_PALETTE[c];
                  const jaTem = vr.some(x => x.id === addCor.row.id && x.cor === c && (x._temporada || null) === (addCor.row._temporada || null));
                  return (
                    <button key={c} type="button" disabled={jaTem} onClick={() => setAddCor(a => a && { ...a, cor: c })}
                      className={`text-left px-2.5 py-2 rounded-lg text-[13px] flex items-center gap-2 ${addCor.cor === c ? "bg-[var(--system-blue)] text-white" : "hover:bg-[var(--bg-secondary)]"} ${jaTem ? "opacity-40 cursor-not-allowed" : ""}`}>
                      <span style={{ width: 11, height: 11, borderRadius: "50%", flexShrink: 0, background: pal ? pal.bg : "var(--bg-tertiary)", border: "1px solid rgba(0,0,0,0.18)" }} />
                      <span className="flex-1">{c}</span>
                      {jaTem && <span className="text-[11px]">já é variante</span>}
                    </button>
                  );
                })}
              </div>
              <div className="text-[11px] text-[var(--label-tertiary)] mt-2">Entra na próxima variante livre do Tec.01 da ficha e já sai no PDF. Os outros tecidos dessa variante continuam sendo escolhidos na ficha.</div>
            </div>
            <div className="px-5 pb-4 flex gap-2.5 justify-end">
              <button onClick={() => setAddCor(null)} disabled={addCor.salvando} className="apple-btn-secondary">Cancelar</button>
              <button onClick={confirmarAddCor} disabled={!addCor.cor || addCor.salvando} className="apple-btn-primary disabled:opacity-40">{addCor.salvando ? "Adicionando…" : addCor.cor ? `Adicionar ${addCor.cor}` : "Adicionar"}</button>
            </div>
          </div>
        </div>
      )}
      <ToastContainer />
    </div>
  );
}
