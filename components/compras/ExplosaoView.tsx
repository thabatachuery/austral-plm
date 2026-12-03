"use client";
import { useState, useEffect, useMemo } from "react";
import ColecaoPills from "@/components/ui/ColecaoPills";
import { fetchExplosaoData, avancarFluxoDaEtapa } from "@/lib/db";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { exportToExcel } from "@/lib/export-excel";
import { exportExplosaoPDF } from "@/lib/export-pdf-explosao";
import { fmtBRL } from "@/lib/utils";
import ScrollTable from "@/components/ui/ScrollTable";
import { naColecao, colecoesComTemporadas, type TemporadasPorRef } from "@/lib/colecao";
import MultiSelect from "@/components/ui/MultiSelect";
import { useColunas } from "@/components/ui/ColunasMenu";

type Props = { comprasRows: any[]; variantes: Record<string, string[]>; temporadasPorRef?: TemporadasPorRef };

const QTD_MOST_KEYS = ["qtd_most_var01","qtd_most_var02","qtd_most_var03","qtd_most_var04","qtd_most_var05","qtd_most_var06"] as const;
const VAR_KEYS = ["var01","var02","var03","var04","var05","var06"] as const;

// Etapa da ficha: define quais produtos entram (pelo status) e por quanto a
// quantidade de cada aviamento é multiplicada.
type Modo = "desenvolvimento" | "mostruario" | "producao";
const MODOS: { key: Modo; label: string; regra: string; statusMatch: (s: string) => boolean }[] = [
  { key: "desenvolvimento", label: "Desenvolvimento", regra: "2 peças por variante",
    statusMatch: s => s.includes("DESENVOLVIMENTO") },
  { key: "mostruario",      label: "Mostruário",      regra: "quantidade de mostruário da variante",
    statusMatch: s => s.includes("MOSTRUÁRIO") || s.includes("MOSTRUARIO") },
  { key: "producao",        label: "Produção",        regra: "compra da variante (só pedidos não entregues, com nº de pedido ou data; sem preenchimento = 0)",
    statusMatch: s => s.includes("PRODUÇÃO") || s.includes("PRODUCAO") },
];

// Total da linha (aviamento + cor, somado em todas as refs) + 10%, arredondado
// para cima na dezena até 1000 e de 50 em 50 acima disso:
// 12 → 13,2 → 20 · 792 → 800 · 1020 → 1050 · 1060 → 1100.
// O Math.round tira o resíduo de ponto flutuante (1600 × 1,1 = 1760,0000000002).
function comMargem(q: number): number {
  if (q <= 0) return 0;
  const m = Math.round(q * 1.1 * 1e6) / 1e6;
  const passo = m > 1000 ? 50 : 10;
  return Math.ceil(m / passo) * passo;
}

// Data de hoje em ISO local (não UTC — perto da meia-noite o toISOString()
// vira o dia seguinte e faria um pedido de hoje contar como entregue).
function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Pedido ainda não entregue: sem data marcada, ou com entrega de hoje pra frente.
const pedidoPendente = (dataEntrega: string | null | undefined, hoje: string) => !dataEntrega || dataEntrega >= hoje;

// "1089312842 - C11(2584)|C05(17-1012)|C02(19-0303)" + cor "C05 - BEGE" ->
// "17-1012": o código do fornecedor às vezes junta a referência de cada cor
// num texto só, "CÓDIGO(ref)" separado por "|". Sem essa cor no texto (item
// de cor única, sem essa notação), devolve o texto original sem alterar.
function codigoFornecedorPorCor(codigoFornecedor: string, cor: string): string {
  if (!codigoFornecedor || !cor) return codigoFornecedor;
  const codCor = cor.split(" - ")[0]?.trim();
  if (!codCor) return codigoFornecedor;
  const re = new RegExp(`${codCor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\(([^)]+)\\)`);
  const m = codigoFornecedor.match(re);
  return m ? m[1] : codigoFornecedor;
}

