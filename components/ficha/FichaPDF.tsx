"use client";
import { Fragment } from "react";
import { COR_PALETTE } from "@/lib/cor-palette";
import { valorNoTamanho, calcularDaBase, ampliacoesDaBase, toleranciaComSinal, num as tamNum } from "@/lib/tamanhos";
import type { ResultadoPeso } from "@/lib/peso";
import { fotosParaExibir } from "@/lib/aviamento-fotos";
import { QRCodeSVG } from "qrcode.react";
import { custoAviamentosPorPeca } from "@/lib/etiquetas-tamanho";
import { semCoresCanceladas } from "@/lib/line";
import { MOST_ACOES, MOST_CURTO, MOST_TOM, type MostruarioFicha } from "@/lib/mostruario";
// Etiqueta embaixo de cada cor na tabela de variantes do PDF.
const MOST_ETIQUETA_COR = { PEDIR: "FAZER MOSTRUÁRIO", ANTIGO: "NÃO FAZER MOSTRUÁRIO", BANDEIRA: "BANDEIRA DE COR" } as const;
import { criarTradutor, rotuloProva, rotuloFotosProva, rotuloAnotacoesProva, tituloFichaEstamparia, tituloTecnicas, traduzirPontoMedida } from "@/lib/ficha-i18n";

type Props = {
  row: any; tec: any[]; avi: any[]; pil: any[]; pts: any[]; grad: any[];
  pv: Record<string, { p1: string; p2: string; p3: string }>;
  an: Record<string, { texto: string; video: string }>;
  img: string | null; imgModelo: string | null; imgModoMedir?: string | null;
  estagio?: string;
  imgFrente?: string | null; imgCostas?: string | null;
  hasEstamparia: boolean; estamparia?: any; pantones?: Record<string, any>;
  tingimento?: Record<string, string>;
  obs?: string; statusLib?: string; tecCad?: any[]; tabelaEspecial?: boolean;
  // cotacao: PDF que vai para cotação com outras confecções — sai sem o fornecedor da peça.
  sections?: { ficha: boolean; estamparia: boolean; liberacao: boolean; graduacao: boolean; cotacao?: boolean };
  ncm?: string;
  peso?: ResultadoPeso | null;
  vcCompras?: Record<string, any>;
  provaInfo?: Record<string, { data: string; status: string; link: string; fotoFrente: string; fotoLado: string; fotoCostas: string; tipo: string; videoArquivo?: string }>;
  gradTamanhos?: string[]; gradBase?: string; tabTamanhos?: string[];
  // Ficha de fornecedor importado: imprime os rótulos em inglês.
  importado?: boolean;
  // Ficha técnica do tecido (PDF do Cadastros › Tecidos) já convertida em
  // imagens, uma por página — vai no final, depois de todas as seções.
  fichasTecido?: { nome: string; paginas: string[] }[];
  // Temporada da ficha aberta (clássicos), impressa junto da coleção.
  temporada?: string | null;
  // Cores canceladas no LINE: saem do PDF (a coluna da variante inteira).
  coresCanceladas?: string[];
  // Mostruário: total da referência e decisão de cada cor (lib/mostruario.ts).
  mostruario?: MostruarioFicha | null;
};

/* ── Design tokens ── */
const navy = "#16171D";
// Imagem que se ajusta ao bloco (pai com position: relative e altura vinda do
// flex) e encolhe inteira — nunca é cortada.
const IMG_CABE: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" };
const accent = "#16171D";
const muted = "#57534E";
const light = "#7D776F";
const line = "#E3DDD6";
const lineDark = "#CFC8C0";
// Fundo transparente: o PDF é impresso e o cinza claro só gastava tinta.
const bg = "transparent";
const success = "#138350";
const warn = "#E0A800";
// Âmbar escuro: o warn puro em corpo 6,5px sobre fundo claro fica fraco no papel.
const warnDark = "#6E5200";
const danger = "#D3342E";
const white = "#FFFFFF";

// Cor cancelada no LINE não vai pro papel: tira a variante de todas as
// tabelas por posição antes de desenhar (ver lib/line.ts).
export default function FichaPDF(props: Props) {
  return <FichaPDFConteudo {...semCoresCanceladas(props, props.coresCanceladas || [])} />;
}

