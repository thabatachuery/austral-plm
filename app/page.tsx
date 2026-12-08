"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import DevTable from "@/components/dev/DevTable";
import VariantesTable from "@/components/dev/VariantesTable";
import CadView from "@/components/cadastros/CadView";
import MedidasView from "@/components/medidas/MedidasView";
import FichaModal from "@/components/ficha/FichaModal";
import PreProducaoView from "@/components/preproducao/PreProducaoView";
import LogoPLM from "@/components/ui/LogoPLM";
import LaudoPPPedidosModal from "@/components/preproducao/LaudoPPPedidosModal";
import DashboardView from "@/components/dashboard/DashboardView";
import LoginModal from "@/components/auth/LoginModal";
import SetNewPasswordModal from "@/components/auth/SetNewPasswordModal";
import UsersModal from "@/components/settings/UsersModal";
import AlertaFichaModal, { type Alerta } from "@/components/ui/AlertaFichaModal";

// Popup "alteração na ficha": desligado por enquanto (pedido da Thabata, 23/11).
// As alterações continuam sendo registradas; true volta a mostrar as pendentes.
const POPUP_ALTERACOES_ATIVO = false;
import ExplosaoView from "@/components/compras/ExplosaoView";
import FluxoKanbanView from "@/components/dev/FluxoKanbanView";
import MapaColecaoView from "@/components/dev/MapaColecaoView";
import MapaEntregasView from "@/components/dev/MapaEntregasView";
import EtiquetasLineView from "@/components/dev/EtiquetasLineView";
import CalendarioView from "@/components/calendario/CalendarioView";
import EnviosView from "@/components/envios/EnviosView";
import RankingView from "@/components/ranking/RankingView";
import { fetchControleFluxo, fetchProdutos, fetchAllVariantes, fetchVariantesPorColecao, fetchTemporadasPorRef, fetchAlertasPendentes, marcarAlertasCiente, mapProduto } from "@/lib/db";
import { COMPRAS_STATUS_ALLOW } from "@/lib/constants";
import { subscribeRealtime } from "@/lib/realtime";
import { nomeUsuario } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";