export default function ExplosaoView({ comprasRows, variantes, temporadasPorRef = {} }: Props) {
  const [data, setData] = useState<{ fichas: any[]; avFichas: any[]; avLib: any[]; comprasVar: any[]; tecFichas: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [flFornProd, setFlFornProd] = useState<string[]>([]);
  const [flStatus, setFlStatus] = useState<string[]>([]);
  const [flColecao, setFlColecao] = useState<string[]>([]);
  const [flFornAvi, setFlFornAvi] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [modo, setModo] = useState<Modo>("producao");
  const modoInfo = MODOS.find(m => m.key === modo)!;

  useEffect(() => {
    fetchExplosaoData().then(d => { setData(d); setLoading(false); });
  }, []);

  const avLibMap = useMemo(() => {
    if (!data) return {} as Record<string, { nome: string; fornecedor: string; codForn: string; preco: number; imagem: string; imagensCor: Record<string, string> }>;
    const m: Record<string, { nome: string; fornecedor: string; codForn: string; preco: number; imagem: string; imagensCor: Record<string, string> }> = {};
    data.avLib.forEach((a: any) => {
      m[a.codigo] = { nome: a.nome, fornecedor: a.fornecedor || "", codForn: a.codigo_fornecedor || "", preco: Number(a.preco) || 0, imagem: a.imagem || "", imagensCor: a.imagens_cores || {} };
    });
    return m;
  }, [data]);

  // filter produto rows first — o modo já recorta pela etapa (status), os
  // demais filtros continuam valendo por cima disso.
  const filteredProd = useMemo(() => {
    let r = comprasRows.filter((x: any) => modoInfo.statusMatch((x.status || "").toUpperCase()));
    if (search)     { const q = search.toLowerCase(); r = r.filter((x: any) => (`${x.ref} ${x.descricao}`).toLowerCase().includes(q)); }
    if (flFornProd.length) r = r.filter((x: any) => flFornProd.includes(x.fornecedor));
    if (flStatus.length)   r = r.filter((x: any) => flStatus.includes(x.status));
    if (flColecao.length)  r = r.filter((x: any) => flColecao.some(c => naColecao(x, c, temporadasPorRef)));
    return r;
  }, [comprasRows, search, flFornProd, flStatus, flColecao, modoInfo, temporadasPorRef]);

  const refSet = useMemo(() => new Set(filteredProd.map((r: any) => r.ref as string)), [filteredProd]);

  // map ficha_id → produto_ref for filtered products
  const fichaRefMap = useMemo(() => {
    if (!data) return new Map<number, string>();
    const m = new Map<number, string>();
    // UMA ficha por ref: a compra da variante é da ref, não da temporada. Ref
    // com ficha de outra temporada (ex. 22010059: INVERNO 27 + VERÃO 28 ainda
    // em branco) somava as duas — a vazia entrava sem cor e com a compra
    // inteira da ref, duplicando o aviamento (ET00113 sem cor).
    // Com coleção filtrada: SÓ a ficha daquela temporada (ficha sem temporada
    // marcada vale como da coleção do próprio produto); ref sem ficha da
    // temporada filtrada não entra. Sem filtro: a ficha da coleção do produto,
    // senão a primeira da ref (ordem, depois id).
    const colecaoDoProduto: Record<string, string> = {};
    filteredProd.forEach((p: any) => { colecaoDoProduto[p.ref] = p.colecao || ""; });
    const temporadaDa = (f: any) => f.colecao || colecaoDoProduto[f.produto_ref] || "";
    const porRef: Record<string, any[]> = {};
    data.fichas.forEach((f: any) => { if (refSet.has(f.produto_ref)) (porRef[f.produto_ref] ||= []).push(f); });
    for (const [ref, fs] of Object.entries(porRef)) {
      const ordenadas = [...fs].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.id - b.id);
      const escolhida = flColecao.length
        ? ordenadas.find(f => flColecao.includes(temporadaDa(f)))
        : ordenadas.find(f => f.colecao && f.colecao === colecaoDoProduto[ref]) || ordenadas[0];
      if (escolhida) m.set(escolhida.id, ref);
    }
    return m;
  }, [data, refSet, filteredProd, flColecao]);

  // ref → product fornecedor
  const refFornMap = useMemo(() => {
    const m: Record<string, string> = {};
    filteredProd.forEach((p: any) => { m[p.ref] = p.fornecedor || ""; });
    return m;
  }, [filteredProd]);

  const refIdMap = useMemo(() => {
    const m: Record<string, number> = {};
    filteredProd.forEach((p: any) => { m[p.ref] = p.id; });
    return m;
  }, [filteredProd]);

  // ficha_id → qtd_most per var slot
  const fichaQtdMostMap = useMemo(() => {
    if (!data) return {} as Record<number, (number|null)[]>;
    const m: Record<number, (number|null)[]> = {};
    data.fichas.forEach((f: any) => {
      m[f.id] = QTD_MOST_KEYS.map(k => f[k] ?? null);
    });
    return m;
  }, [data]);

  // Compra de uma variante somando os dois pedidos, mas só os que ainda não
  // foram entregues — se o pedido 1 já chegou e o 2 não, conta só o 2.
  // Sem preenchimento (sem nº de pedido e sem data de entrega) vale × 0: é
  // quantidade solta, não pedido — não entra na explosão de produção. O Linx
  // preenche pedido e data dos pedidos em aberto (lib/variante-compras-sync.ts).
  const preenchido = (pedido: any, data: any) => !!String(pedido ?? "").trim() || !!data;
  const comprasPendentes = (vc: any, hoje: string) =>
    (preenchido(vc.pedido1, vc.data_entrega1) && pedidoPendente(vc.data_entrega1, hoje) ? Number(vc.qtd_compra1) || 0 : 0) +
    (preenchido(vc.pedido2, vc.data_entrega2) && pedidoPendente(vc.data_entrega2, hoje) ? Number(vc.qtd_compra2) || 0 : 0);

  // produto_id → total comprado e pendente (soma de todas as cores) — usado só
  // para aviamentos sem distinção de cor (ex. adesivo, tag), que valem pra peça
  // inteira independente da cor dela.
  const productTotalComprasMap = useMemo(() => {
    if (!data) return {} as Record<number, number>;
    const hoje = hojeISO();
    const m: Record<number, number> = {};
    data.comprasVar.forEach((vc: any) => {
      m[vc.produto_id] = (m[vc.produto_id] || 0) + comprasPendentes(vc, hoje);
    });
    return m;
  }, [data]);

  // produto_id + cor da peça → compra pendente daquela cor especificamente — é
  // o que liga "quantas peças pretas foram compradas" à cor do botão que vai
  // na variante preta (não à compra total do produto, que misturaria cores).
  const comprasPorCorMap = useMemo(() => {
    if (!data) return new Map<string, number>();
    const hoje = hojeISO();
    const m = new Map<string, number>();
    data.comprasVar.forEach((vc: any) => {
      const key = `${vc.produto_id}:${vc.cor}`;
      m.set(key, (m.get(key) || 0) + comprasPendentes(vc, hoje));
    });
    return m;
  }, [data]);

  // ficha_id → cores da peça por variante (do 1º tecido da ficha), na mesma
  // ordem de VAR 01..06 usada em ficha_aviamentos — é o que corresponde a
  // qual variante (cor da peça) usa qual cor de aviamento.
  const fichaCoresMap = useMemo(() => {
    if (!data) return {} as Record<number, string[]>;
    const m: Record<number, string[]> = {};
    data.tecFichas.forEach((t: any) => {
      if (m[t.ficha_id] === undefined) m[t.ficha_id] = t.cores || [];
    });
    return m;
  }, [data]);

  // aggregate: para aviamentos com cor por variante, explode por cor (uma
  // linha por cor de aviamento realmente usada), multiplicando pela compra
  // da variante da peça que usa aquela cor — não a compra total do produto.
  const aggregated = useMemo(() => {
    if (!data) return [];

    type Entry = {
      codigo: string; cor: string; nome: string;
      fornAvi: string; codForn: string; preco: number; imagem: string;
      qtd: number; valorUnit: number;
      refs: Set<string>; fornsProd: Set<string>;
    };
    const byKey: Record<string, Entry> = {};

    const addQty = (av: any, cor: string, ref: string, qty: number) => {
      // Produção: variante sem pedido (compra 0) não entra — nem a ref na
      // lista de refs do aviamento, nem o aviamento que ainda não tem pedido
      // em nenhuma ref (ex. ET0051, PL0002 C03 listando refs com pedido 0).
      if (modo === "producao" && !(qty > 0)) return;
      const key = `${av.codigo}||${cor}`;
      const lib = avLibMap[av.codigo] || { nome: av.codigo, fornecedor: "", codForn: "", preco: 0, imagem: "", imagensCor: {} };
      if (!byKey[key]) {
        byKey[key] = {
          codigo: av.codigo, cor,
          nome: lib.nome, fornAvi: lib.fornecedor,
          // Foto e código do fornecedor específicos da cor, quando existem —
          // sem eles, cai na foto/código genéricos (mesmo comportamento de
          // sempre para itens sem essa distinção por cor).
          codForn: codigoFornecedorPorCor(lib.codForn, cor),
          preco: lib.preco, imagem: lib.imagensCor?.[cor] || lib.imagem,
          qtd: 0, valorUnit: lib.preco || Number(av.valor) || 0,
          refs: new Set(), fornsProd: new Set(),
        };
      }
      byKey[key].qtd += qty;
      byKey[key].refs.add(ref);
      const forn = refFornMap[ref];
      if (forn) byKey[key].fornsProd.add(forn);
    };

    data.avFichas.forEach((av: any) => {
      const ref = fichaRefMap.get(av.ficha_id);
      if (!ref) return;

      const prodId = refIdMap[ref];
      const qtdItem = Number(av.qtd) || 0;
      const qtdMosts = fichaQtdMostMap[av.ficha_id] || [];
      const coresAviamento = VAR_KEYS.map(k => av[k] || "");
      const coresProduto = fichaCoresMap[av.ficha_id] || [];

      // Regras da compra (valem em todas as etapas): em cada variante
      // solicitada de cada ref, a cor do aviamento escolhida nela recebe
      //   qtd do aviamento × peças da variante.
      // Peças da variante: desenvolvimento = 2; mostruário = qtd de mostruário
      // da variante; produção = compra pendente da cor da peça.
      // Depois de somar todas as refs, cada linha (aviamento + cor) leva +10%
      // e arredonda para cima — ver comMargem.
      //
      // Variante solicitada = a que tem cor de peça no 1º tecido da ficha.
      const temCorProduto = coresProduto.some(Boolean);
      const pecasNaVariante = (i: number) =>
        modo === "producao"    ? comprasPorCorMap.get(`${prodId}:${coresProduto[i] || ""}`) || 0
        : modo === "mostruario" ? Number(qtdMosts[i]) || 0
        : 2;

      if (!temCorProduto) {
        // Ficha sem cor no tecido: conta como UMA variante (a cor do aviamento
        // é a primeira preenchida). Antes contava cada VAR com cor de
        // aviamento — e o aviamento costuma vir com a mesma cor repetida nas 6,
        // então uma ref de 1 variante virava 6 (TA0003 da HABIB, ref 20060349).
        const pecas = modo === "producao" ? productTotalComprasMap[prodId] || 0
          : modo === "mostruario" ? qtdMosts.reduce((s: number, v) => s + (Number(v) || 0), 0)
          : 2;
        addQty(av, coresAviamento.find(Boolean) || "", ref, qtdItem * pecas);
        return;
      }

      coresProduto.forEach((corProd, i) => {
        if (!corProd || i >= VAR_KEYS.length) return;
        const semCorPorVariante = !coresAviamento.some(Boolean);
        // Aviamento sem cor (adesivo, tag genérico) vale em toda variante;
        // com cor, só onde a cor foi escolhida.
        if (!semCorPorVariante && !coresAviamento[i]) return;
        addQty(av, semCorPorVariante ? "" : coresAviamento[i], ref, qtdItem * pecasNaVariante(i));
      });
    });

    let rows = Object.values(byKey).map(r => {
      const qtdComMargem = comMargem(r.qtd);
      return {
        ...r,
        qtd: qtdComMargem,
        fornecedor: r.fornAvi,
        fornProd:   Array.from(r.fornsProd).sort().join(", "),
        refs:       Array.from(r.refs).sort().join(", "),
        valorTotal: qtdComMargem * r.valorUnit,
      };
    });

    if (flFornAvi.length) rows = rows.filter(r => flFornAvi.includes(r.fornecedor));
    return rows;
  }, [data, fichaRefMap, avLibMap, refFornMap, refIdMap, fichaQtdMostMap, fichaCoresMap, comprasPorCorMap, productTotalComprasMap, variantes, flFornAvi, modo]);

  const sorted = useMemo(() => {
    if (!sort) return aggregated;
    return [...aggregated].sort((a, b) => {
      const av = (a as any)[sort.key] ?? "", bv = (b as any)[sort.key] ?? "";
      const cmp = typeof av === "number"
        ? av - bv
        : String(av).localeCompare(String(bv), "pt-BR", { sensitivity: "base" });
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [aggregated, sort]);

  const toggleSort = (k: string) => setSort(prev => {
    if (!prev || prev.key !== k) return { key: k, dir: "asc" };
    if (prev.dir === "asc") return { key: k, dir: "desc" };
    return null;
  });

  // distinct filter options
  const uv = (key: string) => Array.from(new Set(comprasRows.map((r: any) => r[key]).filter(Boolean))).sort() as string[];
  // Status ofertados no filtro: só os que existem dentro da etapa escolhida —
  // senão dá pra escolher um status que a etapa já excluiu e a tabela zera.
  const statusOpts = useMemo(() => Array.from(new Set(
    comprasRows.filter((r: any) => modoInfo.statusMatch((r.status || "").toUpperCase())).map((r: any) => r.status).filter(Boolean)
  )).sort() as string[], [comprasRows, modoInfo]);
  const uvFornAvi = useMemo(() => Array.from(new Set(Object.values(avLibMap).map(a => a.fornecedor).filter(Boolean))).sort(), [avLibMap]);

  // Kanban de Fluxo: exportar a explosão de PRODUÇÃO leva as refs que estão em
  // "Pedido emitido" (16) para "Explosão de aviamentos" (17). Desenvolvimento e
  // mostruário não mexem no kanban.
  const { user } = useAuth();
  const avancarKanban = () => {
    if (modo !== "producao") return;
    const refs = Array.from(new Set(sorted.flatMap((r: any) => String(r.refs || "").split(",").map((x: string) => x.trim()).filter(Boolean))));
    avancarFluxoDaEtapa(refs, 17, 18, "Explosão de produção exportada", nomeUsuario(user)).catch(() => {});
  };

  const handleExportPdf = async () => {
    setGeneratingPdf(true);
    try {
      const date = new Date().toLocaleDateString("pt-BR").replace(/\//g, "-");
      await exportExplosaoPDF(sorted, { fornProd: flFornProd.join(", "), status: flStatus.join(", "), colecao: flColecao.join(", "), fornAvi: flFornAvi.join(", "), etapa: modoInfo.label }, `explosao_aviamentos_${modo}_${date}`);
      avancarKanban();
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleExport = () => {
    const headers = ["Código", "Cor", "Nome", "Cód. Forn.", "Forn. Aviamento", "Fornecedor", "Qtd Total", "Vlr. Unit (R$)", "Vlr. Total (R$)", "Referências"];
    const dataRows = sorted.map(r => [r.codigo, r.cor, r.nome, r.codForn, r.fornecedor, r.fornProd, r.qtd, r.valorUnit, r.valorTotal, r.refs]);
    const date = new Date().toLocaleDateString("pt-BR").replace(/\//g, "-");
    exportToExcel(`explosao_aviamentos_${modo}_${date}`, headers, dataRows);
    avancarKanban();
  };

  const COLS = [
    { key: "_img",      label: "",               w: 64  },
    { key: "codigo",    label: "Código",          w: 110 },
    { key: "cor",       label: "Cor",             w: 100 },
    { key: "nome",      label: "Nome",            w: 240 },
    { key: "codForn",   label: "Cód. Forn.",      w: 120 },
    { key: "fornecedor",label: "Forn. Aviamento", w: 160 },
    { key: "fornProd",  label: "Fornecedor",      w: 150 },
    { key: "qtd",       label: "Qtd Total +10%",  w: 120, num: true },
    { key: "valorUnit", label: "Vlr. Unit",       w: 110, num: true, fmt: fmtBRL },
    { key: "valorTotal",label: "Vlr. Total",      w: 120, num: true, fmt: fmtBRL },
    { key: "refs",      label: "Referências",     w: 280 },
  ] as const;

  // Menu "Colunas": Código fica sempre visível
  const colunas = useColunas("plm_cols_explosao", COLS.map(c => ({ key: c.key, label: c.key === "_img" ? "Imagem" : c.label })), ["codigo"]);
  const COLS_VIS = COLS.filter(c => colunas.visivel(c.key));

  if (loading) return <div className="plm-loading"><div className="plm-loading-spinner" /><span>Carregando explosão...</span></div>;

  return (
    <div>
      {/* Etapa da ficha — define quais produtos entram e por quanto multiplica */}
      <div className="apple-card p-4 mb-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Etapa</span>
          <div className="flex bg-[var(--bg-secondary)] rounded-lg border border-[var(--separator)] p-0.5 gap-0.5">
            {MODOS.map(m => (
              <button key={m.key} onClick={() => { setModo(m.key); setFlStatus([]); }}
                className={`text-[12px] font-semibold px-3.5 py-1.5 rounded-md transition-all ${modo === m.key ? "bg-[var(--system-blue)] text-white" : "text-[var(--label-secondary)] hover:text-[var(--label-primary)]"}`}>
                {m.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[var(--label-tertiary)]">
            quantidade do aviamento na variante × <span className="font-semibold text-[var(--label-secondary)]">{modoInfo.regra}</span>, somado nas refs, + 10% arredondado para cima (dezena até 1000; acima, de 50 em 50)
          </span>
        </div>
      </div>

      <ColecaoPills colecoes={colecoesComTemporadas(comprasRows, temporadasPorRef)} ativas={flColecao} onChange={setFlColecao} />
      {/* Filters */}
      <div className="apple-card p-4 mb-4 bg-[var(--bg-secondary)]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Filtrar por</span>
          {(search || flFornProd.length || flStatus.length || flColecao.length || flFornAvi.length) ? (
            <button onClick={() => { setSearch(""); setFlFornProd([]); setFlStatus([]); setFlColecao([]); setFlFornAvi([]); }} className="text-[12px] text-[var(--system-blue)] font-medium">Limpar</button>
          ) : null}
        </div>
        <div className="mb-2.5" style={{ position: "relative" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--label-tertiary)" strokeWidth="2.2" strokeLinecap="round"
            style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar ref ou descrição…"
            className="apple-input w-full text-[12px] py-1.5" style={{ paddingLeft: 28 }} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">Fornecedor (Produto)</label>
            <MultiSelect value={flFornProd} options={uv("fornecedor")} onChange={setFlFornProd} todos="Todos" className="text-[12px] py-1.5" />
          </div>
          <div>
            <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">Status Atual</label>
            <MultiSelect value={flStatus} options={statusOpts} onChange={setFlStatus} todos="Todos" className="text-[12px] py-1.5" />
          </div>
          <div>
            <label className="text-[11px] text-[var(--label-secondary)] mb-1 block font-medium">Fornecedor de Aviamento</label>
            <MultiSelect value={flFornAvi} options={uvFornAvi as string[]} onChange={setFlFornAvi} todos="Todos" className="text-[12px] py-1.5" />
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        {/* Números em cards: o principal em preto com número neon (identidade) */}
        <div className="rounded-2xl px-4 py-3 min-w-[180px]" style={{ background: "var(--plm-tinta)" }}>
          <div className="text-[12px]" style={{ color: "#B5AFA7" }}>Linhas de aviamento</div>
          <div className="text-[26px] font-bold tabnum tracking-[-0.03em]" style={{ color: "var(--plm-neon)" }}>{sorted.length}</div>
        </div>
        <div className="apple-card rounded-2xl px-4 py-3 min-w-[180px]">
          <div className="text-[12px] text-[var(--label-secondary)]">Referências</div>
          <div className="text-[26px] font-bold tabnum tracking-[-0.03em]">{filteredProd.length}</div>
        </div>
        <div className="ml-auto flex gap-2">
          {colunas.menu}
          <button onClick={handleExport} className="apple-input flex items-center gap-2 cursor-pointer transition-all hover:!border-[var(--system-green)] hover:text-[var(--system-green)]" title="Exportar para Excel">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Exportar
          </button>
          <button onClick={handleExportPdf} disabled={generatingPdf} className={`apple-input flex items-center gap-2 cursor-pointer transition-all hover:!border-[var(--system-red)] hover:text-[var(--system-red)] ${generatingPdf ? "opacity-60 cursor-not-allowed" : ""}`} title="Exportar PDF com imagens">
            {generatingPdf
              ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="animate-spin"><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>
              : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>}
            {generatingPdf ? "Gerando…" : "Exportar PDF"}
          </button>
        </div>
      </div>

      {/* Table */}
      <ScrollTable>
        <table className="plm-table" style={{ width: "max-content", minWidth: "100%" }}>
          <thead>
            <tr>
              {COLS_VIS.map(c => {
                const isActive = sort?.key === c.key;
                return (
                  <th key={c.key} style={{ width: c.w, minWidth: c.w }}>
                    {c.key === "_img" ? null : (
                      <button onClick={() => toggleSort(c.key)} className={`inline-flex items-center gap-1 select-none cursor-pointer hover:text-[var(--label-primary)] transition-colors ${isActive ? "text-[var(--system-blue)]" : ""}`}>
                        <span>{c.label}</span>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={isActive ? "opacity-100" : "opacity-30"}>
                          {isActive && sort?.dir === "desc" ? <path d="M6 9l6 6 6-6" /> : <path d="M18 15l-6-6-6 6" />}
                        </svg>
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={`${r.codigo}||${r.cor}||${i}`}>
                {COLS_VIS.map(c => {
                  if (c.key === "_img") return (
                    <td key="_img" style={{ width: c.w, minWidth: c.w, textAlign: "center", padding: "4px 6px" }}>
                      {r.imagem
                        ? <img src={r.imagem} alt={r.nome} style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8, border: "1px solid var(--separator)", display: "inline-block" }} />
                        : <div style={{ width: 44, height: 44, borderRadius: 8, border: "1px dashed var(--separator)", background: "var(--bg-secondary)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--label-quaternary)" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                          </div>}
                    </td>
                  );
                  const val = (r as any)[c.key];
                  const display = (c as any).fmt ? (c as any).fmt(val) : val ?? "—";
                  const isEmpty = val == null || val === "" || val === 0;
                  return (
                    <td key={c.key} style={{ width: c.w, minWidth: c.w, textAlign: (c as any).num ? "right" : "left" }}>
                      <span title={typeof display === "string" ? display : undefined} className={`text-[13px] px-2.5 py-1 block line-clamp-2 ${ (c as any).num ? "tabnum" : ""} ${isEmpty ? "text-[var(--label-quaternary)]" : ""}`}>
                        {(c as any).num && val === 0 ? "—" : display}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr><td colSpan={COLS_VIS.length} className="py-16 text-center text-[var(--label-tertiary)]">Nenhum aviamento encontrado</td></tr>
            )}
          </tbody>
        </table>
      </ScrollTable>
    </div>
  );
}