function FichaPDFConteudo({ row, tec, avi, pil, pts, grad, pv, an, img, imgModelo, imgModoMedir, estagio, imgFrente, imgCostas, hasEstamparia, estamparia, pantones, tingimento, obs, statusLib, tecCad, sections, ncm, peso, vcCompras, provaInfo, gradTamanhos = [], gradBase = "", tabTamanhos = [], importado = false, fichasTecido = [], temporada = null, mostruario = null }: Props) {
  const sec = sections || { ficha: true, estamparia: true, liberacao: true, graduacao: true };
  const semForn = !!sec.cotacao;
  const subOpForn = [row.operacao, semForn ? "" : row.fornecedor].filter(Boolean).join(" · ");
  // "t" já nomeia o tecido em vários map deste arquivo — o tradutor é "tr".
  const tr = criarTradutor(importado);
  // Temporada impressa: a da ficha aberta; ref sem temporadas, a coleção.
  const temporadaVista = temporada || row?.colecao || "";
  const compOf = (nome: string) => (tecCad || []).find((t: any) => t.nome === nome)?.comp || "";
  // Foto do tecido (Cadastros › Tecidos) — impressa junto do desenho técnico
  const imgTecOf = (nome: string) => (tecCad || []).find((t: any) => t.nome === nome)?.imagem || "";
  const fotosTec = tec
    .map((t, i) => ({ i, nome: t.artigo, url: imgTecOf(t.artigo) }))
    .filter(f => f.url);
  const avT = custoAviamentosPorPeca(avi, row.grade, row.linha);
  const tm = row.tab_medidas || "";
  // tamNum trata a vírgula decimal ("2,5"); parseFloat pararia nela.
  const gd = (t: string, m: string) => { if (!m) return ""; const a = tamNum(t), b = tamNum(m); if (isNaN(a) || isNaN(b)) return ""; const d = b - a; return d === 0 ? "0" : d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1); };
  const artes = estamparia?.artes || [];
  // Tecido 1 usa pantones.var01…; os demais, pantones.porTecido[i] (ou o que
  // estiver no próprio tecido, quando vem direto da tela da ficha).
  const pantoneDoTecido = (i: number): Record<string, string> | null =>
    i === 0 ? (pantones || null) : ((tec[i] as any)?.pantones || pantones?.porTecido?.[i] || null);
  // Mesmo critério do FichaModal: bloco extra = só título livre, imagem e texto.
  const isArteExtra = (a: any) => !!a?.extra || (String(a?.id || "").startsWith("x") && !a?.imagem && !a?.largura);
  const tecnicas = estamparia?.tecnicas || [];
  const sims = estamparia?.simulacoes || {};

  const _ps = (row.status || "").toUpperCase();
  // O estágio escolhido na ficha manda. Vazio = deduz do status do SKU, como
  // sempre foi — as fichas antigas não mudam de aparência sozinhas.
  const _est = String(estagio || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const fichaType =
    _est === 'PRODUCAO' ? 'producao' :
    _est === 'MOSTRUARIO' ? 'mostruario' :
    _est === 'DESENVOLVIMENTO' ? 'desenvolvimento' :
    _ps.includes('CANCELADO') ? 'cancelado' :
    (_ps.includes('PRODUÇÃO') || _ps.includes('PRODUCAO') || _ps.includes('REPILOTANDO')) ? 'producao' :
    (_ps.includes('MOSTRUÁRIO') || _ps.includes('MOSTRUARIO')) ? 'mostruario' :
    'desenvolvimento';
  // Cores de estágio (identidade AUSTRAL PLM, tons A+B). Só a faixa do topo de
  // cada página é preenchida; as faixas de seção viram texto + fio na cor.
  const headerBg = fichaType === 'cancelado' ? '#D3342E' : fichaType === 'producao' ? '#138350' : fichaType === 'mostruario' ? '#F0BC1F' : '#3655EA';
  // Texto sobre a faixa: amarelo pede texto escuro para ter leitura.
  const headerFg = fichaType === 'mostruario' ? '#16171D' : white;
  // Tom escuro da cor do estágio para texto sobre fundo branco (seções).
  const headerTx = fichaType === 'cancelado' ? '#A8221D' : fichaType === 'producao' ? '#0E6A40' : fichaType === 'mostruario' ? '#6E5200' : '#2B44BB';
  const secao = (extra: React.CSSProperties = {}): React.CSSProperties => ({ background: "transparent", color: headerTx, boxShadow: `inset 0 -1.5px 0 ${headerBg}`, border: `0.75px solid ${headerBg}55`, ...extra });
  const headerLabel = tr(fichaType === 'cancelado' ? 'CANCELADO' : fichaType === 'producao' ? 'PRODUÇÃO' : fichaType === 'mostruario' ? 'MOSTRUÁRIO' : 'DESENVOLVIMENTO');
  const modelagemColor = statusLib === 'REPROVADO' ? '#D3342E' : (statusLib === 'APROVADO' || statusLib === 'APROVADO COM RESTRIÇÃO') ? '#138350' : '#3655EA';
  // Tipo da seção: estamparia, bordado ou aplique (escolhido na ficha).
  const tipoEst = String(estamparia?.tipo || "ESTAMPARIA").trim().toUpperCase() || "ESTAMPARIA";
  const tipoEstTitulo = tituloFichaEstamparia(tr, tipoEst);
  const lavanderia = tipoEst === "LAVANDERIA";
  // Colunas de variante das páginas da ficha (cores, pantone, aviamentos):
  // mínimo de 4, como sempre foi — reduzir aqui esconderia dado preenchido.
  const numVars = Math.max(4, Math.min(6, estamparia?.numVariantes || tec[0]?.cores?.filter(Boolean).length || 4));

  // A ficha desenha no mínimo 4 colunas de variante, tenha a peça 4 ou não. A
  // cor do aviamento só vale para a variante que existe de verdade — ou seja, a
  // que tem cor escolhida no tecido. Sem isso, um aviamento com var03/var04
  // gravados de uma versão anterior imprimia cor sob variante inexistente.
  const varAtiva = (i: number) => !!tec[0]?.cores?.[i];
  // Já nas técnicas e nas simulações só entram as variantes que existem de
  // verdade: as que têm cor, mais qualquer uma com técnica ou simulação
  // preenchida (pra não esconder nada informado). Antes o mínimo era 4 e saíam
  // páginas de simulação vazias.
  const VARS = ["var01", "var02", "var03", "var04", "var05", "var06"] as const;
  const varsComCor = (tec[0]?.cores || []).filter(Boolean).length;
  const ultimaVarEst = VARS.reduce((acc: number, k, i) => {
    const naTecnica = tecnicas.some((t: any) => String(t[k] ?? "").trim());
    const s = sims[k] || {};
    const naSim = [s.nome, s.imgSim, s.imgFoto, s.status].some((v: any) => String(v ?? "").trim());
    return naTecnica || naSim ? i + 1 : acc;
  }, 0);
  const numVarsEst = Math.min(6, Math.max(1, varsComCor, ultimaVarEst));

  // Com 3+ tecidos a tabela fica enxuta (padding e letra menores) para o
  // desenho técnico da página 1 não perder altura.
  const compacto = tec.length > 2;
  const tdT: React.CSSProperties = compacto ? { ...td, padding: "2px 6px", fontSize: "8px", lineHeight: 1.25 } : td;
  const thT: React.CSSProperties = compacto ? { ...th, padding: "3px 6px", fontSize: "6.5px" } : th;
  const chip = compacto ? { padding: "1px 4px", fontSize: "6.5px" } : { padding: "2px 5px", fontSize: "7.5px" };

  let pageNum = 0;
  const pb = (): React.CSSProperties => { pageNum++; return pageNum > 1 ? { pageBreakBefore: "always" } : {}; };

  const PageHead = ({ title, sub, bg: bgOverride }: { title: string; sub?: string; bg?: string }) => (
    <div style={{ background: bgOverride || headerBg, color: (bgOverride || headerBg) === "#F0BC1F" ? "#16171D" : white, borderRadius: "4px", padding: "8px 14px", marginBottom: "14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div>
        <div style={{ fontSize: "6.5px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.12em", opacity: 0.6, marginBottom: "1px" }}>Austral®</div>
        <div style={{ fontSize: "16px", fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.1 }}>{title}</div>
        {sub && <div style={{ fontSize: "7.5px", opacity: 0.7, marginTop: "2px" }}>{sub}</div>}
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontSize: "8px", opacity: 0.7, lineHeight: 1.6 }}>{tr("Temporada")} <strong style={{ opacity: 1 }}>{temporadaVista}</strong></div>
        <div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "-0.01em" }}>{row.ref}</div>
        <div style={{ fontSize: "7px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", marginTop: "3px", background: "rgba(255,255,255,0.18)", padding: "2px 8px", borderRadius: "3px", display: "inline-block" }}>{headerLabel}</div>
      </div>
    </div>
  );

  const Field = ({ label, value, mono }: { label: string; value: string; mono?: boolean }) => (
    <div style={{ padding: "6px 0", borderBottom: `0.5px solid ${line}` }}>
      <div style={{ fontSize: "6.5px", fontWeight: 600, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "1px" }}>{label}</div>
      <div style={{ fontSize: "9.5px", fontWeight: 600, color: navy, ...(mono ? { fontFamily: "monospace", letterSpacing: "0.02em" } : {}) }}>{value || "—"}</div>
    </div>
  );

  const Badge = ({ text, color }: { text: string; color: string }) => (
    <span style={{ display: "inline-block", fontSize: "7px", fontWeight: 700, color: white, background: color, padding: "2px 8px", borderRadius: "3px", letterSpacing: "0.04em", textTransform: "uppercase" }}>{text}</span>
  );

  // Fecha a seção de aviamentos: o valor total em destaque, o aviso de que o
  // preço é referência, e as observações.
  const ResumoAviObs = () => (
    <div style={{ display: "flex", gap: "8px", marginTop: "12px", pageBreakInside: "avoid" }}>
      <div style={{ width: "130px", background: "transparent", border: `1.5px solid ${headerBg}`, borderRadius: "6px", padding: "8px 12px", color: headerTx }}>
        <div style={{ fontSize: "6.5px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em", opacity: 0.7, marginBottom: "3px" }}>{tr("Total Aviamentos")}</div>
        <div style={{ fontSize: "14px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>R$ {avT.toFixed(2)}</div>
      </div>

      {/* Colado no total de propósito: o número ao lado é base de cálculo, não
          preço fechado, e quem lê a ficha impressa precisa ver as duas coisas
          juntas. Âmbar em vez de vermelho — vermelho na ficha lê como erro. */}
      <div style={{ width: "205px", background: "#FDF3C9", border: `1px solid ${warn}`, borderRadius: "6px", padding: "7px 9px", display: "flex", gap: "5px", alignItems: "flex-start" }}>
        <span style={{ fontSize: "10px", lineHeight: 1.1 }}>⚠️</span>
        <div>
          <div style={{ fontSize: "6.5px", fontWeight: 800, color: warnDark, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "2px" }}>{tr("Atenção")}</div>
          {/* O *...* marca o trecho enfatizado e atravessa a tradução: o texto
              em inglês carrega os mesmos asteriscos, na posição da frase dele. */}
          <div style={{ fontSize: "6.5px", fontWeight: 700, color: warnDark, lineHeight: 1.3, textTransform: "uppercase" }}>
            {tr("Preço dos aviamentos como base — pode ter atualizações. *Sempre* confirmar com o fornecedor de cada aviamento.")
              .split("*")
              .map((parte, i) => i % 2 ? <u key={i}>{parte}</u> : <span key={i}>{parte}</span>)}
          </div>
        </div>
      </div>
      <div style={{ flex: 1, background: bg, borderRadius: "6px", padding: "8px 12px", border: `1px solid ${line}` }}>
        <div style={{ fontSize: "6.5px", fontWeight: 600, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "2px" }}>{tr("Observações")}</div>
        <div style={{ fontSize: "8px", color: obs ? navy : light, whiteSpace: "pre-wrap", lineHeight: 1.4 }}>{obs || tr("Nenhuma observação.")}</div>
      </div>
    </div>
  );

  return (
    <div className="print-ficha" style={{ fontFamily: "'Inter', -apple-system, 'Helvetica Neue', Arial, sans-serif", fontSize: "9px", color: navy, lineHeight: 1.5 }}>

      {/* ══════════ FICHA TÉCNICA ══════════ */}
      {sec.ficha && (<>
        {/* Página 1 — layout idêntico à modal. Altura fixa (pagina-ficha): o
            desenho fica com o que sobrar, para a tabela de tecidos inteira
            caber na folha 1 por maior que fique (até 5 tecidos, localização
            em duas linhas, pantone de cada um). */}
        <div className="print-page pagina-ficha" style={pb()}>

          {/* Cabeçalho colorido — igual à modal */}
          <div style={{ background: headerBg, color: headerFg, borderRadius: "5px", padding: "5px 12px", marginBottom: "5px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "10px", fontWeight: 800, letterSpacing: "0.04em" }}>{tr("FICHA TÉCNICA")}</span>
            <span style={{ fontSize: "7.5px", fontWeight: 700, background: "rgba(255,255,255,0.18)", padding: "2px 9px", borderRadius: "20px" }}>{headerLabel}</span>
            <span style={{ fontSize: "7.5px", opacity: 0.8 }}>{tr("Temporada")} <strong style={{ opacity: 1 }}>{temporadaVista}</strong></span>
          </div>

          {/* Campos — grid 2 colunas com borda, igual à modal */}
          <div style={{ border: `1px solid ${line}`, borderRadius: "5px", overflow: "hidden", marginBottom: "5px" }}>
            {/* Referência + Descrição em destaque */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderBottom: `1px solid ${line}` }}>
              <div style={{ padding: "4px 10px", borderRight: `0.5px solid ${line}`, background: "transparent" }}>
                <div style={{ fontSize: "5.5px", fontWeight: 700, color: navy, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "1px", opacity: 0.65 }}>{tr("Referência")}</div>
                <div style={{ fontSize: "13px", fontWeight: 800, color: navy, fontFamily: "monospace", letterSpacing: "0.02em" }}>{row.ref || "—"}</div>
              </div>
              <div style={{ padding: "4px 10px", background: "transparent" }}>
                <div style={{ fontSize: "5.5px", fontWeight: 700, color: navy, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "1px", opacity: 0.65 }}>{tr("Descrição")}</div>
                <div style={{ fontSize: "9.5px", fontWeight: 600, color: navy }}>{row.desc || "—"}</div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
              {([["Tecido", row.tecido, false], ["Forn. Tecido", row.forn_tecido, false], ["Composição", row.composicao || compOf(row.tecido), false], ["Operação", row.operacao, false], ...(semForn ? [] : [["Fornecedor", row.fornecedor, false]]), ["Estilista", row.estilista, false], ["Tabela de Medidas", row.tab_medidas, false], ["NCM", ncm || "", true], ["Peso Estimado", peso?.pesoG != null ? `${peso.pesoG.toLocaleString("pt-BR")} g` : "", false]] as [string, string, boolean][]).map(([lPt, v, mono], i) => { const l = tr(lPt); return (
                <div key={l} style={{ padding: "2px 10px", borderBottom: `0.5px solid ${line}`, borderRight: i % 2 === 0 ? `0.5px solid ${line}` : "none" }}>
                  <div style={{ fontSize: "5.5px", fontWeight: 700, color: muted, textTransform: "uppercase", letterSpacing: "0.1em" }}>{l}</div>
                  <div style={{ fontSize: "8px", fontWeight: 700, color: navy, ...(mono ? { fontFamily: "monospace" } : {}) }}>{v || "—"}</div>
                </div>
              ); })}
            </div>
            <div style={{ padding: "3px 10px", display: "flex", gap: "4px", flexWrap: "wrap", background: bg, borderTop: `0.5px solid ${line}` }}>
              {([["Drop", row.drop], ["Grade", row.grade], ["Tipo", row.tipo], ["Linha", row.linha], ["Grupo", row.grupo], ["Subgrupo", row.subgrupo], ["Categoria", row.categoria], ["Subcategoria", row.subcategoria]] as [string, string][]).map(([lPt, v]) => { const l = tr(lPt); return v ? (
                <span key={l} style={{ fontSize: "7px", fontWeight: 700, background: white, border: `0.5px solid ${lineDark}`, borderRadius: "3px", padding: "1px 6px", color: navy }}>
                  <span style={{ color: muted, fontWeight: 600, marginRight: "2px" }}>{l}</span>{v}
                </span>
              ) : null; })}
            </div>
          </div>

          {/* Desenho — grande, na página 1 */}
          {img && (
            <div style={{ border: `1px solid ${line}`, borderRadius: "6px", overflow: "hidden", marginBottom: "7px", background: white, textAlign: "center", flex: 1, minHeight: "120px", display: "flex", flexDirection: "column" }}>
              <div style={secao({ padding: "4px 10px", fontSize: "6.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", textAlign: "left" })}>{tr("Desenho Técnico")}</div>
              <div style={{ padding: "6px 10px", flex: 1, minHeight: 0 }}>
                <img src={img} alt="Desenho técnico" style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
              </div>
              {fotosTec.length > 0 && (
                /* Fileira única, mesmo com 5 tecidos: quebrando em duas, a faixa
                   tirava altura do desenho. Com 3+ tecidos as fotos encolhem. */
                <div style={{ display: "flex", gap: "8px", flexWrap: "nowrap", padding: "3px 10px", borderTop: `0.5px solid ${line}`, background: bg, flexShrink: 0 }}>
                  {fotosTec.map(f => (
                    <div key={f.i} style={{ display: "flex", alignItems: "center", gap: "4px", flex: fotosTec.length > 2 ? "1 1 0" : "0 0 auto", minWidth: 0 }}>
                      <img src={f.url} alt={`Tecido ${f.nome}`} style={{ width: fotosTec.length > 2 ? "34px" : "56px", height: fotosTec.length > 2 ? "34px" : "56px", objectFit: "cover", borderRadius: "3px", border: `0.5px solid ${lineDark}`, flexShrink: 0 }} />
                      <div style={{ textAlign: "left", minWidth: 0, lineHeight: 1.2 }}>
                        <div style={{ fontSize: "5.5px", fontWeight: 700, color: muted, textTransform: "uppercase", letterSpacing: "0.08em" }}>Tec.{String(f.i + 1).padStart(2, "0")}</div>
                        <div style={{ fontSize: fotosTec.length > 2 ? "6px" : "7px", fontWeight: 700, color: navy }}>{f.nome}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Observação da ficha, em destaque ──
               Fica logo abaixo do desenho, na página 1, porque é aviso que
               precisa ser lido antes de qualquer tabela — costuma dizer o que
               foge do padrão ("mesmo modelo feito na coleção I27").
               Só aparece quando há texto: sem isso, sobraria uma tarja amarela
               vazia em toda ficha. */}
          {/* ── Piloto / mostruário, em destaque ──
               Sempre leva a referência anterior (repeat, piloto ou mostruário direto); sem ela
               preenchida, fica a linha em branco para escrever na folha. */}
          {row.piloto_most && (
            /* Mesmo destaque das Observações (amarelo + vermelho). Duas colunas
               iguais — rótulo pequeno em cima, valor grande embaixo — para o
               valor da referência anterior ficar alinhado ao "REPEAT...". */
            <div style={{ background: "#FDF3C9", border: `1.5px solid ${warn}`, borderRadius: "5px", padding: "7px 10px", marginBottom: "7px", pageBreakInside: "avoid", display: "flex", alignItems: "stretch", gap: "12px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "6px", fontWeight: 800, color: warnDark, textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "3px" }}>{tr("Piloto / mostruário")}</div>
                <div style={{ fontSize: "12px", fontWeight: 800, color: danger, lineHeight: 1.2 }}>{row.piloto_most}</div>
              </div>
              <div style={{ width: "1px", background: warn, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "6px", fontWeight: 800, color: warnDark, textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "3px" }}>{tr("Referência anterior")}</div>
                <div style={{ fontSize: "12px", fontWeight: 800, color: danger, lineHeight: 1.2, minHeight: "15px", borderBottom: estamparia?.refAnterior ? "none" : `1px solid ${danger}`, letterSpacing: "0.04em" }}>{estamparia?.refAnterior || ""}</div>
              </div>
            </div>
          )}

          {/* ── Mostruário: pedir x usar antigo ──
               Total da referência e, em destaque, o que fazer:
                 pedir   → "FAZER MOSTRUÁRIO DA(S) VARIANTE(S)" + todas as cores
                 parcial → "FAZER APENAS MOSTRUÁRIO DA(S) VARIANTE(S)" + só as cores de pedir
                 usar antigo     → "USAREMOS O MOSTRUÁRIO JÁ EXISTENTE", sem cor
               Com alguma cor sem marcar, sai cor a cor com caixinha para marcar à mão. */}
          {mostruario && (() => {
            const tom = mostruario.resumo.tipo ? MOST_TOM[mostruario.resumo.tipo] : null;
            const cor = tom?.bg || navy;
            return (
              <div style={{ border: `1.5px solid ${cor}`, borderRadius: "5px", padding: "6px 10px", marginBottom: "7px", pageBreakInside: "avoid", display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                <div style={{ flexShrink: 0 }}>
                  <div style={{ fontSize: "6px", fontWeight: 800, color: cor, textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "2px" }}>{tr("Mostruário")}</div>
                  <div style={{ fontSize: "12px", fontWeight: 800, color: cor, lineHeight: 1.2, minWidth: "120px", minHeight: "15px", borderBottom: tom ? "none" : `1px solid ${navy}` }}>{mostruario.resumo.texto ? tr(mostruario.resumo.texto) : ""}</div>
                </div>
                <div style={{ width: "1px", alignSelf: "stretch", background: cor, flexShrink: 0 }} />
                {tom && !mostruario.resumo.sem ? (() => {
                  const pedir = Object.entries(mostruario.porCor).filter(([, ac]) => ac === "PEDIR").map(([c]) => c);
                  const antigo = Object.entries(mostruario.porCor).filter(([, ac]) => ac === "ANTIGO").map(([c]) => c);
                  const bandeira = Object.entries(mostruario.porCor).filter(([, ac]) => ac === "BANDEIRA").map(([c]) => c);
                  const tipo = mostruario.resumo.tipo;
                  const texto = tipo === "ANTIGO"
                    ? tr("USAREMOS O MOSTRUÁRIO JÁ EXISTENTE")
                    : tipo === "BANDEIRA"
                    ? tr("USAREMOS BANDEIRA DE COR")
                    : tipo === "MISTO"
                    ? `${tr("NÃO FAZER MOSTRUÁRIO — USAR O JÁ EXISTENTE")}: ${antigo.join(", ")} · ${tr("NÃO FAZER MOSTRUÁRIO — USAR BANDEIRA DE COR")}: ${bandeira.join(", ")}`
                    : `${tr(`FAZER ${tipo === "PARCIAL" ? "APENAS " : ""}MOSTRUÁRIO ${pedir.length > 1 ? "DAS VARIANTES" : "DA VARIANTE"}`)} ${pedir.join(", ")}`;
                  return <div style={{ flex: 1, minWidth: 0, fontSize: "11px", fontWeight: 800, color: cor, background: tom.claro, borderRadius: "3px", padding: "4px 8px", lineHeight: 1.3 }}>{texto}</div>;
                })() : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", flex: 1, minWidth: 0 }}>
                  {Object.entries(mostruario.porCor).map(([c, ac]) => (
                    <div key={c} style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "7.5px", color: navy }}>
                      <span style={{ fontWeight: 800 }}>{c}</span>
                      {MOST_ACOES.map(o => (
                        <span key={o} style={{ display: "inline-flex", alignItems: "center", gap: "2px", fontWeight: ac === o ? 800 : 500, color: ac === o ? MOST_TOM[o].bg : muted }}>
                          <span style={{ fontSize: "9px", lineHeight: 1 }}>{ac === o ? "☑" : "☐"}</span>{tr(MOST_CURTO[o])}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                )}
              </div>
            );
          })()}

          {obs && obs.trim() && (
            <div style={{ background: "#FDF3C9", border: `1.5px solid ${warn}`, borderRadius: "5px", padding: "7px 10px", marginBottom: "7px", pageBreakInside: "avoid" }}>
              <div style={{ fontSize: "6px", fontWeight: 800, color: warnDark, textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "3px" }}>{tr("Observações")}</div>
              <div style={{ fontSize: "9px", fontWeight: 800, color: danger, lineHeight: 1.35, whiteSpace: "pre-wrap" }}>{obs}</div>
            </div>
          )}

          {/* Tecidos & Variantes */}
          {tec.length > 0 && (
            <div style={{ marginBottom: "7px" }}>
              <div style={secao({ padding: "4px 10px", borderRadius: "4px 4px 0 0", fontSize: "6.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em" })}>{tr("Tecidos & Variantes")}</div>
              <table style={{ ...tbl }}>
                <thead><tr style={{ ...headRow, background: bg }}>
                  <th style={thT}>{tr("Artigo")}</th><th style={{ ...thT, width: "55px" }}>{tr("Forn.")}</th><th style={{ ...thT, width: "75px" }}>{tr("Composição")}</th><th style={{ ...thT, textAlign: "right", width: "38px" }}>{tr("Preço")}</th>
                  {Array.from({length: numVars}, (_, i) => { const cor = tec[0]?.cores?.[i]; const pal = cor ? COR_PALETTE[cor] : null; return (<th key={i} style={{ ...thT, textAlign: "center", width: "55px" }}><div>Var {String(i + 1).padStart(2, "0")}</div>{cor && <div style={{ marginTop: compacto ? "1px" : "3px", display: "inline-block", padding: "1px 5px", borderRadius: "3px", fontSize: compacto ? "6.5px" : "7px", fontWeight: 700, background: pal?.bg || "#eee", color: pal?.text || "#333" }}>{cor}</div>}{cor && mostruario?.porCor[cor] && <div style={{ marginTop: "3px", fontSize: "6.5px", fontWeight: 900, letterSpacing: "0.03em", color: "#FFFFFF", background: MOST_TOM[mostruario.porCor[cor]!].bg, borderRadius: "3px", padding: "1.5px 5px", display: "inline-block", whiteSpace: "nowrap" }}>{tr(MOST_ETIQUETA_COR[mostruario.porCor[cor]!])}</div>}</th>); })}
                </tr></thead>
                <tbody>{tec.map((t, i) => { const cs = t.cores || []; const pt = pantoneDoTecido(i); return (<Fragment key={i}>
                  <tr style={i % 2 ? { background: bg } : {}}>
                    <td style={{ ...tdT, fontWeight: 700 }}>{t.artigo}{t.local && <div style={{ marginTop: compacto ? 0 : "1px", fontSize: compacto ? "6px" : "6.5px", fontWeight: 800, color: accent, textTransform: "uppercase", letterSpacing: "0.06em" }}>{tr("Localização")}: {t.local}</div>}</td>
                    <td style={{ ...tdT, color: muted }}>{t.forn}</td>
                    <td style={{ ...tdT, fontSize: compacto ? "7px" : "7.5px", color: muted }}>{(i === 0 ? (row.composicao || compOf(t.artigo)) : compOf(t.artigo)) || "—"}</td>
                    <td style={{ ...tdT, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{t.preco > 0 ? `R$ ${t.preco.toFixed(2)}` : "—"}</td>
                    {Array.from({length: numVars}, (_, j) => { const cor = cs[j]; const pal = cor ? COR_PALETTE[cor] : null; return (<td key={j} style={{ ...tdT, textAlign: "center", padding: compacto ? "2px 3px" : "3px 4px" }}>{cor ? <span style={{ display: "inline-block", padding: chip.padding, borderRadius: "3px", fontSize: chip.fontSize, fontWeight: 700, background: pal?.bg || "#eee", color: pal?.text || "#333", whiteSpace: "nowrap" }}>{cor}</span> : <span style={{ color: lineDark }}>—</span>}</td>); })}
                  </tr>
                  {/* Pantone de cada tecido, logo abaixo dele: tecidos diferentes
                      podem ter pantones diferentes para a mesma variante. */}
                  {pt && VARS.slice(0, numVars).some(k => pt[k]) && (
                    <tr style={{ background: bg }}>
                      <td colSpan={4} style={{ ...tdT, fontSize: compacto ? "6px" : "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.08em" }}>{tr("Pantone")}{tec.length > 1 ? ` · Tec.${String(i + 1).padStart(2, "0")}` : ""}</td>
                      {VARS.slice(0, numVars).map(k => (
                        <td key={k} style={{ ...tdT, textAlign: "center", fontFamily: "monospace", fontSize: compacto ? "6.5px" : "7px", fontWeight: 700, color: navy, padding: compacto ? "1px 2px" : "3px 2px" }}>{pt[k] || "—"}</td>
                      ))}
                    </tr>
                  )}
                </Fragment>); })}

                {/* Pantone / Compra / Pedido — linhas DESTA tabela. Antes eram
                    divs de flex logo abaixo dela, presumindo 55px por variante;
                    como a tabela dimensiona as colunas por conta própria, os
                    valores não caíam sob a cor correspondente. */}
                {tingimento && (["var01", "var02", "var03", "var04", "var05", "var06"] as const).slice(0, numVars).some(k => tingimento[k]) && (
                  <tr style={{ background: bg }}>
                    <td colSpan={4} style={{ ...tdT, fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.08em" }}>{tr("Tipo de Tingimento")}</td>
                    {(["var01", "var02", "var03", "var04", "var05", "var06"] as const).slice(0, numVars).map(k => (
                      <td key={k} style={{ ...tdT, textAlign: "center", fontSize: "7px", fontWeight: 700, color: navy, padding: "3px 2px" }}>{tingimento[k] || "—"}</td>
                    ))}
                  </tr>
                )}
                {fichaType === 'producao' && (["qtd", "pedido"] as const).map(campo => (
                  <tr key={campo} style={{ background: "transparent" }}>
                    <td colSpan={4} style={{ ...td, fontSize: "6.5px", fontWeight: 700, color: accent, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                      {campo === "qtd" ? tr("Qtd. Compra 1") : tr("Nº Pedido 1")}
                    </td>
                    {Array.from({ length: numVars }, (_, i) => {
                      const cor = tec[0]?.cores?.[i];
                      const vc = cor && vcCompras ? vcCompras[`${row.id}:${cor}`] : null;
                      const v = campo === "qtd"
                        ? (vc?.qtd_compra1 != null && vc?.qtd_compra1 !== "" ? String(Math.round(Number(vc.qtd_compra1))) : "—")
                        : (vc?.pedido1 || "—");
                      return <td key={i} style={{ ...td, textAlign: "center", fontSize: campo === "qtd" ? "8px" : "7px", fontWeight: campo === "qtd" ? 800 : 700, color: navy, fontVariantNumeric: "tabular-nums", padding: "3px 2px" }}>{v}</td>;
                    })}
                  </tr>
                ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Total de aviamentos + Observações: vão na página da Aviamentação,
              junto do que resumem. Ficavam aqui no pé da ficha e transbordavam
              para uma página só deles. Sem aviamentos não há aquela página,
              então o bloco fica aqui mesmo. */}
          {avi.length === 0 && <ResumoAviObs />}
        </div>

        {/* ── Aviamentação ──
             Tudo de aviamento (tabela + Total + galeria) tem de caber numa
             folha só. O gargalo é a largura: com muitas colunas, o padding
             padrao de 8px de cada lado consome ~190px dos 714 uteis e espreme
             "Materia prima"/"Localizacao", que quebram em 3-4 linhas e esticam
             a tabela. Por isso esta tabela usa padding e colunas enxutos, e a
             galeria abaixo dimensiona as fotos conforme a sobra da folha. */}
        {avi.length > 0 && (() => {
          // Densidade conforme a quantidade de itens: fichas grandes apertam as
          // linhas para a tabela inteira (com o Total) continuar numa folha só.
          const denso = avi.length > 26 ? 2 : avi.length > 16 ? 1 : 0;
          const padY = denso === 2 ? "1px" : denso === 1 ? "2px" : "3px";
          const fItem = denso === 2 ? "6.5px" : denso === 1 ? "7.5px" : "8px";
          const fSec = denso === 2 ? "6px" : denso === 1 ? "6.5px" : "7px";
          // A entrelinha herdada (1.5) é o que mais pesa quando um texto quebra
          // em duas linhas — apertá-la rende mais que reduzir o padding.
          const tdAvi: React.CSSProperties = { ...td, padding: `${padY} 4px`, fontSize: denso ? "8px" : "9px", lineHeight: denso ? 1.15 : 1.35 };
          const thAvi: React.CSSProperties = { ...th, padding: `${padY} 4px` };
          const wVar = numVars >= 6 ? 38 : 44;
          const alturaLinha = denso === 2 ? 18 : denso === 1 ? 23 : 31;
          return (
          <div className="print-page" style={pb()}>
            <PageHead title={tr("Aviamentação")} />
            <table style={{ ...tbl, tableLayout: "fixed", pageBreakInside: "avoid" }}>
              <thead><tr style={headRow}>
                <th style={{ ...thAvi, textAlign: "center", width: "18px" }}>#</th>
                <th style={{ ...thAvi, width: "58px" }}>{tr("Código")}</th><th style={thAvi}>{tr("Matéria prima")}</th><th style={{ ...thAvi, width: "62px" }}>{tr("Fornecedor")}</th><th style={{ ...thAvi, width: "52px" }}>{tr("Cód. forn.")}</th><th style={{ ...thAvi, textAlign: "center", width: "22px" }}>{tr("Qtd")}</th>
                <th style={{ ...thAvi, textAlign: "right", width: "38px" }}>{tr("Valor")}</th><th style={{ ...thAvi, width: "120px" }}>{tr("Localização")}</th>
                {/* Mesmo cabeçalho de "Tecidos & Variantes": o nº da variante
                    com o chip da cor correspondente logo abaixo. */}
                {Array.from({length: numVars}, (_, i) => {
                  const cor = tec[0]?.cores?.[i];
                  const pal = cor ? COR_PALETTE[cor] : null;
                  return (
                    <th key={i} style={{ ...thAvi, textAlign: "center", width: `${wVar}px` }}>
                      <div>Var {String(i + 1).padStart(2, "0")}</div>
                      {cor && <div style={{ marginTop: "2px", display: "inline-block", padding: "1px 3px", borderRadius: "3px", fontSize: "6px", fontWeight: 700, lineHeight: 1.2, background: pal?.bg || "#eee", color: pal?.text || "#333" }}>{cor}</div>}
                    </th>
                  );
                })}
              </tr></thead>
              <tbody>
                {avi.map((a, i) => (
                  <tr key={i} style={i % 2 ? { background: bg } : {}}>
                    <td style={{ ...tdAvi, textAlign: "center", fontWeight: 700, color: muted }}>{String(i+1).padStart(2,"0")}</td>
                    <td style={{ ...tdAvi, fontFamily: "monospace", fontSize: "8.5px", fontWeight: 800, color: navy }}>{a.cod}</td>
                    <td style={{ ...tdAvi, fontWeight: 700, fontSize: fItem }}>{a.item}</td>
                    <td style={{ ...tdAvi, fontSize: fSec, color: muted }}>{a.fornecedor || "—"}</td>
                    <td style={{ ...tdAvi, fontFamily: "monospace", fontSize: fSec, color: muted }}>{a.codigo_fornecedor || "—"}</td>
                    <td style={{ ...tdAvi, textAlign: "center" }}>{a.qtd}</td>
                    <td style={{ ...tdAvi, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{a.valor > 0 ? a.valor.toFixed(2) : "—"}</td>
                    <td style={{ ...tdAvi, fontSize: fSec, color: muted }}>{a.local || "—"}</td>
                    {/* Variante sem cor escolhida fica em branco, não com "—":
                        o traço diz "esta variante não usa este aviamento", e
                        aqui a variante é que não existe. */}
                    {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVars).map((k, i) => <td key={k} style={{ ...tdAvi, textAlign: "center", fontSize: fSec }}>{varAtiva(i) ? (a[k] || "—") : ""}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>
                <td colSpan={5} style={{ ...tdAvi, fontWeight: 800, borderTop: `2px solid ${headerBg}`, fontSize: "9px", paddingTop: "5px" }}>{tr("Total")}</td>
                <td style={{ ...tdAvi, textAlign: "right", fontWeight: 800, borderTop: `2px solid ${headerBg}`, fontSize: "9px", fontVariantNumeric: "tabular-nums", paddingTop: "5px" }}>R$ {avT.toFixed(2)}</td>
                <td colSpan={numVars + 1} style={{ ...tdAvi, borderTop: `2px solid ${headerBg}` }} />
              </tr></tfoot>
            </table>

            {/* ── Galeria de imagens dos aviamentos ──
                 A foto encolhe conforme a folha vai enchendo: cada linha da
                 tabela ocupa espaço, então o tamanho sai do que sobra. Assim a
                 galeria nunca empurra a si mesma (nem o Total) para a página
                 seguinte, por mais aviamentos que a ficha tenha. */}
            {(() => {
              // Itens com foto por cor (cores_disponiveis > 1) entram uma vez
              // por cor realmente escolhida nas variantes — não uma vez por
              // item — para não exibir cores do cadastro que a peça não usa.
              const fotos = avi.flatMap((a, i) => fotosParaExibir(a, numVars, varAtiva).map(f => ({ ...f, i, item: a.item, cod: a.cod })));
              if (!fotos.length) return null;
              // Sobra da folha (≈1030px úteis) depois do cabeçalho, da tabela
              // (~31px por linha, medido) e do título da galeria.
              // 20% de folga sobre a altura estimada da tabela: textos longos
              // quebram em duas linhas e a estimativa por si só ficaria curta —
              // é preferível a foto sair menor do que a folha estourar.
              // Folha útil: 273mm (A4 menos @page) ≈ 1032px, menos os 24px de
              // padding-bottom da marca d'água. Descontos: cabeçalho (63),
              // tabela, margem da galeria (12), faixa "Referência Visual" (26)
              // e o bloco Total + Atenção + Observações com a margem (84) — com
              // 62 ele ficava de fora e caía sozinho na folha seguinte.
              const sobra = 1008 - 63 - (30 + avi.length * alturaLinha * 1.2) - 12 - 26 - 84;
              // Código + nome sob cada foto: o nome longo quebra em até 3 linhas.
              const LEGENDA = 36;
              const GAP = 8; // espaço entre as linhas de fotos
              // Escolhe o arranjo (quantas por linha) que permite a maior foto
              // cabendo na sobra: com pouco espaço, espalha mais por linha.
              let lado = 0, porLinha = fotos.length;
              for (let pl = 1; pl <= fotos.length; pl++) {
                const linhas = Math.ceil(fotos.length / pl);
                const cand = Math.min(150, Math.floor(700 / pl) - 8, Math.floor((sobra + GAP) / linhas) - GAP - LEGENDA);
                if (cand > lado) { lado = cand; porLinha = pl; }
              }
              if (lado < 40) return null; // sem espaço util: omite a galeria em vez de estourar a folha
              return (
              <div style={{ marginTop: "12px", pageBreakInside: "avoid" }}>
                <div style={secao({ fontSize: "8px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "4px 8px", borderRadius: "4px", marginBottom: "8px" })}>{tr("Referência Visual")}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {fotos.map(f => (
                    <div key={`${f.i}-${f.key}`} style={{ width: `${lado}px`, textAlign: "center", position: "relative" }}>
                      <div style={{ position: "relative" }}>
                        {/* Dentro do card, não pendurado pra fora: a página é
                            .fit-page (overflow hidden), então o que passava da
                            borda esquerda era cortado — o número da primeira
                            foto de cada linha aparecia pela metade. Cabe no
                            padding de 10px da imagem, sem cobrir a foto. */}
                        <span style={{ position: "absolute", top: "1px", left: "1px", width: "16px", height: "16px", borderRadius: "50%", background: headerBg, color: "white", fontSize: "7px", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", zIndex: 1 }}>{String(f.i+1).padStart(2,"0")}</span>
                        <img src={f.url} alt={f.item} style={{ width: `${lado}px`, height: `${lado}px`, objectFit: "contain", borderRadius: "6px", border: `1px solid ${headerBg}44`, background: "white", display: "block", padding: "10px", boxSizing: "border-box" }}/>
                      </div>
                      <p style={{ fontSize: "8px", fontFamily: "monospace", fontWeight: 800, color: navy, marginTop: "2px", lineHeight: "1.25" }}>{f.cod}</p>
                      <p style={{ fontSize: "6px", color: muted, marginTop: "1px", lineHeight: "1.25", wordBreak: "break-word" }}>{f.item}{f.cor ? ` — ${f.cor}` : ""}</p>
                    </div>
                  ))}
                </div>
              </div>
              );
            })()}

            <ResumoAviObs />
          </div>
          );
        })()}
      </>)}

      {/* ══════════ ESTAMPARIA ══════════ */}
      {sec.estamparia && hasEstamparia && (<>
        <div className="print-page fit-page" style={pb()}>
          <PageHead title={tipoEstTitulo} sub={[subOpForn, row.estilista].filter(Boolean).join(" · ")} />

          {/* Artes (frente, costas, lateral…) — colunas lado a lado */}
          {/* Até 3 por linha; com blocos extras, quebra em mais linhas */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "6px", flex: 1, minHeight: 0 }}>
            {artes.filter((a: any) => a.posicao !== "TAGLESS" && (!isArteExtra(a) || a.imagemLocal || a.localizacao || a.tituloLocal)).map((arte: any, ai: number) => isArteExtra(arte) ? (
              <div key={`extra-${ai}`} style={{ flex: "1 1 30%", border: `0.5px solid ${line}`, borderRadius: "6px", overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
                {/* Bloco extra: título livre, imagem e texto */}
                <div style={secao({ padding: "4px 8px", fontSize: "7px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", textAlign: "center" })}>{arte.tituloLocal || tr("Extra")}</div>
                {arte.imagemLocal && <div style={{ padding: "4px", background: white, display: "flex", flex: 1.3, minHeight: "70px" }}><div style={{ position: "relative", flex: 1 }}><img src={arte.imagemLocal} alt={arte.tituloLocal || "Extra"} style={IMG_CABE} /></div></div>}
                {arte.localizacao && <div style={{ fontSize: "7.5px", color: muted, lineHeight: 1.4, padding: "5px 8px", background: bg, borderTop: `0.5px solid ${line}` }}>{arte.localizacao}</div>}
              </div>
            ) : (
              <div key={`${arte.posicao}-${ai}`} style={{ flex: "1 1 30%", border: `0.5px solid ${line}`, borderRadius: "6px", overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
                {/* Arte header */}
                <div style={secao({ padding: "4px 8px", fontSize: "7px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", textAlign: "center" })}>{tr(lavanderia ? "Lavagem" : "Arte")} {tr(arte.posicao)}</div>
                {/* Arte image */}
                <div style={{ padding: "4px", textAlign: "center", background: white, display: "flex", alignItems: "center", justifyContent: "center", flex: 1.3, minHeight: "70px" }}>
                  {arte.imagem ? <div style={{ position: "relative", flex: 1, alignSelf: "stretch" }}><img src={arte.imagem} alt={arte.posicao} style={IMG_CABE} /></div> : <span style={{ color: lineDark, fontSize: "8px" }}>{tr("Sem imagem")}</span>}
                </div>
                {/* Largura */}
                {arte.largura && <div style={{ textAlign: "center", fontSize: "8px", fontWeight: 700, color: accent, padding: "3px 0", background: bg, borderTop: `0.5px solid ${line}` }}>{arte.largura}</div>}
                {/* Localização */}
                {(arte.imagemLocal || arte.localizacao) && (
                  <div style={{ background: bg, borderTop: `0.5px solid ${line}`, padding: "3px 6px", display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
                    <div style={{ fontSize: "6px", fontWeight: 700, color: headerTx, background: "transparent", boxShadow: `inset 0 -1px 0 ${headerBg}`, textTransform: "uppercase", letterSpacing: "0.08em", textAlign: "center", borderRadius: "3px", padding: "2px 6px", marginBottom: "3px" }}>{arte.tituloLocal || `${tr(lavanderia ? "Localização Lavagem" : "Localização Arte")} ${tr(arte.posicao)}`}</div>
                    {/* Imagem ocupa o espaço que sobrar e encolhe para caber inteira (antes
                        o maxHeight: 100% não valia aqui e o overflow cortava a imagem). */}
                    {arte.imagemLocal && <div style={{ position: "relative", marginBottom: arte.localizacao ? "3px" : 0, flex: 1, minHeight: "60px", background: white }}><img src={arte.imagemLocal} alt={`Localização ${arte.posicao}`} style={IMG_CABE} /></div>}
                    {arte.localizacao && <div style={{ fontSize: "7.5px", color: muted, lineHeight: 1.3 }}>{arte.localizacao}</div>}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Tagless — layout horizontal compacto */}
          {artes.filter((a: any) => a.posicao === "TAGLESS" && (a.imagem || a.localizacao || a.imagemLocal || a.largura)).map((tg: any, tgi: number) => (
            <div key={`tagless-${tgi}`} style={{ display: "flex", gap: "0", marginBottom: "6px", border: `0.5px solid ${line}`, borderRadius: "6px", overflow: "hidden" }}>
              {/* Arte TAGLESS */}
              <div style={{ flex: "0 0 28%", borderRight: `0.5px solid ${line}` }}>
                <div style={secao({ padding: "4px 8px", fontSize: "7px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", textAlign: "center" })}>{tr("Tagless")}</div>
                <div style={{ padding: "6px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", minHeight: "90px", background: white }}>
                  {tg.imagem ? <img src={tg.imagem} alt="Tagless" style={{ maxHeight: "130px", maxWidth: "100%", objectFit: "contain" }} /> : <span style={{ color: lineDark, fontSize: "8px" }}>{tr("Sem imagem")}</span>}
                </div>
                {tg.largura && <div style={{ textAlign: "center", fontSize: "8px", fontWeight: 700, color: accent, padding: "3px 0", background: bg, borderTop: `0.5px solid ${line}` }}>{tg.largura}</div>}
              </div>
              {/* Localização TAGLESS */}
              <div style={{ flex: 1, padding: "5px 8px", background: bg }}>
                <div style={{ fontSize: "6px", fontWeight: 700, color: headerTx, background: "transparent", boxShadow: `inset 0 -1px 0 ${headerBg}`, textTransform: "uppercase", letterSpacing: "0.08em", textAlign: "center", borderRadius: "3px", padding: "2px 6px", marginBottom: "5px" }}>{tg.tituloLocal || tr("Localização Arte Tagless")}</div>
                {tg.imagemLocal && <div style={{ textAlign: "center", marginBottom: "4px" }}><img src={tg.imagemLocal} alt="Localização TAGLESS" style={{ maxHeight: "130px", maxWidth: "100%", objectFit: "contain" }} /></div>}
                {tg.localizacao && <div style={{ fontSize: "7.5px", color: muted, lineHeight: 1.4 }}>{tg.localizacao}</div>}
              </div>
            </div>
          ))}

          {/* Técnicas */}
          {tecnicas.length > 0 && (
            <div>
              <div style={secTitle}>{tituloTecnicas(tr, tipoEst)}</div>
              <table style={tbl}>
                <thead><tr style={headRow}>
                  <th style={{ ...th, textAlign: "center", width: "26px" }}>#</th>
                  <th style={th}>{tr("Técnica")}</th>
                  {Array.from({length: numVarsEst}, (_, i) => { const cor = tec[0]?.cores?.[i]; const pal = cor ? COR_PALETTE[cor] : null; return (<th key={i} style={{ ...th, textAlign: "center", width: "70px" }}><div>Var {String(i + 1).padStart(2, "0")}</div>{cor && <div style={{ marginTop: "3px", display: "inline-block", padding: "1px 5px", borderRadius: "3px", fontSize: "7px", fontWeight: 700, background: pal?.bg || "#eee", color: pal?.text || "#333" }}>{cor}</div>}</th>); })}
                </tr></thead>
                <tbody>{tecnicas.map((t: any, i: number) => (
                  <tr key={i} style={i % 2 ? { background: bg } : {}}>
                    {/* Linhas compactas: a página de estamparia precisa caber inteira com as artes. */}
                    <td style={{ ...td, padding: "2.5px 6px", textAlign: "center", fontWeight: 800, fontSize: "11px", color: muted }}>{i + 1}</td>
                    <td style={{ ...td, padding: "2.5px 6px", fontWeight: 700 }}>{t.tecnica || "—"}</td>
                    {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVarsEst).map(k => <td key={k} style={{ ...td, padding: "2.5px 6px", textAlign: "center", fontSize: "8.5px", lineHeight: 1.2 }}>{t[k] || "—"}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}

          {estamparia?.observacoes && (
            <div style={{ marginTop: "6px", background: bg, borderRadius: "6px", padding: "6px 10px", border: `0.5px solid ${line}` }}>
              <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "3px" }}>{tr("Observações")}</div>
              <div style={{ fontSize: "8.5px", color: muted, whiteSpace: "pre-wrap" }}>{estamparia.observacoes}</div>
            </div>
          )}
        </div>

        {/* Simulações — 2 variantes por página */}
        {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVarsEst).reduce<string[][]>((acc, vk, i) => { if (i % 2 === 0) acc.push([vk]); else acc[acc.length - 1].push(vk); return acc; }, []).map((pair, pageIdx) => (
          <div key={pageIdx} className="print-page fit-page" style={pb()}>
            <PageHead title={`${tr.importado ? "Mock-ups & Photos" : "Simulações e Fotos"} — ${tr("Variante")}${pair.length > 1 ? "s" : ""} ${pair.map((_, vi) => String(pageIdx * 2 + vi + 1).padStart(2, "0")).join(tr.importado ? " & " : " e ")}`} sub={subOpForn} />
            <div style={{ display: "flex", gap: "14px", flex: 1, minHeight: 0 }}>
              {pair.map((vk, vi) => {
                const sim = sims[vk] || {};
                const corIdx = pageIdx * 2 + vi;
                const corName = tec[0]?.cores?.[corIdx] || "";
                const st = sim.status || "";
                const stColor = st.includes("LIBERADA") ? success : st === "REPROVADA" ? danger : st.includes("AJUSTE") ? warn : muted;
                const pal = corName ? COR_PALETTE[corName] : null;
                return (
                  <div key={vk} style={{ flex: 1, display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
                    {/* Variant header */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", background: bg, borderRadius: "6px", border: `0.5px solid ${line}` }}>
                      <div>
                        <div style={{ fontSize: "11px", fontWeight: 800, color: navy }}>{tr("Variante")} {String(corIdx + 1).padStart(2, "0")}</div>
                        {corName && <div style={{ marginTop: "3px", display: "inline-block", padding: "2px 8px", borderRadius: "4px", fontSize: "8px", fontWeight: 700, background: pal?.bg || "#eee", color: pal?.text || "#333" }}>{corName}</div>}
                      </div>
                      {st && <Badge text={tr(st)} color={stColor} />}
                    </div>

                    {/* Simulação */}
                    <div style={{ flex: 1.35, display: "flex", flexDirection: "column", minHeight: 0 }}>
                      <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "4px" }}>{tr("Simulação")}</div>
                      <div style={{ flex: 1, background: bg, borderRadius: "6px", border: `0.5px solid ${line}`, padding: "8px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", minHeight: "120px", overflow: "hidden" }}>
                        {sim.imgSim ? <img src={sim.imgSim} alt="Simulação" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} /> : <span style={{ color: lineDark, fontSize: "9px" }}>{tr("Sem imagem")}</span>}
                      </div>
                    </div>

                    {/* Foto */}
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
                      <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "4px" }}>{tr("Foto")}</div>
                      <div style={{ flex: 1, background: bg, borderRadius: "6px", border: `0.5px solid ${line}`, padding: "8px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", minHeight: "120px", overflow: "hidden" }}>
                        {sim.imgFoto ? <img src={sim.imgFoto} alt="Foto" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} /> : <span style={{ color: lineDark, fontSize: "9px" }}>{tr("Sem imagem")}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </>)}

      {/* ══════════ LIBERAÇÃO — Foto do produto (frente | costas) ══════════ */}
      {sec.liberacao && (imgFrente || imgCostas) && (
        <div className="print-page fit-page" style={pb()}>
          <PageHead title={tr("FOTO DO PRODUTO")} sub={tr(statusLib || "") || tr("Pendente")} bg={modelagemColor} />
          <AvisoLiberacao statusLib={statusLib} tr={tr} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0 16px", marginBottom: "10px" }}>
            <Field label={tr("Referência")} value={row.ref} />
            <Field label={tr("Descrição")} value={row.desc} />
            <Field label={tr("Temporada")} value={temporadaVista} />
            <Field label={tr("Grade")} value={row.grade} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", flex: 1, minHeight: 0 }}>
            {([[tr("Frente"), imgFrente], [tr("Costas"), imgCostas]] as [string, string | null | undefined][]).map(([lbl, url]) => (
              <div key={lbl} style={{ border: `0.5px solid ${line}`, borderRadius: "6px", overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
                <div style={{ fontSize: "8px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: muted, padding: "5px 8px", borderBottom: `0.5px solid ${line}`, background: bg }}>{lbl}</div>
                <div style={{ flex: 1, minHeight: "240px", display: "flex", alignItems: "center", justifyContent: "center", background: white, overflow: "hidden" }}>
                  {url ? <img src={url} alt={lbl} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /> : <span style={{ fontSize: "9px", color: light }}>{tr("Sem foto")}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ══════════ LIBERAÇÃO — Pág 1: Tabela de Medidas + Fotos ══════════ */}
      {sec.liberacao && tm && pts.length > 0 && (() => {
        const libTitle = tr(fichaType === 'producao' ? 'TABELA DE PRODUÇÃO' : fichaType === 'mostruario' ? 'TABELA DE MOSTRUÁRIO' : 'TABELA DE DESENVOLVIMENTO');
        const provaTitles = ["PROVA 1", "PROVA 2", "PROVA 3"] as const;
        const provaKeys = ["p1", "p2", "p3"] as const;
        const piColor = (st: string) => {
          if (!st) return muted;
          const s = st.toUpperCase();
          if (s.includes("REPROV")) return danger;
          if (s.includes("RESTR")) return warn;
          if (s.includes("APROV") || s.includes("LIBER")) return success;
          return muted;
        };
        // Prova mais recente com fotos — ordena por data desc; sem data usa última com foto
        const provasComFoto = (["p1","p2","p3"] as const).filter(pk => {
          const pi = provaInfo?.[pk];
          return pi && (pi.fotoFrente || pi.fotoLado || pi.fotoCostas);
        });
        provasComFoto.sort((a, b) => {
          const da = provaInfo?.[a]?.data || ""; const db = provaInfo?.[b]?.data || "";
          if (da && db) return db.localeCompare(da);
          if (da) return -1; if (db) return 1; return 0;
        });
        const latestPhotoProva = provasComFoto[0] || null;
        const modeloFrenteUrl = (latestPhotoProva ? provaInfo?.[latestPhotoProva]?.fotoFrente : null) || imgModelo || null;
        const modeloCostasUrl = (latestPhotoProva ? provaInfo?.[latestPhotoProva]?.fotoCostas : null) || null;
        const latestProvaIdx = latestPhotoProva ? parseInt(latestPhotoProva.slice(1)) : null;
        const temImgTabela = !!(imgModoMedir || modeloFrenteUrl || modeloCostasUrl);
        return (
        <div className={temImgTabela ? "print-page pagina-ficha" : "print-page"} style={pb()}>
          <PageHead title={libTitle} sub={tr(statusLib || "") || tr("Pendente")} bg={modelagemColor} />

          <AvisoLiberacao statusLib={statusLib} tr={tr} />

          {/* Info */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0 16px", marginBottom: "8px" }}>
            <Field label={tr("Referência")} value={row.ref} />
            <Field label={tr("Descrição")} value={row.desc} />
            <Field label={tr("Operação")} value={row.operacao} />
            <Field label={tr("Estilista")} value={row.estilista} />
            {!semForn && <Field label={tr("Fornecedor")} value={row.fornecedor} />}
            <Field label={tr("Drop")} value={row.drop} />
            <Field label={tr("Temporada")} value={temporadaVista} />
            <Field label={tr("Grade")} value={row.grade} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: "0 16px", marginBottom: "10px", borderTop: `0.5px solid ${line}`, paddingTop: "6px" }}>
            <Field label={tr("Grupo")} value={row.grupo} />
            <Field label={tr("Tabela Base")} value={tm} />
            <Field label={tr("Padrão")} value={gradBase || "—"} />
            <Field label={tr("Tamanho")} value={gradBase || "—"} />
            <Field label={tr("Tecido")} value={row.tecido} />
            <Field label={tr("Composição")} value={compOf(row.tecido)} />
          </div>

          {/* Tabela de Medidas — apenas prova mais recente */}
          {(() => {
            // Prova mais recente com medidas: ordena por data desc; sem data usa última com valor
            const provasComMedida = (["p1","p2","p3"] as const).filter(pk =>
              pts.some((p: any) => pv[p.cod]?.[pk])
            );
            provasComMedida.sort((a, b) => {
              const da = provaInfo?.[a]?.data || ""; const db = provaInfo?.[b]?.data || "";
              if (da && db) return db.localeCompare(da);
              if (da) return -1; if (db) return 1; return 0;
            });
            const latestPk = provasComMedida[0] || "p1";
            const pi = provaInfo?.[latestPk];
            const st = pi?.status || "";
            const col = piColor(st);
            const latestN = latestPk === "p3" ? 3 : latestPk === "p2" ? 2 : 1;
            return (
              <>
              <table style={tbl}>
                <thead>
                  <tr>
                    <th style={{ ...th, textAlign: "center", width: "26px" }} rowSpan={2}>{tr("Cód")}</th>
                    <th style={{ ...th }} rowSpan={2}>{tr("Descrição")}</th>
                    <th style={{ ...th, textAlign: "center", width: "40px", fontWeight: 800 }} rowSpan={2}>{gradBase ? `${tr("Tab.")} (${gradBase})` : tr("Tab.")}</th>
                    <th colSpan={2} style={{ ...th, textAlign: "center", background: `${col}18`, borderBottom: `2px solid ${col}`, padding: "3px 4px" }}>
                      <div style={{ fontWeight: 800, color: col, fontSize: "7.5px", letterSpacing: "0.06em" }}>{rotuloProva(tr, latestN)}</div>
                      {pi?.tipo && <div style={{ fontSize: "7px", color: col, fontWeight: 700, textTransform: "uppercase" }}>{pi.tipo}</div>}
                      {st && <div style={{ fontSize: "7px", color: col, fontWeight: 600 }}>{tr(st)}</div>}
                      {pi?.data && <div style={{ fontSize: "8px", color: navy, fontWeight: 800, marginTop: "1px", whiteSpace: "nowrap" }}>{dataProvaBR(pi.data)}</div>}
                    </th>
                    <th style={{ ...th, textAlign: "center", width: "42px", fontSize: "7px" }} rowSpan={2}>{tr("Tol.")}</th>
                  </tr>
                  <tr style={headRow}>
                    <th style={{ ...th, textAlign: "center", width: "42px", fontSize: "7px" }}>{tr("MED.")}</th>
                    <th style={{ ...th, textAlign: "center", width: "34px", fontSize: "7px" }}>{tr("DIF")}</th>
                  </tr>
                </thead>
                <tbody>{pts.map((p: any, pi2: number) => {
                  const v = pv[p.cod] || { p1: "", p2: "", p3: "" };
                  const val = v[latestPk];
                  const d = gd(p.tabela, val);
                  const absD = Math.abs(parseFloat(d) || 0);
                  // Cor pela tolerância do próprio ponto ("0,5 + OU -" → 0,5); sem tolerância legível, 1.
                  const tolN = tamNum(String(p.tol || "").replace(/[^\d.,]/g, " ").trim().split(/\s+/)[0]);
                  const tolPonto = isNaN(tolN) ? 1 : tolN;
                  const isOk = d === "0"; const isBad = d && !isOk && absD > tolPonto + 1e-9; const isWarn = d && !isOk && !isBad;
                  return (
                    <tr key={p.cod} style={pi2 % 2 ? { background: bg } : {}}>
                      <td style={{ ...td, textAlign: "center", fontWeight: 800, color: light, fontSize: "7.5px" }}>{p.cod}</td>
                      <td style={{ ...td, fontWeight: 600 }}>{traduzirPontoMedida(tr, p.desc)}</td>
                      <td style={{ ...td, textAlign: "center", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{p.tabela}</td>
                      <td style={{ ...td, textAlign: "center", fontWeight: val ? 700 : 400, fontVariantNumeric: "tabular-nums" }}>{val || "—"}</td>
                      <td style={{ ...td, textAlign: "center", fontSize: "7.5px", fontWeight: 800, fontVariantNumeric: "tabular-nums", color: isOk ? success : isBad ? danger : isWarn ? warn : lineDark }}>{d || "—"}</td>
                      <td style={{ ...td, textAlign: "center", fontSize: "7px", color: light }}>{p.tol}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
              {/* Legenda das cores da diferença */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: "6px", fontSize: "7.5px", color: muted }}>
                {([[success, tr("Verde: dentro da medida da tabela")], [warn, tr("Amarelo: fora da medida, mas dentro da tolerância")], [danger, tr("Vermelho: fora da tolerância permitida")]] as [string, string][]).map(([cor, txt]) => (
                  <span key={txt} style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: cor, display: "inline-block" }} />{txt}
                  </span>
                ))}
              </div>
              </>
            );
          })()}

          {/* Modo de Medir + Modelo lado a lado. A página tem altura fixa
              (pagina-ficha): o bloco ocupa o que sobra abaixo da tabela e as
              imagens encolhem pra caber — antes as fotos tinham 320px fixos e,
              com tabela longa, iam parar na folha seguinte. */}
          {temImgTabela && (
            <div style={{ flex: 1, minHeight: "55mm", display: "flex", gap: "14px", marginTop: "12px" }}>
              {imgModoMedir && (
                <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
                  <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "5px", textAlign: "center" }}>{tr("Modo de Medir")}</div>
                  <div style={{ position: "relative", flex: 1, border: `0.5px solid ${line}`, borderRadius: "4px" }}><img src={imgModoMedir} alt="Modo de Medir" style={IMG_CABE} /></div>
                </div>
              )}
              {(modeloFrenteUrl || modeloCostasUrl) && (
                <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
                  <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "5px", textAlign: "center" }}>{tr("Modelo")}</div>
                  <div style={{ flex: 1, display: "flex", gap: "6px" }}>
                    {modeloFrenteUrl && <div style={{ position: "relative", flex: 1 }}><img src={modeloFrenteUrl} alt="Frente" style={IMG_CABE} /></div>}
                    {modeloCostasUrl && <div style={{ position: "relative", flex: 1 }}><img src={modeloCostasUrl} alt="Costas" style={IMG_CABE} /></div>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        );
      })()}

      {/* ══════════ LIBERAÇÃO — Pág 2: Fotos + Comentários da prova mais recente ══════════ */}
      {sec.liberacao && (() => {
        // Filtra provas com conteúdo real, depois ordena pela data mais recente
        const provasComDados = (["p1","p2","p3"] as const).filter(pk => {
          const pi = provaInfo?.[pk];
          const a = an[pk];
          const pilRow = pil[parseInt(pk.slice(1))-1];
          return pi?.fotoFrente || pi?.fotoLado || pi?.fotoCostas || a?.texto || a?.video || pi?.link || pilRow?.num || pilRow?.lacre;
        });
        // Ordena por data desc (mais recente primeiro); sem data, mantém ordem natural
        provasComDados.sort((a, b) => {
          const da = provaInfo?.[a]?.data || "";
          const db = provaInfo?.[b]?.data || "";
          if (da && db) return db.localeCompare(da);
          if (da) return -1;
          if (db) return 1;
          return 0;
        });
        const latestKey = provasComDados[0];
        if (!latestKey) return null;
        const latestN = latestKey === "p3" ? 3 : latestKey === "p2" ? 2 : 1;
        const pi = provaInfo?.[latestKey];
        const a = an[latestKey];
        const pilRow = pil[latestN - 1];
        const piSt = pi?.status || "";
        const piCol = piSt.includes("REPROV") ? danger : piSt.includes("RESTR") ? warn : piSt.includes("APROV") || piSt.includes("LIBER") ? success : muted;
        const fotos = [
          { label: tr("FRENTE"), url: pi?.fotoFrente },
          { label: tr("LADO"), url: pi?.fotoLado },
          { label: tr("COSTAS"), url: pi?.fotoCostas },
        ].filter(f => f.url);
        return (
        <div className="print-page" style={pb()}>
          <PageHead title={tr("COMENTÁRIOS DE PROVA")} sub={tr(statusLib || "") || tr("Pendente")} bg={modelagemColor} />
          <AvisoLiberacao statusLib={statusLib} tr={tr} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0 16px", marginBottom: "10px" }}>
            <Field label={tr("Referência")} value={row.ref} />
            <Field label={tr("Descrição")} value={row.desc} />
            <Field label={tr("Estilista")} value={row.estilista} />
            {!semForn && <Field label={tr("Fornecedor")} value={row.fornecedor} />}
          </div>

          {/* Fotos da prova mais recente — primeiro */}
          {fotos.length > 0 && (
            <div style={{ marginBottom: "16px" }}>
              <div style={{ fontSize: "7px", fontWeight: 800, color: navy, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "8px", borderBottom: `1px solid ${lineDark}`, paddingBottom: "3px" }}>
                {rotuloFotosProva(tr, latestN)}{pi?.tipo ? ` — ${pi.tipo}` : ""}
              </div>
              <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
                {fotos.map(f => (
                  <div key={f.label} style={{ textAlign: "center", flex: 1 }}>
                    <img src={f.url!} alt={f.label} style={{ width: "100%", maxHeight: "220px", objectFit: "contain", borderRadius: "6px", border: `0.5px solid ${line}` }} />
                    <div style={{ fontSize: "7px", color: muted, marginTop: "4px", fontWeight: 600 }}>{f.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Faixa fixa: o vídeo de cada prova está no QR code. Linhas na cor
              do status da página e ícone de QR nas pontas — destaque sem
              fundo cheio, que gastaria tinta no papel. */}
          <div style={{ borderTop: `2px solid ${modelagemColor}`, borderBottom: `2px solid ${modelagemColor}`, padding: "7px 14px", marginBottom: "8px", display: "flex", alignItems: "center", justifyContent: "center", gap: "12px", breakInside: "avoid" }}>
            <IconeQR cor={modelagemColor} />
            <span style={{ fontSize: "10.5px", fontWeight: 800, letterSpacing: "0.04em", color: navy }}>{tr("ESCANEAR O QR CODE PARA VER O VÍDEO DE CADA PROVA")}</span>
            <IconeQR cor={modelagemColor} />
          </div>

          {/* Comentários da prova mais recente */}
          <div style={{ border: `0.5px solid ${line}`, borderRadius: "6px", overflow: "hidden" }}>
            <div style={{ background: `${piCol}18`, borderBottom: `1px solid ${piCol}44`, padding: "6px 12px", display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ fontSize: "8px", fontWeight: 800, color: piCol, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                {rotuloAnotacoesProva(tr, latestN)}{pilRow?.num ? ` — ${pilRow.num}` : pi?.tipo ? ` — ${pi.tipo}` : ""}
              </div>
              {piSt && <div style={{ fontSize: "7.5px", color: piCol, fontWeight: 700 }}>— {tr(piSt)}</div>}
              {pi?.data && <div style={{ fontSize: "10px", color: navy, fontWeight: 800, marginLeft: "auto", whiteSpace: "nowrap" }}>{tr("DATA DA PROVA:")} {dataProvaBR(pi.data)}</div>}
            </div>
            <div style={{ padding: "8px 12px" }}>
              {/* Bullets */}
              {a?.texto && (
                <div style={{ marginBottom: "8px" }}>
                  {a.texto.split('\n').filter((l: string) => l.trim()).map((line: string, i: number) => (
                    <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: "6px", marginBottom: "3px" }}>
                      <span style={{ color: piCol, fontWeight: 800, fontSize: "10px", lineHeight: "1.6", flexShrink: 0 }}>•</span>
                      <span style={{ fontSize: "8.5px", color: navy, lineHeight: "1.6" }}>{line}</span>
                    </div>
                  ))}
                </div>
              )}
              {/* Vídeo da prova: o gravado na ficha vem primeiro; depois o link
                  colado à mão. Sai como <a> de verdade — num PDF aberto na
                  tela o endereço fica clicável. No papel ele vira só texto,
                  que é a limitação de qualquer link impresso. */}
              {(pi?.videoArquivo || a?.video || pi?.link) && (() => {
                const alvo = String(pi?.videoArquivo || a?.video || pi?.link);
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px", pageBreakInside: "avoid" }}>
                    {/* QR ao lado do link: na tela o endereço é clicável, mas a
                        ficha vai impressa para a fábrica, e link no papel não
                        leva a lugar nenhum. Com o QR o fornecedor aponta o
                        celular e abre o vídeo.
                        Nível L de correção: o endereço do Storage é longo, e
                        menos redundância deixa o desenho mais grosso — mais
                        fácil de ler impresso em ~22 mm. */}
                    <QRCodeSVG value={alvo} size={92} level="L" marginSize={1} style={{ flexShrink: 0 }} />
                    <div style={{ fontSize: "8px", color: accent, wordBreak: "break-all", minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 700, color: muted, marginBottom: "2px" }}>{tr("LINK DO VÍDEO:")}</span>
                      <a href={alvo} style={{ color: accent, textDecoration: "underline" }}>{alvo}</a>
                    </div>
                  </div>
                );
              })()}
              {/* Nº Lacre / Data de Prova / Status */}
              {pilRow && (pilRow.num || pilRow.lacre || pilRow.prova) && (
                <table style={{ ...tbl, marginTop: 0 }}>
                  <thead><tr style={headRow}>
                    <th style={th}>{tr("Tipo")}</th>
                    <th style={th}>{tr("Nº Lacre")}</th>
                    <th style={th}>{tr("Data de Prova")}</th>
                    <th style={th}>{tr("Status")}</th>
                  </tr></thead>
                  <tbody>
                    <tr>
                      <td style={td}>{pilRow.num || "—"}</td>
                      <td style={td}>{pilRow.lacre || "—"}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{pilRow.prova ? dataProvaBR(pilRow.prova) : "—"}</td>
                      <td style={{ ...td, fontWeight: 700, color: piCol }}>{tr(piSt) || "—"}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* ══════════ GRADUAÇÃO DE PRODUÇÃO ══════════ */}
      {sec.graduacao && grad.length > 0 && (statusLib === "APROVADO" || statusLib === "APROVADO COM RESTRIÇÃO") && (fichaType === "producao") && (() => {
        const valorGrad = (g: any, t: string) => valorNoTamanho(g, t, tabTamanhos);
        // A base é a medida da TABELA BASE — não a medida aferida na prova. Os
        // demais tamanhos saem dela acumulando as ampliações (que variam por
        // tamanho).
        const getMedidaBase = (g: any): string => valorGrad(g, gradBase);
        const calcRow = (g: any): Record<string, string> => {
          const medida = getMedidaBase(g);
          if (isNaN(tamNum(medida))) {
            const out: Record<string, string> = {};
            gradTamanhos.forEach(t => { out[t] = valorGrad(g, t); });
            return out;
          }
          return calcularDaBase(g, gradTamanhos, gradBase, medida);
        };
        const gradColor = statusLib === "APROVADO COM RESTRIÇÃO" ? warn : success;
        const wTam = gradTamanhos.length > 6 ? "28px" : "34px";
        // Com o desenho do modo de medir a página tem altura fixa (como a 1ª
        // da ficha): só o desenho encolhe pra caber, a tabela nunca é cortada.
        const modoMedirGrad = imgModoMedir ? (
          <div style={{ flex: 1, minHeight: "55mm", display: "flex", flexDirection: "column", marginTop: "10px" }}>
            <div style={{ fontSize: "6.5px", fontWeight: 700, color: light, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "5px", textAlign: "center" }}>{tr("Modo de Medir")}</div>
            <div style={{ position: "relative", flex: 1, border: `0.5px solid ${line}`, borderRadius: "4px" }}><img src={imgModoMedir} alt="Modo de Medir" style={IMG_CABE} /></div>
          </div>
        ) : null;
        return (
        <div className={imgModoMedir ? "print-page pagina-ficha" : "print-page"} style={pb()}>
          <PageHead title={tr("GRADUAÇÃO DE PRODUÇÃO")} sub={tr(statusLib || "")} bg={gradColor} />
          <AvisoLiberacao statusLib={statusLib} tr={tr} />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0 16px", marginBottom: "12px" }}>
            <Field label={tr("Referência")} value={row.ref} />
            <Field label={tr("Descrição")} value={row.desc} />
            {!semForn && <Field label={tr("Fornecedor")} value={row.fornecedor} />}
            <Field label={tr("Estilista")} value={row.estilista} />
            <Field label={tr("Grupo")} value={row.grupo} />
            <Field label={tr("Tabela Base")} value={row.tab_medidas} />
            <Field label={tr("Grade")} value={row.grade} />
            <Field label={tr("Tamanho")} value={gradBase || "—"} />
            <Field label={tr("Tecido")} value={row.tecido} />
            <Field label={tr("Composição")} value={row.composicao} />
            <Field label={tr("Temporada")} value={temporadaVista} />
            <Field label={tr("Operação")} value={row.operacao} />
          </div>

          {(() => {
            // Ampliação ao lado da graduação: parte do tamanho base e cada
            // tamanho sai do vizinho mais próximo da base (seta embaixo).
            const iBase = gradTamanhos.indexOf(gradBase);
            const deOnde = (t: string, i: number) => i === iBase ? tr("base") : i < iBase ? `← ${gradTamanhos[i + 1]}` : `${gradTamanhos[i - 1]} →`;
            const cel: React.CSSProperties = { ...td, textAlign: "center", padding: "4.5px 2px", fontVariantNumeric: "tabular-nums" };
            const celBase: React.CSSProperties = { ...cel, fontWeight: 800, background: "#FDF3C9", color: warnDark };
            const celAmp: React.CSSProperties = { ...cel, color: success };
            const sep = `1px solid ${lineDark}`;
            return (
          <table style={tbl}>
            <thead>
              <tr>
                <th style={{ ...th, background: "#16171D", color: white }} colSpan={gradTamanhos.length + 1}>{tr("GRADUAÇÃO")}</th>
                <th style={{ ...th, background: "#E2F2E9", color: success, borderLeft: sep }} colSpan={gradTamanhos.length}>{tr("AMPLIAÇÃO")} · {tr("parte do")} {gradBase}</th>
                <th style={{ ...th, textAlign: "center", width: "52px", padding: "5px 2px", borderLeft: sep, verticalAlign: "bottom", whiteSpace: "nowrap" }} rowSpan={2}>{tr("Tol.")} ±<div style={{ fontSize: "6.5px", fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>+ {tr("ou")} −</div></th>
              </tr>
              <tr style={headRow}>
                <th style={th}>{tr("Descrição")}</th>
                {gradTamanhos.map(t => (
                  <th key={t} style={t === gradBase
                    ? { ...th, textAlign: "center", padding: "5px 2px", width: wTam, background: "#FDF3C9", color: warnDark, fontWeight: 800 }
                    : { ...th, textAlign: "center", padding: "5px 2px", width: wTam, background: "transparent", color: navy }}>{t}</th>
                ))}
                {gradTamanhos.map((t, i) => (
                  <th key={t} style={{ ...th, textAlign: "center", padding: "4px 2px", width: wTam, lineHeight: 1.25,
                    ...(i === 0 ? { borderLeft: sep } : {}),
                    ...(t === gradBase ? { background: "#FDF3C9", color: warnDark, fontWeight: 800 } : { background: "transparent", color: success }) }}>
                    {t}
                    <div style={{ fontSize: "6.5px", fontWeight: 500, letterSpacing: 0, textTransform: "none", color: t === gradBase ? warnDark : light, whiteSpace: "nowrap" }}>{deOnde(t, i)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grad.map((g: any, i: number) => {
                const calc = calcRow(g);
                const amp = ampliacoesDaBase(g, gradTamanhos, gradBase);
                return (
                  <tr key={i} style={i % 2 ? { background: bg } : {}}>
                    <td style={{ ...td, fontWeight: 600 }}>{traduzirPontoMedida(tr, g.desc)}</td>
                    {gradTamanhos.map(t => (
                      <td key={t} style={t === gradBase ? celBase : { ...cel, background: "transparent" }}>{calc[t] || "—"}</td>
                    ))}
                    {gradTamanhos.map((t, j) => (
                      <td key={t} style={{ ...(t === gradBase ? { ...celBase, fontWeight: 400, color: light } : celAmp), ...(j === 0 ? { borderLeft: sep } : {}) }}>
                        {t === gradBase ? "—" : (amp[t] || "—").replace("-", "−")}
                      </td>
                    ))}
                    <td style={{ ...td, textAlign: "center", fontSize: "8.5px", fontWeight: 600, whiteSpace: "nowrap", borderLeft: sep }}>{toleranciaComSinal(g.tol) || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
            );
          })()}

          <div style={{ marginTop: "8px", fontSize: "7.5px", color: light, lineHeight: 1.5 }}>
            {tr("Ampliação: parte do tamanho base")} ({gradBase}) {tr("e cada tamanho é calculado a partir do vizinho indicado pela seta — os menores subtraem, os maiores somam.")} {tr("Tolerância ±: a medida pode variar esse valor para mais ou para menos.")}
          </div>

          {modoMedirGrad}

        </div>
        );
      })()}

      {/* ══════════ FICHA TÉCNICA DO TECIDO ══════════ */}
      {/* Uma folha por página do PDF do fornecedor, com a faixa de ref e
          tecido no topo para a folha não se perder da ficha no papel. */}
      {fichasTecido.map(ft => ft.paginas.map((src, i) => (
        <div key={`${ft.nome}-${i}`} className="print-page fit-page" style={pb()}>
          <div style={{ background: navy, color: white, borderRadius: "4px", padding: "5px 12px", marginBottom: "8px", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
            <span style={{ fontSize: "9px", fontWeight: 800, letterSpacing: "0.04em" }}>{tr("FICHA TÉCNICA DO TECIDO")} · {ft.nome}</span>
            <span style={{ fontSize: "7.5px", opacity: 0.8 }}>
              <strong style={{ fontFamily: "monospace" }}>{row.ref}</strong>
              {ft.paginas.length > 1 && <> · {i + 1}/{ft.paginas.length}</>}
            </span>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "flex-start", justifyContent: "center" }}>
            <img src={src} alt={`Ficha técnica do tecido ${ft.nome}, página ${i + 1}`} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", border: `0.5px solid ${line}` }} />
          </div>
        </div>
      )))}

      {/* Watermark footer via CSS */}
      <style>{`
        /* Cada página é uma coluna flex: os blocos de imagem pedem o espaço que
           sobra (flex: 1) e a imagem cresce até encher, então uma página com
           pouco texto rende imagem grande e uma cheia rende imagem menor. */
        .print-page { display: flex; flex-direction: column; }
        /* Páginas dominadas por imagem têm ALTURA definida: aí o flex encolhe as
           imagens pra caber quando há mais conteúdo, em vez de a página crescer
           e vazar pra folha seguinte. Páginas de tabela ficam de fora — cortar
           medida seria perder informação. */
        .print-page.fit-page { height: 250mm; max-height: 250mm; overflow: hidden; }
        /* Página 1 da ficha: mesma altura, mas sem cortar — quem encolhe é só
           o desenho; tabela e campos nunca somem. */
        /* 268mm (quase os 273mm úteis do A4): os 250mm das outras deixavam
           uma faixa em branco no pé da folha que o desenho podia usar. */
        .print-page.pagina-ficha { height: 268mm; max-height: 268mm; }
        @media print {
          /* A4 (297mm) menos as margens de @page (12mm) dá 273mm; 250mm deixa
             folga pro navegador/iOS aplicar margem própria sem estourar página. */
          .print-page { position: relative; padding-bottom: 24px; min-height: 250mm; box-sizing: border-box; }
          .print-page::after {
            content: "${tr("Austral® · Confidencial")}";
            position: absolute; bottom: 4px; left: 0; right: 0;
            text-align: center;
            font-size: 6.5px; color: ${lineDark}; letter-spacing: 0.08em;
            font-family: -apple-system, Helvetica, sans-serif;
          }
        }
      `}</style>
    </div>
  );
}

/* ── Shared styles ── */
const secTitle: React.CSSProperties = { fontSize: "10px", fontWeight: 800, color: navy, letterSpacing: "-0.01em", marginBottom: "6px", paddingBottom: "4px", borderBottom: `1.5px solid ${navy}` };
// Ícone de QR code (desenho simples) para a faixa dos comentários de prova.
function IconeQR({ cor }: { cor: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="1" y="1" width="5" height="5" fill="none" stroke={cor} strokeWidth="1.5" />
      <rect x="10" y="1" width="5" height="5" fill="none" stroke={cor} strokeWidth="1.5" />
      <rect x="1" y="10" width="5" height="5" fill="none" stroke={cor} strokeWidth="1.5" />
      <rect x="10" y="10" width="2" height="2" fill={cor} /><rect x="13" y="13" width="2" height="2" fill={cor} />
      <rect x="13" y="10" width="2" height="2" fill={cor} /><rect x="10" y="13" width="2" height="2" fill={cor} />
    </svg>
  );
}

// Data da prova "2026-10-21" → "21/10/2026". O que não estiver em ISO sai como está.
function dataProvaBR(d: string): string {
  const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d || "");
}

// Aviso das páginas de liberação: liberado com restrição (fundo amarelo,
// letra vermelha) ou reprovado aguardando repilotagem (fundo vermelho claro).
function AvisoLiberacao({ statusLib, tr }: { statusLib?: string; tr: (s: string) => string }) {
  const restricao = statusLib === "APROVADO COM RESTRIÇÃO", reprovado = statusLib === "REPROVADO";
  if (!restricao && !reprovado) return null;
  const vermelho = "#C62828";
  const linha: React.CSSProperties = { fontSize: "9.5px", color: vermelho, fontWeight: 700, marginTop: "3px", lineHeight: 1.45 };
  return (
    <div style={{ background: restricao ? "#FDF3C9" : "#FDE2E1", border: `1.5px solid ${vermelho}`, borderRadius: "6px", padding: "9px 14px", marginBottom: "10px", breakInside: "avoid" }}>
      <div style={{ fontSize: "11px", color: vermelho, fontWeight: 800, letterSpacing: "0.03em" }}>
        {restricao ? <>⚠ {tr("ATENÇÃO — LIBERADO COM RESTRIÇÃO")}</> : <>✗ {tr("ATENÇÃO — REPROVADO — AGUARDANDO REPILOTAGEM")}</>}
      </div>
      {restricao ? (<>
        <div style={linha}>{tr("CONFERIR E CORRIGIR as medidas e comentários conforme a última prova de roupa.")}</div>
        <div style={linha}>{tr("A tabela de graduação é como a PRÉ PRODUÇÃO e PRODUÇÃO devem ser entregues - SE ATENTAR ÀS MEDIDAS E TOLERÂNCIAS")}</div>
        <div style={{ ...linha, fontWeight: 600 }}>{tr("Se as alterações solicitadas não forem feitas, a produção pode ser recusada")}</div>
      </>) : (<>
        <div style={linha}>{tr("Corrigir conforme as medidas e os comentários da última prova de roupa.")}</div>
        <div style={linha}>{tr("A GRADUAÇÃO COM TODOS OS TAMANHOS só será liberada mediante a LIBERAÇÃO DA PRODUÇÃO.")}</div>
      </>)}
    </div>
  );
}

const th: React.CSSProperties = { padding: "5px 8px", textAlign: "left", fontSize: "7px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: light, borderBottom: `1px solid ${lineDark}` };
const td: React.CSSProperties = { padding: "4.5px 8px", borderBottom: `0.5px solid ${line}`, fontSize: "9px", verticalAlign: "middle", color: navy };
const tbl: React.CSSProperties = { width: "100%", borderCollapse: "collapse" };
const headRow: React.CSSProperties = { background: bg };