const TABS = [
  { id: "dashboard",  label: "Dashboard",      icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" },
  { id: "calendario",  label: "Calendário",    icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" },
  { id: "ranking_vendas",  label: "Ranking de Vendas",  icon: "M3 3v18h18M7 15l4-4 3 3 6-6M15 8h5v5" },
  { id: "ranking_estoque", label: "Ranking de Estoque", icon: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" },
  { id: "dev",        label: "Desenvolvimento", icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" },
  { id: "dev_fluxo",  label: "Controle de Fluxo", icon: "M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" },
  { id: "dev_mapa",      label: "Mapa de Coleção",   icon: "M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" },
  { id: "dev_etiquetas", label: "Etiquetas Line",    icon: "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z" },
  { id: "variantes",  label: "Variantes",       icon: "M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" },
  { id: "preprod",    label: "Pré-Produção",    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 13l2 2 4-4" },
  { id: "envios",     label: "Envios",          icon: "M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" },
  { id: "cad",        label: "Cadastros",       icon: "M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" },
  { id: "medidas",    label: "Tab. medidas",    icon: "M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" },
] as const;

const COMPRAS_TABS = [
  { id: "compras_dev",       label: "Preços", icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" },
  { id: "compras_variantes", label: "Compra x Variante", icon: "M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" },
  { id: "compras_explosao",  label: "Explosão de Aviamentos", icon: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" },
  { id: "compras_entregas",  label: "Mapa de Entregas", icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" },
];

type Tab = (typeof TABS)[number]["id"] | "compras_dev" | "compras_variantes" | "compras_explosao" | "compras_entregas" | "dev_fluxo" | "dev_mapa" | "dev_etiquetas" | "calendario" | "envios";

export default function Home() {
  const { user, loading: authLoading, signOut, passwordRecovery } = useAuth();
  const isAdmin = user?.app_metadata?.role === "admin";
  const perms: Record<string, boolean> = user?.app_metadata?.permissions || {};
  const canSection = (key: string) => isAdmin || perms[key] === true;
  const [tab, setTabState] = useState<Tab>("dashboard");
  // Lembra o menu aberto: no celular o navegador descarta a aba em segundo
  // plano e, ao voltar, recarrega a página — sem isso caía sempre no Dashboard.
  useEffect(() => {
    try {
      const salvo = sessionStorage.getItem("plm-tab") as Tab | null;
      if (salvo && [...TABS, ...COMPRAS_TABS].some(t => t.id === salvo)) setTabState(salvo);
    } catch {}
  }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    try { sessionStorage.setItem("plm-tab", t); } catch {}
  };
  const [rows, setRows] = useState<any[]>([]);
  const [variantes, setVariantes] = useState<Record<string, string[]>>({});
  const [variantesPorColecao, setVariantesPorColecao] = useState<Record<string, Record<string, string[]>>>({});
  const [temporadasPorRef, setTemporadasPorRef] = useState<Record<string, string[]>>({});
  const comprasRows = rows.filter(r => COMPRAS_STATUS_ALLOW.includes(r.status));
  const [fichaRow, setFichaRow] = useState<any>(null);
  const [laudoRow, setLaudoRow] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showUsers, setShowUsers] = useState(false);
  const [alertaFila, setAlertaFila] = useState<Alerta[]>([]);
  // Pré-produção pendente (produção liberada sem laudo) — contador vermelho no menu.
  const [statusPPPorRef, setStatusPPPorRef] = useState<Record<string, string>>({});
  useEffect(() => {
    fetchControleFluxo().then(data => {
      const m: Record<string, string> = {};
      data.forEach((r: any) => { m[r.produto_ref] = r.status_pre_producao || ""; });
      setStatusPPPorRef(m);
    }).catch(() => {});
  }, [tab]);
  const preProdPendente = rows.filter(r => r.status === "PRODUÇÃO LIBERADA" && !statusPPPorRef[r.ref]).length;

  const loadData = useCallback(async () => {
    setLoading(true);
    const [prods, vars, varsPorCol, temps] = await Promise.all([fetchProdutos(), fetchAllVariantes(), fetchVariantesPorColecao(), fetchTemporadasPorRef()]);
    setRows(prods);
    setVariantesPorColecao(varsPorCol);
    setTemporadasPorRef(temps);
    setVariantes(vars);
    setLoading(false);
  }, []);

  useEffect(() => { if (user) loadData(); }, [loadData, user]);

  /* ── Alertas pendentes: avisos de alteração em fichas liberadas que este
     usuário ainda não deu "ciente" (inclusive de quando estava offline) ── */
  useEffect(() => {
    if (!user) return;
    fetchAlertasPendentes(user.id).then(setAlertaFila);
  }, [user]);

  /* As alterações de uma mesma edição chegam com o mesmo grupo_id e viram um
     aviso só. Alerta antigo (anterior à coluna grupo_id) tem grupo nulo e vale
     por si, como sempre valeu. */
  const gruposAlerta = useMemo(() => {
    // Objeto + lista de ordem em vez de Map: o projeto compila para ES5 e
    // iterar Map exige downlevelIteration.
    const porGrupo: Record<string, Alerta[]> = {};
    const ordem: string[] = [];
    for (const a of alertaFila) {
      const chave = a.grupo_id || `id:${a.id}`;
      if (!porGrupo[chave]) { porGrupo[chave] = []; ordem.push(chave); }
      porGrupo[chave].push(a);
    }
    return ordem.map(chave => porGrupo[chave]);
  }, [alertaFila]);

  const grupoAtual = gruposAlerta[0];
  const handleAlertaCiente = async () => {
    if (!user || !grupoAtual) return;
    const ids = grupoAtual.map((a: Alerta) => a.id);
    const noGrupo = new Set(ids);
    await marcarAlertasCiente(ids, user.id);
    setAlertaFila(prev => prev.filter(a => !noGrupo.has(a.id)));
  };

  /* Válvula para quem volta de férias com a fila cheia: sem isso, era clicar
     "OK, CIENTE" uma vez por aviso até o fim. */
  const handleAlertaCienteTodos = async () => {
    if (!user || !alertaFila.length) return;
    await marcarAlertasCiente(alertaFila.map(a => a.id), user.id);
    setAlertaFila([]);
  };

  /* ── Realtime: sincroniza produtos e variantes entre usuários ── */
  useEffect(() => {
    if (!user) return;
    let varTimer: ReturnType<typeof setTimeout> | null = null;
    let rowsTimer: ReturnType<typeof setTimeout> | null = null;
    let isMounted = true;

    const reloadVariants = () => {
      if (varTimer) clearTimeout(varTimer);
      varTimer = setTimeout(async () => {
        if (!isMounted) return; // Previne update após desmonte
        const [vars, varsPorCol, temps] = await Promise.all([fetchAllVariantes(), fetchVariantesPorColecao(), fetchTemporadasPorRef()]);
        if (!isMounted) return;
        setVariantes(vars);
        setVariantesPorColecao(varsPorCol);
        setTemporadasPorRef(temps);
      }, 1000);
    };
    // Compras/fluxo não têm patch incremental de linha — recarrega a tabela toda, com debounce.
    const reloadRows = () => {
      if (rowsTimer) clearTimeout(rowsTimer);
      rowsTimer = setTimeout(async () => {
        if (!isMounted) return;
        const prods = await fetchProdutos();
        if (!isMounted) return;
        setRows(prods);
      }, 1000);
    };
    const unsub = subscribeRealtime("produtos-sync", [
      {
        table: "produtos",
        // O realtime entrega a linha crua do banco (descricao, drop_num…), e a
        // tela lê desc/drop. Sem passar por mapProduto o valor novo chegava numa
        // chave que ninguém renderiza: a descrição alterada por outro usuário
        // simplesmente não aparecia até dar F5.
        onInsert: (row) => setRows(prev => {
          if (prev.some(r => r.id === row.id)) return prev;
          return [...prev, mapProduto(row)];
        }),
        onUpdate: (row) => setRows(prev => prev.map(r => {
          if (r.id !== row.id) return r;
          const novo = mapProduto(row);
          // SKU antigo pode não ter composição gravada — na carga ela vem
          // derivada do cadastro de tecidos. Não descarta essa derivada se o
          // tecido nem mudou.
          if (!novo.composicao && novo.tecido === r.tecido) novo.composicao = r.composicao;
          return { ...r, ...novo };
        })),
        onDelete: (old) => setRows(prev => prev.filter(r => r.id !== old.id)),
      },
      {
        table: "ficha_tecidos",
        onInsert: reloadVariants,
        onUpdate: reloadVariants,
        onDelete: reloadVariants,
      },
      {
        table: "controle_fluxo",
        onInsert: reloadRows,
        onUpdate: reloadRows,
        onDelete: reloadRows,
      },
      {
        table: "produto_variante_compras",
        onInsert: reloadRows,
        onUpdate: reloadRows,
        onDelete: reloadRows,
      },
    ]);
    return () => {
      isMounted = false;
      if (varTimer) clearTimeout(varTimer);
      if (rowsTimer) clearTimeout(rowsTimer);
      unsub();
    };
  }, [user]);

  /* ── Realtime: popup de alerta pros outros usuários quando alguém altera
     campo/cor/tecido/aviamento de um SKU já liberado/repilotando ── */
  useEffect(() => {
    if (!user) return;
    const unsub = subscribeRealtime("alertas-sync", [
      {
        table: "alertas",
        onInsert: (row) => {
          if (row.alterado_por_user_id === user.id) return; // não avisa quem fez a própria alteração
          setAlertaFila(prev => [...prev, row]);
        },
      },
    ]);
    return unsub;
  }, [user]);

  /* A ficha lê descrição, tecido, composição e companhia direto do SKU, mas
     recebe uma cópia congelada no instante em que abriu. Sem isso, alterar o
     produto em Desenvolvimento (aqui ou em outra máquina, via realtime) não
     chegava na ficha aberta nem no PDF gerado a partir dela. */
  useEffect(() => {
    if (!fichaRow) return;
    const atual = rows.find(r => r.id === fichaRow.id);
    if (!atual || !Object.keys(atual).some(k => atual[k] !== fichaRow[k])) return;
    setFichaRow((prev: any) => prev && prev.id === atual.id ? { ...prev, ...atual } : prev);
  }, [rows, fichaRow]);

  const handleFichaSave = async (updatedRow: any, variantesChanged = true) => {
    setRows(prev => prev.map(r => r.id === updatedRow.id ? updatedRow : r));
    setFichaRow(updatedRow);
    // Variantes só derivam das cores dos tecidos — evita um fetch completo do
    // sistema a cada auto-save quando o que mudou não afeta variantes.
    if (variantesChanged) {
      const vars = await fetchAllVariantes();
      setVariantes(vars);
    }
  };

  if (authLoading) return (
    <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-secondary)" }}>
      <div className="plm-loading"><div className="plm-loading-spinner" /></div>
    </div>
  );
  if (!user) return <LoginModal />;
  if (passwordRecovery) return <SetNewPasswordModal />;

  const today = new Date();
  const dateStr = today.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const greeting = today.getHours() < 12 ? "Bom dia" : today.getHours() < 18 ? "Boa tarde" : "Boa noite";
  const activeTab = [...TABS, ...COMPRAS_TABS].find(t => t.id === tab);

  return (
    <div className="plm-shell">
      {/* ═══ MOBILE OVERLAY ═══ */}
      <div className={`plm-sidebar-overlay ${mobileOpen ? "mobile-open" : ""}`} onClick={() => setMobileOpen(false)} />
      {/* ═══ SIDEBAR ═══ */}
      <aside className={`plm-sidebar ${sidebarCollapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="plm-sidebar-header">
          <div className="plm-logo">
            <div className="plm-logo-icon">
              <LogoPLM size={36} />
            </div>
            {!sidebarCollapsed && <span className="plm-logo-text">AUSTRAL PLM<small>by AusTab</small></span>}
          </div>
          <button onClick={() => setSidebarCollapsed(!sidebarCollapsed)} aria-label={sidebarCollapsed ? "Expandir menu" : "Recolher menu"} className="plm-sidebar-toggle">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={sidebarCollapsed ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} /></svg>
          </button>
        </div>

        <nav className="plm-nav">
          {/* Menu lateral em setores. A ordem de cada setor é a lista de ids abaixo. */}
          {([
            { titulo: "Menu",        ids: ["dashboard", "calendario", "ranking_vendas", "ranking_estoque", "dev_fluxo"] },
            { titulo: "Estilo",      ids: ["dev", "variantes", "dev_mapa", "preprod"] },
            { titulo: "Compras",     ids: ["compras_dev", "compras_variantes", "compras_explosao", "compras_entregas"] },
            { titulo: "Organização", ids: ["envios", "cad", "medidas", "dev_etiquetas"] },
          ]).map((grupo, gi) => (
            <div key={grupo.titulo}>
              <div className="plm-nav-label" style={gi ? { marginTop: 8 } : undefined}>{!sidebarCollapsed && grupo.titulo}</div>
              {grupo.ids
                .map(id => [...TABS, ...COMPRAS_TABS].find(t => t.id === id))
                .filter((t): t is NonNullable<typeof t> => !!t)
                .filter(t => {
                  if (t.id === "cad")     return canSection("can_cadastros");
                  if (t.id === "medidas") return canSection("can_medidas");
                  if (t.id === "preprod") return canSection("can_preproducao");
                  return true;
                })
                .map(t => (
                  <button key={t.id} onClick={() => { setTab(t.id as Tab); setMobileOpen(false); }} className={`plm-nav-item ${tab === t.id ? "active" : ""}`}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
                    {!sidebarCollapsed && <span>{t.label}</span>}
                    {t.id === "preprod" && preProdPendente > 0 && (
                      <span className="plm-nav-badge" title={`${preProdPendente} sem laudo de pré-produção`}>{preProdPendente}</span>
                    )}
                  </button>
                ))}
            </div>
          ))}
          {/* Fim do menu: traço + respiro, para não parecer cortado */}
          <div className="plm-nav-fim" aria-hidden="true" />
        </nav>

      </aside>

      {/* ═══ MAIN ═══ */}
      <main className="plm-main">
        {/* Header */}
        <header className="plm-header">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className="mobile-menu-btn w-9 h-9 rounded-lg bg-[var(--bg-secondary)] items-center justify-center text-[var(--label-secondary)]" style={{ display: "none" }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
            </button>
            <div>
              <h1 className="plm-header-title">{activeTab?.label || "Dashboard"}</h1>
              <p className="plm-header-subtitle">{greeting} — <span style={{ textTransform: "capitalize" }}>{dateStr}</span></p>
            </div>
          </div>
          <div className="plm-header-actions">
            <div className="plm-header-badge">
              <span className="plm-header-badge-dot" />
              <span>{rows.filter(r => r.status === "DESENVOLVIMENTO").length} em desenvolvimento</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, borderLeft: "1px solid var(--separator)", paddingLeft: 12 }}>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--label-primary)", lineHeight: 1.3 }}>
                  {nomeUsuario(user)}
                </div>
                <div style={{ fontSize: 11, color: "var(--label-tertiary)", lineHeight: 1.2 }}>{user.email}</div>
              </div>
              <button
                onClick={() => setShowUsers(true)}
                aria-label="Gerenciar usuários"
                title="Gerenciar usuários"
                style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid var(--separator)", background: "var(--bg-secondary)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--label-tertiary)", transition: "all .15s" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--system-blue)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--system-blue)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--separator)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--label-tertiary)"; }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/>
                </svg>
              </button>
              <button
                onClick={signOut}
                aria-label="Sair"
                title="Sair"
                style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid var(--separator)", background: "var(--bg-secondary)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--label-tertiary)", transition: "all .15s" }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--system-red)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--system-red)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--separator)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--label-tertiary)"; }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
              </button>
            </div>
          </div>
        </header>

        {/* Content */}
        <div className="plm-content">
          {loading && <div className="plm-loading"><div className="plm-loading-spinner" /><span>Carregando...</span></div>}
          {!loading && tab === "dashboard" && <DashboardView rows={rows} variantes={variantes} variantesPorColecao={variantesPorColecao} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "calendario" && <CalendarioView />}
          {!loading && tab === "ranking_vendas" && <RankingView key="vendas" modo="vendas" rows={rows} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "ranking_estoque" && <RankingView key="estoque" modo="estoque" rows={rows} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "dev" && <DevTable rows={rows} setRows={setRows} onOpenFicha={setFichaRow} userEmail={user.email!} temporadasPorRef={temporadasPorRef} variantes={variantes} variantesPorColecao={variantesPorColecao} />}
          {/* Controle de Fluxo = kanban de etapas (substituiu a tabela de datas) */}
          {!loading && tab === "dev_fluxo" && <FluxoKanbanView rows={rows} temporadasPorRef={temporadasPorRef} onOpenFicha={setFichaRow} userNome={nomeUsuario(user)} perm={{ isAdmin, estilo: perms["fluxo_estilo"] === true, compras: perms["compras_fluxo"] === true }} />}
          {!loading && tab === "variantes" && <VariantesTable rows={rows} variantes={variantes} variantesPorColecao={variantesPorColecao} temporadasPorRef={temporadasPorRef} onOpenFicha={setFichaRow} onVariantesMudaram={async () => { const [vars, varsPorCol] = await Promise.all([fetchAllVariantes(), fetchVariantesPorColecao()]); setVariantes(vars); setVariantesPorColecao(varsPorCol); }} />}
          {!loading && tab === "preprod" && canSection("can_preproducao") && <PreProducaoView rows={rows} onOpenLaudo={setLaudoRow} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "envios" && <EnviosView />}
          {!loading && tab === "cad" && canSection("can_cadastros") && <CadView />}
          {!loading && tab === "medidas" && canSection("can_medidas") && <MedidasView />}
          {!loading && tab === "compras_dev" && <DevTable rows={comprasRows} setRows={setRows} onOpenFicha={setFichaRow} userEmail={user.email!} temporadasPorRef={temporadasPorRef} variantes={variantes} variantesPorColecao={variantesPorColecao} permPrefix="compras_" hiddenColumns={["piloto_most","tab_medidas"]} />}
          {!loading && tab === "compras_variantes" && <VariantesTable rows={comprasRows} variantes={variantes} variantesPorColecao={variantesPorColecao} temporadasPorRef={temporadasPorRef} onOpenFicha={setFichaRow} readOnly compras setRows={setRows} canEditOrders={isAdmin || perms["compras_pedidos"] === true} />}
          {!loading && tab === "compras_explosao" && <ExplosaoView comprasRows={comprasRows} variantes={variantes} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "compras_entregas" && <MapaEntregasView temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "dev_mapa" && <MapaColecaoView rows={rows} temporadasPorRef={temporadasPorRef} />}
          {!loading && tab === "dev_etiquetas" && <EtiquetasLineView rows={rows} setRows={setRows} variantes={variantes} temporadasPorRef={temporadasPorRef} />}
        </div>
      </main>

      {fichaRow && <FichaModal row={fichaRow} onClose={() => { setFichaRow(null); fetchTemporadasPorRef().then(setTemporadasPorRef).catch(() => {}); }} onSave={handleFichaSave} temTemporadas={!!temporadasPorRef[fichaRow.ref]?.length} somenteLeitura={tab === "compras_dev"} />}
      {laudoRow && <LaudoPPPedidosModal row={laudoRow} onClose={() => setLaudoRow(null)} />}
      {showUsers && <UsersModal onClose={() => setShowUsers(false)} />}
      {POPUP_ALTERACOES_ATIVO && grupoAtual && <AlertaFichaModal grupo={grupoAtual} avisosPendentes={gruposAlerta.length} alteracoesPendentes={alertaFila.length} onCiente={handleAlertaCiente} onCienteTodos={handleAlertaCienteTodos} />}
    </div>
  );
}
