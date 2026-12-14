"use client";
import { useState, useRef, useEffect, useMemo, Fragment } from "react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { SkeletonLoader } from "@/components/ui/SkeletonLoader";
import { uploadImage, uploadArquivoComProgresso, deleteImage } from "@/lib/storage";
import { fetchFicha, fetchFichasColecoes, reorderFichaColecoes, deleteFichaColecao, rotularFichaComTemporada, upsertFicha, saveFichaImagem, imagemUsadaEmOutraFicha, updateProdutoField, fetchPontosByTabelaNome, fetchGraduacoesByTabelaNome, fetchCadastros, fetchAviamentos, fetchTecidos, fetchVarianteCompras, fetchTabelasMedidas, criarAlertas, novoGrupoAlerta, aplicarMostruarioLiberadoNoFluxo, type NovoAlerta } from "@/lib/db";
import { classificarNCM } from "@/lib/ncm";
import { calcularPesoPeca, type ResultadoPeso } from "@/lib/peso";
import { fotosParaExibir } from "@/lib/aviamento-fotos";
import { montarAviamentosDaFicha, custoAviamentosPorPeca } from "@/lib/etiquetas-tamanho";
import { COR_PALETTE } from "@/lib/cor-palette";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import { STATUS_ESTILO, temporadaAtualEm } from "@/lib/constants";
import { tamanhosParaExibir, valorNoTamanho, calcularDaBase, graduacaoEspecial, tamanhoBaseDaTabela, num as tamNum } from "@/lib/tamanhos";
import { criarTradutor, rotuloProva, rotuloFotosProva, rotuloAnotacoesProva, nomeTipoEstamparia, tituloFichaEstamparia, traduzirPontoMedida } from "@/lib/ficha-i18n";
import FichaPDF from "./FichaPDF";
import LineFaixaFicha from "@/components/line/LineFaixaFicha";
import { useLines, recarregarLinesDoProduto } from "@/lib/line-store";
import { coresCanceladas as coresCanceladasLine, temporadaChave } from "@/lib/line";
import { useMostruarios, recarregarMostDoProduto } from "@/lib/mostruario-store";
import { mostruarioDaFicha } from "@/lib/mostruario";
import { MostruarioFichaBox } from "@/components/mostruario/MostruarioUI";
import { pdfEmImagens } from "@/lib/pdf-paginas";

// Status em que qualquer alteração de cor/tecido/aviamento dispara o popup de alerta.
const STATUS_ALERTA = [STATUS_ESTILO.MOSTARIO_LIBERADO, STATUS_ESTILO.PRODUCAO_LIBERADA, STATUS_ESTILO.REPILOTANDO_PRODUCAO] as string[];

// Estado "em branco" da ficha. Funções (e não constantes) para cada carga
// receber objetos novos — a tela edita esses objetos no lugar em alguns pontos.
const pilotagemPadrao = (): any[] => [{ num: "Piloto 1", lacre: "", envio: "", receb: "", prova: "", status: "" }, { num: "Piloto 2", lacre: "", envio: "", receb: "", prova: "", status: "" }, { num: "Piloto 3", lacre: "", envio: "", receb: "", prova: "", status: "" }];
const estampariaPadrao = (): any => ({ artes: [{ posicao: "FRENTE", imagem: "", largura: "", localizacao: "" }, { posicao: "COSTAS", imagem: "", largura: "", localizacao: "" }, { posicao: "TAGLESS", imagem: "", largura: "", localizacao: "" }], tecnicas: [], simulacoes: { var01: { nome: "", imgSim: "", imgFoto: "", status: "" }, var02: { nome: "", imgSim: "", imgFoto: "", status: "" }, var03: { nome: "", imgSim: "", imgFoto: "", status: "" }, var04: { nome: "", imgSim: "", imgFoto: "", status: "" } }, observacoes: "" });
const porVariante = <T,>(v: T) => ({ var01: v, var02: v, var03: v, var04: v, var05: v, var06: v });
const provaInfoVazia = () => { const vazia = { data: "", status: "", link: "", fotoFrente: "", fotoLado: "", fotoCostas: "", tipo: "" }; return { p1: { ...vazia }, p2: { ...vazia }, p3: { ...vazia } }; };
const anotacoesVazias = () => ({ p1: { texto: "", video: "" }, p2: { texto: "", video: "" }, p3: { texto: "", video: "" } });

type Props = { row: any; onClose: () => void; onSave: (r: any, variantesChanged?: boolean) => void; temTemporadas?: boolean; somenteLeitura?: boolean };

export default function FichaModal({ row, onClose, onSave, temTemporadas = false, somenteLeitura = false }: Props) {
  const [tab, setTab] = useState<"ficha" | "estamparia" | "liberacao" | "graduacao">("ficha");
  // LINE 1 / LINE 2 da referência e das cores (faixa só na tela; cor cancelada
  // ganha o selo CANCELADA LINE aqui e some do PDF).
  const lines = useLines();
  useEffect(() => { if (row?.id) recarregarLinesDoProduto(row.id).catch(() => {}); }, [row?.id]);
  // Mostruário por cor (pedir x usar antigo): quadro em destaque e PDF.
  const mostMapa = useMostruarios();
  useEffect(() => { if (row?.id) recarregarMostDoProduto(row.id).catch(() => {}); }, [row?.id]);
  const [img, setImg] = useState<string | null>(null);
  const [imgModelo, setImgModelo] = useState<string | null>(null);
  const [imgModoMedir, setImgModoMedir] = useState<string | null>(null);
  const [imgFrente, setImgFrente] = useState<string | null>(null);
  const [imgCostas, setImgCostas] = useState<string | null>(null);
  // Foto do catálogo Teceo (app/api/teceo/foto): entra na liberação quando a
  // ficha não tem foto própria. Não é gravada na ficha — subir uma foto aqui
  // continua mandando.
  const [fotoTeceo, setFotoTeceo] = useState<{ frente: string | null; costas: string | null; cor: string | null } | null>(null);
  const [up, setUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fichaId, setFichaId] = useState<number | null>(null);
  // Temporada dos dados que estão na tela (null = ficha sem temporada) e
  // undefined enquanto a ficha carrega. O save grava nela, e não na temporada
  // selecionada: trocar de pill muda a seleção na hora, mas os dados só chegam
  // depois — gravar pela seleção punha uma temporada por cima da outra.
  const [colecaoCarregada, setColecaoCarregada] = useState<string | null | undefined>(undefined);
  // Conta os carregamentos: um que terminou depois de outro mais novo é descartado.
  const cargaRef = useRef(0);
  // Referência de onde esta ficha foi clonada — aviso só na tela, não vai pro PDF.
  const [clonadaDe, setClonadaDe] = useState("");
  const [showPrint, setShowPrint] = useState(false);
  const [showExportDlg, setShowExportDlg] = useState(false);
  const [exportSections, setExportSections] = useState<{ ficha: boolean; estamparia: boolean; liberacao: boolean; graduacao: boolean; cotacao: boolean }>({ ficha: true, estamparia: true, liberacao: true, graduacao: true, cotacao: false });
  // Fichas técnicas de tecido marcadas para ir no final do PDF (nome do tecido)
  // e as páginas delas já em imagem, montadas só na hora de exportar.
  const [exportTecFichas, setExportTecFichas] = useState<string[]>([]);
  const [fichasTecido, setFichasTecido] = useState<{ nome: string; paginas: string[] }[]>([]);
  const [preparandoPdf, setPreparandoPdf] = useState(false);
  const fr = useRef<HTMLInputElement>(null);
  const mrr = useRef<HTMLInputElement>(null);
  const frenteRef = useRef<HTMLInputElement>(null);
  const costasRef = useRef<HTMLInputElement>(null);
  const estImgRef = useRef<HTMLInputElement>(null);
  const [estImgTarget, setEstImgTarget] = useState<{ type: string; key: string } | null>(null);

  const [tec, setTec] = useState<any[]>([]);
  const DEFAULT_AVI = [{ item: "ADESIVO DE CÓDIGO DE BARRAS", cod: "AD0001", qtd: 1, valor: 0.10, local: "COLADO NO VERSO DO TAG", var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" }];
  const [avi, setAvi] = useState<any[]>(DEFAULT_AVI);
  const [pil, setPil] = useState<any[]>(pilotagemPadrao);
  const [obs, setObs] = useState("");
  const [sap, setSap] = useState(false);
  const [asq, setAsq] = useState("");
  const [corOpts, setCorOpts] = useState<string[]>([]);
  const [avCad, setAvCad] = useState<any[]>([]);
  const [tecCad, setTecCad] = useState<any[]>([]);
  // Seletor de tecido da tabela de cores: índice da linha sendo escolhida
  // (null = fechado) e o texto da busca. O cadastro tem mais de mil tecidos,
  // então é busca + lista, igual ao "+ Adicionar aviamento".
  const [tecPick, setTecPick] = useState<number | null>(null);
  const [tsq, setTsq] = useState("");
  const [estamparia, setEstamparia] = useState<any>(estampariaPadrao);
  const [varCodigos, setVarCodigos] = useState<{ var01: string; var02: string; var03: string; var04: string; var05: string; var06: string }>({ var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" });
  const [varTingimento, setVarTingimento] = useState<{ var01: string; var02: string; var03: string; var04: string; var05: string; var06: string }>({ var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" });
  const [qtdMost, setQtdMost] = useState<{ var01: number|null; var02: number|null; var03: number|null; var04: number|null; var05: number|null; var06: number|null }>({ var01: null, var02: null, var03: null, var04: null, var05: null, var06: null });
  // Compras por variante (key = `${row.id}:${cor}`) — somente leitura aqui, fonte é Compras > Variantes
  const [vcCompras, setVcCompras] = useState<Record<string, any>>({});
  const [tingimentoOpts, setTingimentoOpts] = useState<string[]>([]);
  const [statusLib, setStatusLib] = useState("");
  // Estagio escolhido a mao (vazio = deduz do status do SKU, como antes)
  const [estagio, setEstagio] = useState("");
  const [videoProvaTarget, setVideoProvaTarget] = useState<"p1"|"p2"|"p3"|null>(null);
  const videoProvaRef = useRef<HTMLInputElement>(null);
  // Sem capture: abre galeria/arquivos para anexar um vídeo já gravado.
  const videoProvaArquivoRef = useRef<HTMLInputElement>(null);
  // Envio do vídeo em andamento (por prova): reduzindo no aparelho ou subindo.
  const [videoEnvio, setVideoEnvio] = useState<{ prova: "p1"|"p2"|"p3"; fase: "reduzindo"|"enviando"; p: number } | null>(null);
  // Ficha de fornecedor importado: troca os rótulos (campos, cabeçalhos de
  // tabela e títulos de seção) para inglês, aqui e no PDF. Os valores seguem em
  // português — vêm dos cadastros. Ver lib/ficha-i18n.ts.
  const [importado, setImportado] = useState(false);
  const [numVars, setNumVars] = useState(4);
  // Variante que existe de verdade é a que tem cor escolhida no tecido. A ficha
  // desenha no mínimo 4 colunas, então sem esse filtro a cor de um aviamento
  // aparecia sob variante inexistente. Mesma regra da ficha impressa.
  const varAtiva = (i: number) => !!tec[0]?.cores?.[i];
  const [pendingSave, setPendingSave] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const autoSaveTimer = useRef<any>(null);
  const isLoaded = useRef(false);
  const saveRef = useRef<(confirmed?: boolean) => Promise<void>>();
  // Ver a trava em save(): impede que dois salvamentos se atropelem e dupliquem
  // as linhas de tecido, aviamento e tabela especial.
  const salvandoRef = useRef(false);
  // Resultado do último save — o fechamento consulta para saber se perdeu algo.
  const ultimoSaveFalhouRef = useRef(false);
  const salvarNovamenteRef = useRef(false);
  const lastCoresRef = useRef<string>("");
  const baselineRef = useRef<{ tec: any[]; avi: any[] }>({ tec: [], avi: [] });
  const { confirm, Dialog: ConfirmDialog } = useConfirm();
  const { user } = useAuth();

  const [pts, setPts] = useState<any[]>([]);
  const [grad, setGrad] = useState<any[]>([]);
  // Esquema de tamanhos da tabela de medidas do produto
  const [tabTamanhos, setTabTamanhos] = useState<string[]>([]);
  const [tabBase, setTabBase] = useState("");
  // Texto em digitação das datas de prova. O valor final é guardado em ISO
  // (provaInfo[].data), mas enquanto a data está incompleta ela não converte —
  // sem este rascunho o campo se apagaria a cada tecla.
  const [dataProvaDraft, setDataProvaDraft] = useState<Record<string, string>>({});
  const [pv, setPv] = useState<Record<string, { p1: string; p2: string; p3: string }>>({});
  const [an, setAn] = useState<Record<string, { texto: string; video: string }>>({ p1: { texto: "", video: "" }, p2: { texto: "", video: "" }, p3: { texto: "", video: "" } });
  const [provaInfo, setProvaInfo] = useState<Record<string, { data: string; status: string; link: string; fotoFrente: string; fotoLado: string; fotoCostas: string; tipo: string; videoArquivo?: string }>>({ p1: { data: "", status: "", link: "", fotoFrente: "", fotoLado: "", fotoCostas: "", tipo: "" }, p2: { data: "", status: "", link: "", fotoFrente: "", fotoLado: "", fotoCostas: "", tipo: "" }, p3: { data: "", status: "", link: "", fotoFrente: "", fotoLado: "", fotoCostas: "", tipo: "" } });
  const [custoDet, setCustoDet] = useState({ mp: "", mo: "" });
  const [obsCusto, setObsCusto] = useState("");
  const fotoProvaRef = useRef<HTMLInputElement>(null);
  const [fotoProvaTarget, setFotoProvaTarget] = useState<{ prova: "p1"|"p2"|"p3"; side: "frente"|"lado"|"costas" } | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  /* Peso médio da peça — calculado a partir do tecido + área da modelagem */
  const [areaMedia, setAreaMedia] = useState<number | null>(null);
  const [peso, setPeso] = useState<ResultadoPeso | null>(null);

  /* NCM */
  const [ncm, setNcm] = useState("");
  const [ncmJust, setNcmJust] = useState("");
  const [ncmLoading, setNcmLoading] = useState(false);

  /* Tabela especial (por produto) */
  const [tEsp, setTEsp] = useState(false);
  const [ptsEsp, setPtsEsp] = useState<any[]>([]);
  // A graduação da especial não é guardada à parte: sai da graduação atual da
  // tabela padrão, partindo das medidas base que a especial alterou.
  const gradEsp = useMemo(
    () => (tEsp ? graduacaoEspecial(grad, ptsEsp, tabTamanhos, tamanhoBaseDaTabela(tabTamanhos, tabBase)) : []),
    [tEsp, grad, ptsEsp, tabTamanhos, tabBase],
  );

  /* Clássicos: seleção de temporada */
  // Também vale para ref de outra coleção que tem ficha por temporada (ex.:
  // VERÃO 27 com temporada INVERNO 27): mostra o seletor de temporada.
  // A barra aparece em toda ficha; ref comum ganha o modo de temporadas ao
  // adicionar a primeira (viraTemporadas), sem esperar a página recarregar.
  const [viraTemporadas, setViraTemporadas] = useState(false);
  const isClassic = /cl.ssic/i.test(row.colecao || "") || temTemporadas || viraTemporadas;
  const [selectedColecao, setSelectedColecao] = useState<string | null>(null);
  // LINE e mostruário valem para a temporada aberta (ficha da coleção = "").
  const temporadaLine = temporadaChave(row?.colecao, isClassic ? selectedColecao : null);
  // Temporada mostrada no cabeçalho: a aberta no seletor; ref sem temporadas, a coleção.
  const temporadaVista = (isClassic && selectedColecao) || row?.colecao || "";
  const canceladasLine = useMemo(() => (row?.id ? coresCanceladasLine(lines, row.id, temporadaLine) : []), [lines, row?.id, temporadaLine]);
  const [colecaoOpts, setColecaoOpts] = useState<string[]>([]);
  const [newColecaoMode, setNewColecaoMode] = useState(false);
  const [colecaoCadOpts, setColecaoCadOpts] = useState<string[]>([]);
  const [editandoTemporadas, setEditandoTemporadas] = useState(false);
  const draggedTemporadaRef = useRef<string | null>(null);
  const seedTemporadaRef = useRef<any>(null);

  /* Carrega temporadas disponíveis e opções de cadastro para refs clássicas */
  useEffect(() => {
    Promise.all([fetchFichasColecoes(row.ref), fetchCadastros()]).then(([opts, cad]) => {
      setColecaoCadOpts(cad.colecao || []);
      if (!isClassic) return;
      // Mantém a temporada recém-adicionada que ainda não foi salva.
      setColecaoOpts(prev => [...opts, ...prev.filter(c => !opts.includes(c))]);
      // Aberta de um filtro de coleção: já cai na temporada filtrada.
      // Sem filtro, abre na temporada em desenvolvimento agora (VERÃO 28...).
      if (opts.length > 0 && selectedColecao === null) setSelectedColecao(opts.includes(row._temporada) ? row._temporada : temporadaAtualEm(opts) || opts[0]);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.ref, isClassic]);

  useEffect(() => {
    setFotoTeceo(null);
    fetch(`/api/teceo/foto?ref=${encodeURIComponent(row.ref)}`)
      .then(r => r.ok ? r.json() : null)
      .then(f => setFotoTeceo(f && (f.frente || f.costas) ? f : null))
      .catch(() => {});
  }, [row.ref]);

  const moverTemporada = (destino: string) => {
    const origem = draggedTemporadaRef.current;
    draggedTemporadaRef.current = null;
    if (!origem || origem === destino) return;
    setColecaoOpts(prev => {
      const semOrigem = prev.filter(c => c !== origem);
      const idx = semOrigem.indexOf(destino);
      const nova = [...semOrigem.slice(0, idx), origem, ...semOrigem.slice(idx)];
      reorderFichaColecoes(row.ref, nova);
      return nova;
    });
  };

  const excluirTemporada = async (colecao: string) => {
    if (colecaoOpts.length <= 1) return;
    const confirmed = await confirm({
      title: "Excluir temporada?",
      message: `Isso apaga tecidos, aviamentos, fotos e provas da temporada "${colecao}". Não pode ser desfeito.`,
      confirmLabel: "Excluir",
      cancelLabel: "Cancelar",
      variant: "danger",
    });
    if (!confirmed) return;
    const err = await deleteFichaColecao(row.ref, colecao);
    if (err) return;
    const restantes = colecaoOpts.filter(c => c !== colecao);
    setColecaoOpts(restantes);
    if (selectedColecao === colecao) setSelectedColecao(restantes[0] || null);
  };

  /* Temporada nova de um clássico nasce com os dados da temporada que estava
     aberta — menos o que é por variante (cores dos tecidos, pantones,
     tingimento, cor do aviamento, simulações de estampa e qtd de mostruário),
     que é justamente o que muda de uma temporada pra outra. O seed entra no
     lugar da ficha no carregamento abaixo e o auto-save grava como ficha nova,
     sem tocar na temporada de origem (o fichaId é zerado na troca). */
  const adicionarTemporada = async (nova: string) => {
    if (!isClassic) {
      const original = row.colecao || "";
      if (!original || nova === original) return;
      if (fichaId) { const err = await rotularFichaComTemporada(fichaId, original); if (err) return; }
      setColecaoOpts([original]);
      setViraTemporadas(true);
    }
    // A temporada nova nasce copiando a que está na tela — salva ou não. (A
    // carga zera tudo antes de aplicar a ficha, então sem este seed a nova
    // abriria em branco.)
    if (isDataLoaded) {
      seedTemporadaRef.current = {
        id: null,
        tecidos: tec.map((t: any) => ({ ...t, cores: [] })),
        aviamentos: avi.map((a: any) => ({ ...a, var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" })),
        pilotagem: pil, provas: pv, anotacoes: an, provaInfo, statusLiberacao: statusLib, estagio, importado,
        observacoes: obs, ncm, custoDet, obsCusto, pesoCalculo: peso,
        imagem_url: img, imagem_modelo: imgModelo, imagem_modo_medir: imgModoMedir,
        imagem_frente: imgFrente, imagem_costas: imgCostas,
        estamparia: { ...estamparia, numVariantes: numVars, simulacoes: {} },
        pantones: {}, tingimento: null,
        qtdMost: { var01: null, var02: null, var03: null, var04: null, var05: null, var06: null },
        tabelaEspecialAtiva: tEsp, pontosEspeciais: ptsEsp, gradEspecial: gradEsp,
      };
    }
    setColecaoOpts(prev => prev.includes(nova) ? prev : [...prev, nova]);
    setSelectedColecao(nova);
    setNewColecaoMode(false);
  };

  /* O Tec.01 da ficha é um espelho do tecido do SKU — a própria tabela abaixo
     avisa que "o tecido principal vem do SKU". Só que ficha_tecidos guarda o
     nome COPIADO na hora em que a ficha foi salva: trocar o tecido em
     Desenvolvimento deixava a ficha (e o PDF) mostrando o artigo antigo. O
     alinhamento é refeito na leitura, então ficha que já ficou dessincronizada
     abre certa. Cores e as demais linhas de tecido não são tocadas — cor é da
     ficha, não do SKU. */
  const espelharTecidoDoSku = (linhas: any[], tecs: any[]) => {
    if (!row.tecido) return linhas;
    const t0 = linhas[0];
    const forn = row.forn_tecido || "";
    if (t0 && t0.artigo === row.tecido && (t0.forn || "") === forn) return linhas;
    // O preço acompanha o artigo e sai do cadastro, igual ao seletor de tecido.
    const preco = t0 && t0.artigo === row.tecido
      ? t0.preco
      : Number(String(tecs.find((t: any) => t.nome === row.tecido)?.preco ?? "").replace(",", ".")) || 0;
    const principal = { artigo: row.tecido, forn, preco, cores: t0?.cores || ["", "", "", ""] };
    return t0 ? [{ ...t0, ...principal }, ...linhas.slice(1)] : [principal];
  };

  useEffect(() => {
    (async () => {
      // Para clássicos: carrega a ficha da temporada selecionada (ou null se nenhuma ainda)
      const fichaColecao = isClassic ? selectedColecao : null;
      // Edição da temporada anterior ainda esperando o auto-save: grava agora,
      // enquanto a tela e colecaoCarregada ainda são dela. Antes o timer
      // disparava no meio da troca e gravava na temporada errada.
      if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; saveRef.current?.(true); }
      const carga = ++cargaRef.current;
      setColecaoCarregada(undefined);
      setFichaId(null);
      setClonadaDe("");
      // Trocar de temporada não pode herdar a marcação da anterior: quem tem
      // ficha salva (ou seed) recebe o valor certo mais abaixo.
      setImportado(false);
      let carregado;
      try {
        carregado = await Promise.all([fetchFicha(row.ref, fichaColecao), fetchCadastros(), fetchAviamentos(), fetchTecidos(), fetchVarianteCompras(), fetchTabelasMedidas()]);
      } catch (e: any) {
        // Leitura falhou (rede ruim, timeout): abrir em branco deixaria o
        // auto-save gravar o vazio por cima da ficha real. colecaoCarregada
        // fica undefined, o que já bloqueia o save — e a ficha fecha.
        if (carga !== cargaRef.current) return;
        alert(`Não foi possível carregar a ficha ${row.ref}${fichaColecao ? ` (${fichaColecao})` : ""}.\n\n${e?.message || e}\n\nNada foi alterado. Confira a internet e abra de novo.`);
        onClose();
        return;
      }
      const [fichaSalva, cadastros, aviCad, tecs, vcAll, tabs] = carregado;
      // A ficha abre sem temporada e logo pula pra temporada certa: se a
      // primeira leitura chegar por último, mostraria (e gravaria) a outra.
      if (carga !== cargaRef.current) return;
      // Temporada recém-adicionada ainda não tem ficha salva: usa a cópia da
      // temporada anterior montada em adicionarTemporada.
      const seed = seedTemporadaRef.current;
      seedTemporadaRef.current = null;
      const ficha = fichaSalva || seed;
      setVcCompras(vcAll);
      setCorOpts(cadastros.cor || []);
      setTingimentoOpts(cadastros.tingimento || []);
      setAvCad(aviCad);
      setTecCad(tecs);
      const mkAvi = (cod: string) => { const c = aviCad.find((x: any) => x.cod === cod); return c ? { item: c.nome, cod: c.cod, qtd: 1, valor: c.preco, local: c.localizacao_padrao || "", var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" } : null; };
      // Fixos no topo (EMBALAGEM, COMPOSIÇÃO, AD0001), depois os salvos e os
      // automáticos da grade×linha que faltarem — regras em lib/etiquetas-tamanho.
      const aviBase = montarAviamentosDaFicha<any>(ficha?.aviamentos || [], row.grade, row.linha, cod => mkAvi(cod) || (cod === "AD0001" ? DEFAULT_AVI[0] : null));
      const aviComputed = aviBase.map((a: any) => {
        const cat = aviCad.find((c: any) => c.cod === a.cod);
        const cores = cat?.cores_disponiveis || [];
        const autoColor = cores.length === 1 ? cores[0] : "";
        const varPatch: Record<string, string> = {};
        if (autoColor) (["var01","var02","var03","var04","var05","var06"] as const).forEach(k => { if (!a[k]) varPatch[k] = autoColor; });
        return { ...a, ...varPatch, imagem: cat?.imagem || "", imagens_cores: cat?.imagens_cores || {}, cores_disponiveis: cores, fornecedor: cat?.fornecedor || "", codigo_fornecedor: cat?.codigo_fornecedor || "" };
      });
      setAvi(aviComputed);
      let tecComputed: any[] = [];
      // Carrega imagem do modo de medir e a área média da tabela de medidas.
      //
      // A tabela é a fonte preferida: o diagrama é da modelagem, então vale
      // para toda ficha que usa aquela tabela. Só quando ela não tem diagrama
      // entra o que foi anexado nesta ficha — sem esse fallback, uma imagem
      // posta direto na ficha sumia ao reabrir, porque o valor salvo nunca
      // era lido de volta.
      let modoMedirTabela = "";
      if (row.tab_medidas && tabs) {
        const t = tabs.find((t: any) => t.nome === row.tab_medidas);
        setAreaMedia((t as any)?.area_media ?? null);
        modoMedirTabela = (t as any)?.imagem_modo_medir || "";
      }
      setImgModoMedir(modoMedirTabela || ficha?.imagem_modo_medir || null);
      // Tudo volta ao "em branco" antes de aplicar a ficha: os campos abaixo só
      // são preenchidos quando vêm na ficha, e trocando de temporada o que a
      // anterior tinha (tabela especial, NCM, custo, peso, pilotagem, imagens…)
      // ficava na tela — e o auto-save gravava na temporada nova.
      setImg(null); setImgModelo(null); setImgFrente(null); setImgCostas(null);
      setPil(pilotagemPadrao()); setObs(""); setPv({}); setAn(anotacoesVazias());
      setEstamparia(estampariaPadrao()); setNumVars(4);
      setVarCodigos(porVariante("")); setVarTingimento(porVariante("")); setQtdMost(porVariante<number | null>(null));
      setStatusLib(""); setEstagio(""); setProvaInfo(provaInfoVazia());
      setCustoDet({ mp: "", mo: "" }); setObsCusto(""); setPeso(null); setNcm(""); setNcmJust("");
      setTEsp(false); setPtsEsp([]);
      if (ficha) {
        setFichaId(ficha.id); setClonadaDe(ficha.clonadaDe || ""); setImg(ficha.imagem_url); setImgModelo(ficha.imagem_modelo);
        setImgFrente(ficha.imagem_frente || null); setImgCostas(ficha.imagem_costas || null);
        tecComputed = espelharTecidoDoSku(ficha.tecidos || [], tecs);
        // Pantone dos tecidos 2, 3…: o do tecido 1 continua em pantones.var01…
        // (fichas antigas), os demais ficam em pantones.porTecido[i].
        const ptTec = ficha.pantones?.porTecido;
        if (Array.isArray(ptTec)) tecComputed = tecComputed.map((t: any, i: number) => i > 0 && ptTec[i] ? { ...t, pantones: ptTec[i] } : t);
        setTec(tecComputed);
        if (ficha.pilotagem?.length) setPil(ficha.pilotagem);
        setObs(ficha.observacoes || "");
        if (ficha.provas) setPv(ficha.provas);
        // Prova, anotação, liberação e estágio partem do vazio, não do que está
        // na tela: trocando de temporada, o que a outra tinha e esta não tem
        // continuava aparecendo aqui — e o auto-save gravava nesta temporada.
        setAn({ ...anotacoesVazias(), ...(ficha.anotacoes || {}) });
        if (ficha.estamparia) { const padrao = estampariaPadrao(); setEstamparia({ ...padrao, ...ficha.estamparia, artes: ficha.estamparia.artes?.length ? ficha.estamparia.artes : padrao.artes, simulacoes: ficha.estamparia.simulacoes || padrao.simulacoes }); if (ficha.estamparia.numVariantes) setNumVars(Math.max(4, ficha.estamparia.numVariantes)); }
        if (ficha.pantones) setVarCodigos({ var01: ficha.pantones.var01 || "", var02: ficha.pantones.var02 || "", var03: ficha.pantones.var03 || "", var04: ficha.pantones.var04 || "", var05: ficha.pantones.var05 || "", var06: ficha.pantones.var06 || "" });
        if (ficha.tingimento) setVarTingimento({ ...porVariante(""), ...ficha.tingimento });
        if (ficha.qtdMost) setQtdMost({ ...porVariante<number | null>(null), ...ficha.qtdMost });
        setStatusLib(ficha.statusLiberacao || "");
        setEstagio(ficha.estagio || "");
        setImportado(!!ficha.importado);
        {
          const migrated = Object.fromEntries(Object.entries(ficha.provaInfo || {}).map(([k, v]: [string, any]) => [k, { data: v.data || "", status: v.status || "", link: v.link || "", fotoFrente: v.fotoFrente || v.foto || "", fotoLado: v.fotoLado || "", fotoCostas: v.fotoCostas || "", tipo: v.tipo || "", videoArquivo: v.videoArquivo || "" }]));
          setProvaInfo({ ...provaInfoVazia(), ...migrated });
        }
        if (ficha.custoDet) setCustoDet(ficha.custoDet);
        if (ficha.obsCusto) setObsCusto(ficha.obsCusto);
        if (ficha.pesoCalculo) setPeso(ficha.pesoCalculo);
        if (ficha.ncm) setNcm(ficha.ncm);
        if (ficha.tabelaEspecialAtiva) { setTEsp(true); setPtsEsp(ficha.pontosEspeciais || []); }
      }
      /* Se não há ficha, cria linha inicial de tecido */
      if (!ficha) {
        tecComputed = espelharTecidoDoSku([{ artigo: "", forn: "", preco: 0, cores: ["", "", "", ""] }], tecs);
        setTec(tecComputed);
      }
      baselineRef.current = { tec: tecComputed, avi: aviComputed };
      setColecaoCarregada(fichaColecao);
      if (row.tab_medidas) {
        const [p, g] = await Promise.all([
          fetchPontosByTabelaNome(row.tab_medidas),
          fetchGraduacoesByTabelaNome(row.tab_medidas),
        ]);
        if (carga !== cargaRef.current) return;
        setPts(p);
        setGrad(g.linhas);
        setTabTamanhos(g.tamanhos);
        setTabBase(g.base);
        // Especial ativa mas sem linhas gravadas (fichas em que o save falhou
        // antes desta correção): parte de uma cópia da base em vez de vazia.
        if (ficha?.tabelaEspecialAtiva && !ficha.pontosEspeciais?.length) setPtsEsp(p.map((pt: any) => ({ ...pt })));
        if (!ficha?.provas) { const init: any = {}; p.forEach((pt: any) => { init[pt.cod] = { p1: "", p2: "", p3: "" }; }); setPv(init); }
      }
      setIsDataLoaded(true);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.ref, row.tab_medidas, selectedColecao, isClassic]);

  /* O tecido do SKU pode mudar com a ficha aberta — outro usuário editando
     Desenvolvimento chega aqui pelo realtime. O Tec.01 acompanha sem recarregar
     a ficha inteira, que descartaria o que está sendo digitado. O baseline anda
     junto: a troca já gerou alerta em Desenvolvimento, não vale gerar de novo
     como se a ficha tivesse sido alterada aqui. */
  useEffect(() => {
    if (!isDataLoaded) return;
    const proximo = espelharTecidoDoSku(tec, tecCad);
    if (proximo === tec) return;
    baselineRef.current = { ...baselineRef.current, tec: proximo };
    setTec(proximo);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.tecido, row.forn_tecido, isDataLoaded, tecCad, tec]);

  // Só apaga o arquivo se nenhuma outra temporada do clássico ainda usar ele.
  const apagarImagem = async (url: string) => {
    if (await imagemUsadaEmOutraFicha(row.ref, fichaId, url)) return;
    await deleteImage(url);
  };
  const hi = async (e: any, fd: string, s: (u: string) => void, prevValue?: string | null) => { const file = e.target.files?.[0]; if (!file) return; setUp(true); const url = await uploadImage(file, `${row.ref}/${fd}`); if (url) { s(url); if (fichaId) await saveFichaImagem(fichaId, fd, url); if (prevValue) await apagarImagem(prevValue); } setUp(false); };
  const hiDrop = async (e: React.DragEvent, fd: string, s: (u: string) => void, prevValue?: string | null) => { e.preventDefault(); setDragOver(null); const file = e.dataTransfer.files[0]; if (!file || !file.type.startsWith("image/")) return; setUp(true); const url = await uploadImage(file, `${row.ref}/${fd}`); if (url) { s(url); if (fichaId) await saveFichaImagem(fichaId, fd, url); if (prevValue) await apagarImagem(prevValue); } setUp(false); };
  const deleteImg = async () => { if (img) await apagarImagem(img); setImg(null); if (fichaId) await saveFichaImagem(fichaId, "imagem_url", ""); };
  const deleteImgModelo = async () => { if (imgModelo) await apagarImagem(imgModelo); setImgModelo(null); if (fichaId) await saveFichaImagem(fichaId, "imagem_modelo", ""); };
  const deleteImgModoMedir = async () => { if (imgModoMedir) await apagarImagem(imgModoMedir); setImgModoMedir(null); if (fichaId) await saveFichaImagem(fichaId, "imagem_modo_medir", ""); };
  // Vídeo da prova. Antes de subir é reduzido no próprio aparelho
  // (lib/video-compress.ts: 1280 px, ~2 Mbps) — o vídeo do iPhone tem
  // centenas de MB e levava minutos, ou passava do limite de 50 MB do Storage.
  // Sobe direto para o Storage com progresso; a ficha guarda só a URL, então o
  // auto-save nunca reenvia o vídeo e abrir a ficha não baixa nada.
  //
  // Fica em campo próprio (videoArquivo), separado do "Link vídeo..." colado à
  // mão: uma prova pode ter o vídeo gravado aqui E um link do Drive, e um não
  // deve apagar o outro. Como provaInfo é JSON na coluna prova_info, o campo
  // novo não precisa de migration.
  const uploadVideoProva = async (file: File, prova: "p1"|"p2"|"p3") => {
    if (file.type && !file.type.startsWith("video/")) { alert("Escolha um arquivo de vídeo."); return; }
    setVideoEnvio({ prova, fase: "reduzindo", p: 0 });
    try {
      const { comprimirVideo } = await import("@/lib/video-compress");
      const reduzido = await comprimirVideo(file, p => setVideoEnvio({ prova, fase: "reduzindo", p }));
      const enviar = reduzido || file;
      const mb = enviar.size / 1048576;
      if (mb > 50) {
        alert(`O vídeo tem ${mb.toFixed(0)} MB e o limite é 50 MB. Grave um vídeo mais curto.`);
        return;
      }
      setVideoEnvio({ prova, fase: "enviando", p: 0 });
      const url = await uploadArquivoComProgresso(enviar, `${row.ref}/prova_${prova}_video`, p => setVideoEnvio({ prova, fase: "enviando", p }));
      if (url) setProvaInfo(prev => ({ ...prev, [prova]: { ...prev[prova], videoArquivo: url } }));
      else alert("Não foi possível enviar o vídeo. Tente de novo.");
    } finally {
      setVideoEnvio(null);
    }
  };
  const handleVideoProva = async (e: any) => {
    const file = e.target.files?.[0];
    if (file && videoProvaTarget) await uploadVideoProva(file, videoProvaTarget);
    setVideoProvaTarget(null);
    if (videoProvaRef.current) videoProvaRef.current.value = "";
    if (videoProvaArquivoRef.current) videoProvaArquivoRef.current.value = "";
  };

  const uploadFotoProva = async (file: File, prova: "p1"|"p2"|"p3", side: "frente"|"lado"|"costas") => {
    if (!file.type.startsWith("image/")) return;
    setUp(true);
    const field = side === "frente" ? "fotoFrente" : side === "lado" ? "fotoLado" : "fotoCostas";
    const url = await uploadImage(file, `${row.ref}/prova_${prova}_${side}`);
    if (url) setProvaInfo(prev => ({ ...prev, [prova]: { ...prev[prova], [field]: url } }));
    setUp(false);
  };
  const handleFotoProva = async (e: any) => {
    const file = e.target.files?.[0];
    if (!file || !fotoProvaTarget) return;
    await uploadFotoProva(file, fotoProvaTarget.prova, fotoProvaTarget.side);
    if (fotoProvaRef.current) fotoProvaRef.current.value = "";
  };
  const handleDropProva = async (e: React.DragEvent, prova: "p1"|"p2"|"p3", side: "frente"|"lado"|"costas") => {
    e.preventDefault();
    setDragOver(null);
    const file = e.dataTransfer.files[0];
    if (file) await uploadFotoProva(file, prova, side);
  };

  // Tipo da prova mais avançada que já foi classificada (p3 → p2 → p1). É ele
  // que diz O QUE está sendo liberado.
  const tipoProvaVigente = () => {
    for (const pk of ["p3", "p2", "p1"] as const) {
      const t = String(provaInfo?.[pk]?.tipo || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
      if (t) return t;
    }
    return "";
  };

  /**
   * O status do SKU depende do TIPO da prova, não só do status da liberação.
   *
   * Antes, aprovar qualquer prova mandava o SKU para "PRODUÇÃO LIBERADA" — e a
   * ficha saía verde de produção mesmo quando o que se estava liberando era o
   * mostruário, pulando a etapa amarela inteira.
   *
   * Reprovar uma prova de mostruário também não pode virar "REPILOTANDO
   * PRODUÇÃO": a peça sequer chegou à produção. Nesse caso não se mexe no
   * status, e quem decide o próximo passo é a pessoa.
   */
  const autoStatusFor = (lib: string): string | null => {
    // Cancelado é final: a referência pode ter sido liberada ou mandada
    // repilotar e só depois cancelada. A liberação continua gravada na ficha, e
    // sem isto abrir a ficha (o auto-save roda na abertura) "descancelava" o
    // SKU de volta para produção liberada / repilotando.
    if (String(row.status || "").toUpperCase().includes("CANCELADO")) return null;
    // O estágio escolhido à mão manda. Só quando ninguém escolheu é que se
    // volta a deduzir pelo tipo da prova — que é palpite, não declaração.
    const escolhido = String(estagio || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
    const mostruario = escolhido ? escolhido === "MOSTRUARIO" : tipoProvaVigente() === "MOSTRUARIO";
    if (escolhido === "DESENVOLVIMENTO") return null; // ainda não libera nada
    if (lib === "REPROVADO") return mostruario ? null : "REPILOTANDO PRODUÇÃO";
    if (lib === "APROVADO" || lib === "APROVADO COM RESTRIÇÃO")
      return mostruario ? STATUS_ESTILO.MOSTARIO_LIBERADO : "PRODUÇÃO LIBERADA";
    return null;
  };

  // Compara o estado atual de tecidos/aviamentos com o baseline — que agora é
  // o da ABERTURA da ficha, não o do último save — e devolve uma diferença por
  // campo alterado, só quando o SKU já está liberado/repilotando.
  //
  // O baseline não anda mais a cada save de propósito: o auto-save roda 1,5s
  // depois de cada tecla parada, e comparar contra ele fazia uma sessão de
  // edição virar uma rajada de alertas (14 num minuto só, no pior caso real).
  // Comparando contra a abertura, ida e volta se cancela: quem digita um
  // código errado e corrige não avisa ninguém de nada.
  const coletarAlteracoes = (): NovoAlerta[] => {
    if (!user || !STATUS_ALERTA.includes(row.status)) return [];
    const baseline = baselineRef.current;
    const alertas: { categoria: "COR" | "TECIDO" | "AVIAMENTO"; campo: string; de: string; para: string }[] = [];

    const maxTec = Math.max(baseline.tec.length, tec.length);
    for (let i = 0; i < maxTec; i++) {
      const before = baseline.tec[i], after = tec[i];
      if (!before || !after) continue; // linha adicionada/removida — fora do escopo v1
      const label = after.artigo || before.artigo || `#${i + 1}`;
      if ((before.artigo || "") !== (after.artigo || "")) alertas.push({ categoria: "TECIDO", campo: `Tecido ${label} — artigo`, de: before.artigo || "", para: after.artigo || "" });
      if ((before.local || "") !== (after.local || "")) alertas.push({ categoria: "TECIDO", campo: `Tecido ${label} — localização`, de: before.local || "", para: after.local || "" });
      if ((before.forn || "") !== (after.forn || "")) alertas.push({ categoria: "TECIDO", campo: `Tecido ${label} — fornecedor`, de: before.forn || "", para: after.forn || "" });
      if (Number(before.preco || 0) !== Number(after.preco || 0)) alertas.push({ categoria: "TECIDO", campo: `Tecido ${label} — preço`, de: String(before.preco ?? ""), para: String(after.preco ?? "") });
      const coresAntes = (before.cores || []).filter(Boolean).join(", ");
      const coresDepois = (after.cores || []).filter(Boolean).join(", ");
      if (coresAntes !== coresDepois) alertas.push({ categoria: "COR", campo: `Cores — tecido ${label}`, de: coresAntes, para: coresDepois });
    }

    const maxAvi = Math.max(baseline.avi.length, avi.length);
    for (let i = 0; i < maxAvi; i++) {
      const before = baseline.avi[i], after = avi[i];
      if (!before || !after) continue;
      const label = after.item || before.item || `#${i + 1}`;
      if ((before.cod || "") !== (after.cod || "")) alertas.push({ categoria: "AVIAMENTO", campo: `Aviamento ${label} — código`, de: before.cod || "", para: after.cod || "" });
      if (Number(before.qtd ?? 1) !== Number(after.qtd ?? 1)) alertas.push({ categoria: "AVIAMENTO", campo: `Aviamento ${label} — quantidade`, de: String(before.qtd ?? ""), para: String(after.qtd ?? "") });
      if ((before.local || "") !== (after.local || "")) alertas.push({ categoria: "AVIAMENTO", campo: `Aviamento ${label} — localização`, de: before.local || "", para: after.local || "" });
    }

    return alertas.map(a => ({
      produtoRef: row.ref,
      categoria: a.categoria,
      campo: a.campo,
      valorAnterior: a.de,
      valorNovo: a.para,
      statusProduto: row.status,
      alteradoPorNome: nomeUsuario(user),
      alteradoPorUserId: user.id,
    }));
  };

  // Alertas que não saem da comparação de tecido/aviamento (hoje, a troca
  // automática de status) e que esperam o fim da edição para ir junto.
  const pendentesRef = useRef<NovoAlerta[]>([]);

  // Fecha a sessão de edição: tudo que mudou desde que a ficha abriu vira UM
  // aviso, com a mesma marca de grupo, e a tela de quem recebe mostra um popup
  // só listando as alterações.
  //
  // Sai no fechamento da ficha, e não a cada save, porque é aí que a edição
  // terminou — o estado avisado é o final, não um passo intermediário. Em
  // troca, fechar o navegador com a ficha aberta não avisa ninguém; o save dos
  // dados já aconteceu, só o aviso se perde.
  const enviarAlertasDaSessao = async () => {
    const alertas = [...pendentesRef.current, ...coletarAlteracoes()];
    pendentesRef.current = [];
    if (!alertas.length) return;
    baselineRef.current = { tec, avi };
    const grupoId = novoGrupoAlerta();
    await criarAlertas(alertas.map(a => ({ ...a, grupoId })));
  };

  const save = async (confirmed = false) => {
    // Aberta só para consulta (aba Preços): nada é gravado, nem o auto-save.
    if (somenteLeitura) return;
    // Ficha carregando (abrindo ou trocando de temporada): a tela ainda tem os
    // dados da temporada anterior, ou os vazios iniciais — gravar agora
    // sobrescreveria a ficha com eles.
    if (colecaoCarregada === undefined) return;
    const carga = cargaRef.current;
    const autoStatus = autoStatusFor(statusLib);
    // Se vai mudar o status do produto automaticamente, pedir confirmação (só no save manual)
    if (autoStatus && autoStatus !== row.status && !confirmed) {
      setPendingSave(true);
      return;
    }
    // Trava contra gravações sobrepostas.
    //
    // O upsertFicha grava tecidos, aviamentos e a tabela especial apagando e
    // reinserindo. Duas execuções ao mesmo tempo viram "apaga A, apaga B,
    // insere A, insere B" — e as linhas DOBRAM a cada rodada. Como o auto-save
    // dispara a cada 1,5s e um salvamento faz várias idas ao servidor, a
    // sobreposição era o caso comum, não a exceção.
    //
    // Foi assim que a ficha da 22040058 acumulou 1.000 pontos de medida: os
    // mesmos 12 repetidos 83 vezes, um crescimento exponencial a cada save.
    //
    // Se chegar um pedido durante uma gravação, ele não é descartado: fica
    // marcado e roda uma vez ao final, para não perder a última edição.
    if (salvandoRef.current) { salvarNovamenteRef.current = true; return; }
    salvandoRef.current = true;

    setSaving(true);
    setPendingSave(false);
    setAutoSaveStatus("saving");
    try {
      const fichaData = { id: fichaId, tecidos: tec, aviamentos: avi, pilotagem: pil, observacoes: obs, imagem_url: img, imagem_modelo: imgModelo, imagem_modo_medir: imgModoMedir, imagem_frente: imgFrente, imagem_costas: imgCostas, provas: pv, anotacoes: an, pantones: { ...varCodigos, porTecido: tec.map((t: any, i: number) => i === 0 ? {} : (t.pantones || {})) }, tingimento: varTingimento, qtdMost, statusLiberacao: statusLib, estagio, importado, ncm, estamparia: { ...estamparia, numVariantes: numVars }, provaInfo, custoDet, obsCusto, pesoCalculo: peso, tabelaEspecialAtiva: tEsp, pontosEspeciais: tEsp ? ptsEsp : undefined, gradEspecial: tEsp ? gradEsp : undefined };
      const newId = await upsertFicha(row.ref, fichaData, colecaoCarregada);
      if (!newId) throw new Error("Falha ao salvar a ficha técnica.");
      // Save da temporada anterior que terminou depois da troca: o id é dela.
      if (carga === cargaRef.current) setFichaId(newId);
      // O aviso não sai daqui: o save roda a cada 1,5s de digitação, e avisar
      // no save era o que enchia a tela de todo mundo. Sai no fechamento da
      // ficha, por enviarAlertasDaSessao().
      //
      // Só mexe no status (e só avisa) se ele realmente muda. Sem isso, abrir a
      // ficha já disparava o auto-save e gerava um alerta "X → X" para todo
      // mundo, mesmo sem ninguém ter alterado nada.
      if (autoStatus && autoStatus !== row.status) {
        if (user && STATUS_ALERTA.includes(row.status)) {
          pendentesRef.current.push({
            produtoRef: row.ref, categoria: "STATUS", campo: "Status atual",
            valorAnterior: row.status, valorNovo: autoStatus, statusProduto: row.status,
            alteradoPorNome: nomeUsuario(user), alteradoPorUserId: user.id,
          });
        }
        await updateProdutoField(row.id, "status", autoStatus);
        // Desde que o autoStatusFor passou a olhar o tipo da prova, a ficha
        // TAMBÉM libera mostruário — então o Controle de Fluxo precisa
        // acompanhar daqui, como já acompanha de Desenvolvimento.
        if (autoStatus === STATUS_ESTILO.MOSTARIO_LIBERADO) await aplicarMostruarioLiberadoNoFluxo(row.ref);
      }
      // Variantes só derivam das cores dos tecidos — evita recarregar a lista
      // inteira de variantes do sistema a cada auto-save (a cada 1.5s de edição)
      // quando o que mudou foi só, por exemplo, uma observação ou o NCM.
      const coresSignature = JSON.stringify(tec.map((t: any) => t.cores || []));
      const variantesChanged = coresSignature !== lastCoresRef.current;
      lastCoresRef.current = coresSignature;
      onSave({ ...row, ...(autoStatus ? { status: autoStatus } : {}), ficha: { ...fichaData, id: newId || fichaId } }, variantesChanged);
      ultimoSaveFalhouRef.current = false;
      setAutoSaveStatus("saved");
      setTimeout(() => setAutoSaveStatus("idle"), 3500);
    } catch {
      ultimoSaveFalhouRef.current = true;
      setAutoSaveStatus("error");
      setTimeout(() => setAutoSaveStatus("idle"), 3000);
    }
    setSaving(false);
    salvandoRef.current = false;
    if (salvarNovamenteRef.current) { salvarNovamenteRef.current = false; saveRef.current?.(true); }
  };

  // Mantém saveRef sempre atualizado (evita closures stale no auto-save)
  saveRef.current = save;

  // Habilita auto-save 3s após o mount e salva o estado atual (captura edições feitas durante o carregamento)
  useEffect(() => {
    const t = setTimeout(() => {
      isLoaded.current = true;
      saveRef.current?.(true);
    }, 3000);
    return () => { clearTimeout(t); isLoaded.current = false; };
  }, []);

  // Auto-save: debounce de 1.5s após qualquer alteração
  useEffect(() => {
    if (!isLoaded.current) return;
    setAutoSaveStatus("pending");
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      autoSaveTimer.current = null;
      saveRef.current?.(true);
    }, 1500);
    return () => { if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // ptsEsp entra aqui: sem ele, editar a tabela especial não disparava o
  // save. gradEsp não — é derivado de ptsEsp e da tabela padrão.
  }, [tec, avi, pil, obs, pv, an, provaInfo, estamparia, varCodigos, varTingimento, qtdMost, statusLib, estagio, importado, ncm, numVars, custoDet, obsCusto, peso, tEsp, ptsEsp, img, imgModelo, imgModoMedir, imgFrente, imgCostas]);

  // Tecidos da ficha (o do SKU e os da tabela de cores) que têm a ficha técnica
  // em PDF no Cadastros › Tecidos — só esses viram opção no Exportar.
  const tecidosComFicha = Array.from(new Set([row.tecido, ...tec.map((t: any) => t.artigo)]
    .map(n => String(n || "").trim()).filter(Boolean)))
    .map(nome => ({ nome, url: tecCad.find((t: any) => t.nome === nome)?.ficha_pdf || "" }))
    .filter(t => t.url);

  const exportPDF = () => { setShowExportDlg(true); };
  const doExport = async () => {
    const escolhidos = tecidosComFicha.filter(t => exportTecFichas.includes(t.nome));
    let paginasTec: { nome: string; paginas: string[] }[] = [];
    if (escolhidos.length) {
      setPreparandoPdf(true);
      const falhas: string[] = [];
      for (const t of escolhidos) {
        try { paginasTec.push({ nome: t.nome, paginas: await pdfEmImagens(t.url) }); }
        catch (e) { console.error("ficha do tecido:", t.nome, e); falhas.push(t.nome); }
      }
      setPreparandoPdf(false);
      if (falhas.length) alert(`Não foi possível abrir a ficha técnica de: ${falhas.join(", ")}. O PDF sai sem ela.`);
    }
    setFichasTecido(paginasTec);
    setShowExportDlg(false);
    setShowPrint(true);
    document.body.classList.add("printing-pdf");
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();
    const pdfName = `${row.ref} - ${dd}-${mm}-${yyyy}`;
    const prevTitle = document.title;
    const onBefore = () => { document.title = pdfName; };
    const onAfter = () => {
      document.title = prevTitle;
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
      setTimeout(() => { setShowPrint(false); setFichasTecido([]); document.body.classList.remove("printing-pdf"); }, 300);
    };
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    document.title = pdfName;
    // Cada página de ficha de tecido é uma imagem grande a decodificar.
    const nPagTec = paginasTec.reduce((s, t) => s + t.paginas.length, 0);
    setTimeout(() => { window.print(); }, 300 + nPagTec * 150);
  };

  // Rótulos da ficha: em inglês quando ela é de fornecedor importado.
  const tr = criarTradutor(importado);

  const compOf = (nome: string) => tecCad.find((t: any) => t.nome === nome)?.comp || "";
  // Foto do tecido vem do cadastro (Cadastros › Tecidos), não da ficha
  const imgTecOf = (nome: string) => tecCad.find((t: any) => t.nome === nome)?.imagem || "";

  // Peso = área da modelagem × gramatura do tecido × encolhimento × margem.
  // Usa o 1º tecido da ficha (o principal); se a ficha não tem tecido, cai no
  // tecido do produto.
  const nomeTecidoPeso = tec[0]?.artigo || row.tecido || "";
  const calcularPeso = () => {
    const t = (tecCad || []).find((x: any) => x.nome === nomeTecidoPeso);
    setPeso(calcularPesoPeca(areaMedia, t));
  };

  const gerarNcm = () => {
    setNcmLoading(true);
    try {
      const result = classificarNCM({
        grupo: row.grupo || "",
        subgrupo: row.subgrupo || "",
        categoria: row.categoria || "",
        tecido: row.tecido || "",
        composicao: row.composicao || compOf(row.tecido),
        descricao: row.desc || "",
      });
      setNcm(result.ncm);
      setNcmJust(result.justificativa);
    } catch {
      setNcmJust("Erro ao classificar NCM.");
    }
    setNcmLoading(false);
  };

  const avT = custoAviamentosPorPeca(avi, row.grade, row.linha);
  const utc = (ti: number, ci: number, v: string) => setTec(p => p.map((t: any, i: number) => { if (i !== ti) return t; const c = [...(t.cores || [])]; while (c.length < 6) c.push(""); c[ci] = v; return { ...t, cores: c }; }));
  const ua = (i: number, k: string, v: any) => setAvi(p => p.map((a, j) => j === i ? { ...a, [k]: v } : a));
  const ra = (i: number) => setAvi(p => p.filter((_, j) => j !== i));
  const aa = (a: any) => {
    const cores = a.cores_disponiveis || [];
    const autoColor = cores.length === 1 ? cores[0] : "";
    const activeCount = tec[0]?.cores?.filter(Boolean).length || numVars;
    const vf: Record<string,string> = {};
    if (autoColor) (["var01","var02","var03","var04","var05","var06"] as const).slice(0, activeCount).forEach(k => vf[k] = autoColor);
    setAvi(p => [...p, { item: a.nome, cod: a.cod, qtd: 1, valor: a.preco, local: a.localizacao_padrao || "", imagem: a.imagem || "", imagens_cores: a.imagens_cores || {}, cores_disponiveis: cores, fornecedor: a.fornecedor || "", codigo_fornecedor: a.codigo_fornecedor || "", var01: vf.var01||"", var02: vf.var02||"", var03: vf.var03||"", var04: vf.var04||"", var05: vf.var05||"", var06: vf.var06||"" }]);
    setSap(false); setAsq("");
  };
  const fa = asq ? avCad.filter((a: any) => (a.cod + a.nome).toLowerCase().includes(asq.toLowerCase())) : avCad;

  // Tecidos filtrados pela busca do seletor. Sem busca a lista é limitada:
  // são mais de mil tecidos e renderizar tudo trava a ficha no celular.
  const TEC_LIMITE = 60;
  const ftAll = tsq
    ? tecCad.filter((t: any) => `${t.nome} ${t.forn || ""} ${t.comp || ""}`.toLowerCase().includes(tsq.toLowerCase()))
    : tecCad;
  const ft = ftAll.slice(0, TEC_LIMITE);
  // Escolhe o tecido de uma linha da tabela e puxa fornecedor e preço do cadastro.
  const pickTec = (i: number, c: any) => {
    const preco = Number(String(c.preco ?? "").replace(",", ".")) || 0;
    setTec(p => p.map((t: any, j: number) => j === i ? { ...t, artigo: c.nome, forn: c.forn || "", preco } : t));
    setTecPick(null); setTsq("");
  };
  // tamNum (e não parseFloat) porque medida e tabela vêm com vírgula decimal
  // ("2,5"): parseFloat pararia na vírgula e compararia contra 2.
  const gd = (t: string, m: string) => { if (!m) return ""; const a = tamNum(t), b = tamNum(m); if (isNaN(a) || isNaN(b)) return ""; const d = b - a; return d === 0 ? "0" : d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1); };
  const gc = (t: string, m: string) => { if (!m) return ""; const d = tamNum(m) - tamNum(t); if (isNaN(d)) return ""; return d === 0 ? "text-[var(--system-green)]" : "font-bold text-red-600 bg-yellow-100"; };
  // Enter/Tab na tabela de medidas vai pro campo abaixo (mesma coluna, próxima
  // linha) em vez do próximo campo à direita — mais rápido pra digitar medida
  // por medida descendo a lista de pontos.
  const focusCampoAbaixo = (e: React.KeyboardEvent, idAbaixo: string) => {
    if (e.key !== "Enter" && e.key !== "Tab") return;
    const next = document.getElementById(idAbaixo) as HTMLInputElement | null;
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.select();
  };
  const tm = row.tab_medidas || "";
  const hasEstamparia = (estamparia?.tecnicas || []).length > 0 || (estamparia?.artes || []).some((a: any) => a.imagem || a.imagemLocal || a.largura || a.localizacao);

  /* ── Estamparia helpers ── */
  // Por ÍNDICE, não pela posição: a posição virou escolha do usuário (frente,
  // costas, lateral, tagless) e pode repetir — pela posição, editar uma arte
  // acabaria alterando a outra.
  const updArte = (i: number, field: string, value: string) => setEstamparia((prev: any) => ({ ...prev, artes: (prev.artes || []).map((a: any, j: number) => j === i ? { ...a, [field]: value } : a) }));
  const POSICOES_ARTE = ["FRENTE", "COSTAS", "LATERAL", "TAGLESS"];
  // Blocos extras de arte/localização. Cada arte ganha um id estável para o
  // caminho da imagem no Storage: sem ele, remover um bloco desloca os índices
  // e o upload seguinte sobrescreveria o arquivo de outro bloco. Artes antigas
  // recebem o próprio índice original como id, mantendo o caminho que já usam.
  const addArte = () => setEstamparia((prev: any) => ({ ...prev, artes: [...(prev.artes || []).map((a: any, j: number) => ({ ...a, id: a.id ?? String(j) })), { id: `x${Date.now().toString(36)}`, extra: true, posicao: "EXTRA", tituloLocal: "", imagemLocal: "", localizacao: "" }] }));
  // Bloco extra (manual de medidas, observações…): só título livre, uma imagem e
  // o texto. Blocos adicionados antes disso que só usaram a parte de baixo
  // (sem arte nem largura) também passam a ser mostrados como extra.
  const isArteExtra = (a: any) => !!a?.extra || (String(a?.id || "").startsWith("x") && !a?.imagem && !a?.largura);
  const removeArte = async (i: number) => {
    const a = estamparia.artes?.[i]; if (!a) return;
    if ((a.imagem || a.imagemLocal) && !(await confirm({ title: "Remover este bloco?", message: "As imagens dele também serão apagadas.", confirmLabel: "Remover", cancelLabel: "Cancelar", variant: "danger" }))) return;
    if (a.imagem) await deleteImage(a.imagem);
    if (a.imagemLocal) await deleteImage(a.imagemLocal);
    setEstamparia((prev: any) => ({ ...prev, artes: (prev.artes || []).map((x: any, j: number) => ({ ...x, id: x.id ?? String(j) })).filter((_: any, j: number) => j !== i) }));
  };
  const TIPOS_EST = ["ESTAMPARIA", "BORDADO", "APLIQUE", "LAVANDERIA"];
  const tipoEst = String(estamparia?.tipo || "ESTAMPARIA").toUpperCase();
  const tipoEstTitulo = tituloFichaEstamparia(tr, tipoEst);
  // Lavanderia usa os mesmos quadros de frente/costas, mas o que vai neles é a lavagem.
  const lavanderia = tipoEst === "LAVANDERIA";
  const updTecnica = (i: number, field: string, value: string) => setEstamparia((prev: any) => ({ ...prev, tecnicas: prev.tecnicas.map((t: any, j: number) => j === i ? { ...t, [field]: value } : t) }));
  const addTecnica = () => setEstamparia((prev: any) => ({ ...prev, tecnicas: [...prev.tecnicas, { tecnica: "", var01: "", var02: "", var03: "", var04: "", var05: "", var06: "" }] }));
  const _s = (row.status || "").toUpperCase();
  const fichaColor = (_s.includes('CANCELADO')) ? '#D3342E' : (_s.includes('PRODUÇÃO') || _s.includes('PRODUCAO') || _s.includes('REPILOTANDO')) ? '#138350' : (_s.includes('MOSTRUÁRIO') || _s.includes('MOSTRUARIO')) ? '#F0BC1F' : '#3655EA';
  const isMost = _s.includes('MOSTRUÁRIO') || _s.includes('MOSTRUARIO');
  const isProd = _s.includes('PRODUÇÃO') || _s.includes('PRODUCAO') || _s.includes('REPILOTANDO');
  const isRepilotando = _s.includes('REPILOTANDO');
  const showQtdRow = isMost || isProd;
  const qtdRowLabel = isProd ? 'QTD. COMPRA 1' : 'QTD. MOSTRUÁRIO';
  // Helper: pega dados da compra por variante (key = produtoId:cor)
  const vcFor = (varKey: "var01"|"var02"|"var03"|"var04"|"var05"|"var06") => {
    const idx = Number(varKey.slice(3)) - 1;
    const cor = tec[0]?.cores?.[idx];
    if (!cor) return null;
    return vcCompras[`${row.id}:${cor}`] || null;
  };
  const hasComprasData = row.qtd_compra1 || row.pedido1 || row.qtd_compra2 || row.pedido2;
  const modelagemColor = statusLib === 'REPROVADO' ? '#D3342E' : (statusLib === 'APROVADO' || statusLib === 'APROVADO COM RESTRIÇÃO') ? '#138350' : '#3655EA';
  const removeTecnica = (i: number) => setEstamparia((prev: any) => ({ ...prev, tecnicas: prev.tecnicas.filter((_: any, j: number) => j !== i) }));
  const updSim = (vk: string, field: string, value: string) => setEstamparia((prev: any) => ({ ...prev, simulacoes: { ...prev.simulacoes, [vk]: { ...(prev.simulacoes?.[vk] || {}), [field]: value } } }));
  const estImgPath = (type: string, key: string) => {
    const arteKey = estamparia.artes?.[Number(key)]?.id ?? key;
    if (type === "arte")      return `${row.ref}/estamparia/arte_${arteKey}`;
    if (type === "arteLocal") return `${row.ref}/estamparia/local_${arteKey}`;
    if (type === "sim")       return `${row.ref}/estamparia/sim_${key}`;
    if (type === "foto")      return `${row.ref}/estamparia/foto_${key}`;
    return `${row.ref}/estamparia/${key}`;
  };
  const handleEstImg = async (e: any) => { const file = e.target.files?.[0]; if (!file || !estImgTarget) return; setUp(true); const url = await uploadImage(file, estImgPath(estImgTarget.type, estImgTarget.key)); if (url) { if (estImgTarget.type === "arte") updArte(Number(estImgTarget.key), "imagem", url); else if (estImgTarget.type === "arteLocal") updArte(Number(estImgTarget.key), "imagemLocal", url); else if (estImgTarget.type === "sim") updSim(estImgTarget.key, "imgSim", url); else if (estImgTarget.type === "foto") updSim(estImgTarget.key, "imgFoto", url); } setUp(false); setEstImgTarget(null); if (estImgRef.current) estImgRef.current.value = ""; };
  const triggerEstImg = (type: string, key: string) => { setEstImgTarget({ type, key }); setTimeout(() => estImgRef.current?.click(), 0); };
  const dropEstImg = async (e: React.DragEvent, type: string, key: string) => { e.preventDefault(); setDragOver(null); const file = e.dataTransfer.files[0]; if (!file || !file.type.startsWith("image/")) return; setUp(true); const url = await uploadImage(file, estImgPath(type, key)); if (url) { if (type === "arte") updArte(Number(key), "imagem", url); else if (type === "arteLocal") updArte(Number(key), "imagemLocal", url); else if (type === "sim") updSim(key, "imgSim", url); else if (type === "foto") updSim(key, "imgFoto", url); } setUp(false); };
  const deleteEstImg = async (type: string, key: string, url: string) => { if (url) await deleteImage(url); if (type === "arte") updArte(Number(key), "imagem", ""); else if (type === "arteLocal") updArte(Number(key), "imagemLocal", ""); else if (type === "sim") updSim(key, "imgSim", ""); else if (type === "foto") updSim(key, "imgFoto", ""); };
  const TECNICAS_OPTS = ["SILK ZERO TOQUE", "SILK TRADICIONAL", "SILK HD", "SILK CORROSÃO", "SILK CORROSÃO COLORIDA", "SILK RELEVO", "PLASTISOL", "PLASTISOL FOSCO", "SUBLIMAÇÃO", "TRANSFER", "DTF", "DTG", "BORDADO", "LASER", "HOT STAMPING"];

  /* ── Tabela Especial helpers ── */
  const toggleEsp = () => {
    if (!tEsp && !ptsEsp.length && pts.length) setPtsEsp(pts.map(p => ({ ...p })));
    setTEsp(!tEsp);
  };
  // A medida do tamanho base é UMA só: aparece no quadro de medidas e na coluna
  // base da graduação. Editar em qualquer um dos dois altera os dois; os demais
  // tamanhos saem das ampliações ATUAIS da tabela padrão (gradEsp é derivado).
  // Nada disso toca as tabelas do cadastro: a especial é gravada por ficha
  // (ficha_pontos_especiais / ficha_graduacao_especial).
  const updMedidaEsp = (i: number, v: string) => {
    setPtsEsp(prev => prev.map((p, j) => j === i ? { ...p, tabela: v } : p));
  };
  const updPtsEsp = (i: number, k: string, v: string) => {
    if (k === "tabela") return updMedidaEsp(i, v);
    setPtsEsp(prev => prev.map((p, j) => j === i ? { ...p, [k]: v } : p));
  };
  /* pontos ativos e grad ativos (especial ou original) */
  const ptsAtivo = tEsp ? ptsEsp : pts;
  const gradAtivo = tEsp ? gradEsp : grad;
  /* Colunas de tamanho da graduação: as da grade do produto, dentro do que a
     tabela define (tamanhos de ponta que a grade pede — XPP, XGG — são
     derivados por valorNoTamanho). */
  const gradTamanhos = tamanhosParaExibir(tabTamanhos, row.grade);
  const gradBase = tabBase || tabTamanhos[Math.floor(tabTamanhos.length / 2)] || "";
  const valorGrad = (g: any, t: string) => valorNoTamanho(g, t, tabTamanhos);

  // Mostruário (total da ref + cada cor) para o PDF; clássico = temporada aberta.
  const mostTemporada = temporadaLine;
  const mostruarioPDF = mostruarioDaFicha(mostMapa, row?.id, mostTemporada, tec[0]?.cores || [], canceladasLine);

  // Print mode — render only the PDF component
  if (showPrint) {
    return (
      <div className="print-overlay">
        <FichaPDF row={row} tec={tec} avi={avi} pil={pil} pts={tEsp ? ptsEsp : pts} grad={tEsp ? gradEsp : grad} pv={pv} an={an} img={img} imgModelo={imgModelo} imgModoMedir={imgModoMedir} imgFrente={imgFrente || fotoTeceo?.frente || null} imgCostas={imgCostas || fotoTeceo?.costas || null} hasEstamparia={hasEstamparia} estamparia={estamparia} pantones={{ ...varCodigos, porTecido: tec.map((t: any, i: number) => i === 0 ? {} : (t.pantones || {})) }} tingimento={varTingimento} obs={obs} statusLib={statusLib} estagio={estagio} tecCad={tecCad} tabelaEspecial={tEsp} sections={exportSections} ncm={ncm} peso={peso} vcCompras={vcCompras} provaInfo={provaInfo} gradTamanhos={gradTamanhos} gradBase={gradBase} tabTamanhos={tabTamanhos} importado={importado} fichasTecido={fichasTecido} temporada={isClassic ? selectedColecao : null} coresCanceladas={canceladasLine} mostruario={mostruarioPDF} />
      </div>
    );
  }

  const handleClose = async () => {
    // Fechar desmontava a ficha e o cleanup cancelava o auto-save que ainda
    // esperava os 1,5s: a última edição se perdia. Agora grava antes de sair —
    // espera o save em andamento terminar e roda o pendente.
    const pendente = !!autoSaveTimer.current || salvarNovamenteRef.current;
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    for (let i = 0; salvandoRef.current && i < 300; i++) await new Promise(r => setTimeout(r, 100));
    if (pendente && !salvandoRef.current) {
      salvarNovamenteRef.current = false;
      await saveRef.current?.(true);
    }
    if (salvandoRef.current || ultimoSaveFalhouRef.current) {
      const confirmed = await confirm({
        title: "Alterações não salvas",
        message: "Não foi possível salvar as últimas alterações desta ficha. Deseja fechar mesmo assim?",
        confirmLabel: "Fechar",
        cancelLabel: "Continuar na ficha",
      });
      if (!confirmed) return;
    }
    await enviarAlertasDaSessao();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-2 sm:p-8 overflow-y-auto bg-black/30 backdrop-blur-[6px] no-print" onClick={handleClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="ficha-modal-title" className="bg-[var(--bg-primary)] rounded-2xl w-full max-w-[980px] shadow-[0_24px_80px_rgba(0,0,0,0.18)] overflow-hidden" onClick={e => e.stopPropagation()}>
        {!isDataLoaded && <SkeletonLoader count={8} />}
        {isDataLoaded && (
        <div>
          <div id="ficha-modal-title" className="sr-only">Ficha técnica de {row.ref}</div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between px-3 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-[var(--separator)] gap-2.5">
          <div className="seg-control overflow-x-auto">
            {([
              ["ficha", "Ficha técnica"],
              ["estamparia", tipoEstTitulo],
              ["liberacao", "Liberação"],
              ...(isProd && (statusLib === "APROVADO" || statusLib === "APROVADO COM RESTRIÇÃO") ? [["graduacao", "Graduação Prod."]] : []),
            ] as [string, string][]).map(([id, l]) => (
              <button key={id} onClick={() => setTab(id as any)} className={`seg-btn whitespace-nowrap ${tab === id ? "active" : ""}${id === "graduacao" ? " !text-[#138350] font-bold" : ""}`}>{l}</button>
            ))}
          </div>
          <div className="flex gap-2 sm:gap-2.5 items-center justify-end flex-shrink-0">
            {/* Indicador de auto-save */}
            {up && <span className="text-[12px] text-[var(--system-blue)] animate-pulse font-medium">Enviando...</span>}
            {!up && videoEnvio && <span className="text-[12px] text-[var(--system-blue)] animate-pulse font-medium">{videoEnvio.fase === "reduzindo" ? "Reduzindo vídeo" : "Enviando vídeo"} {Math.round(videoEnvio.p * 100)}%</span>}
            {!up && autoSaveStatus === "pending" && (
              <span className="text-[11px] font-semibold text-[#B45309] bg-[#FEF3C7] border border-[#FDE68A] px-2 py-0.5 rounded-full flex items-center gap-1">
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                Alterações não salvas
              </span>
            )}
            {!up && autoSaveStatus === "saving" && <span className="text-[11px] text-[var(--system-blue)] animate-pulse font-medium">Salvando...</span>}
            {!up && autoSaveStatus === "saved" && (
              <span className="text-[11px] text-[#138350] font-medium flex items-center gap-1">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                Salvo
              </span>
            )}
            {!up && autoSaveStatus === "error" && (
              <span className="text-[11px] font-semibold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full flex items-center gap-1 cursor-pointer" onClick={() => saveRef.current?.(true)}>
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                Erro — clique para tentar novamente
              </span>
            )}
            <button onClick={exportPDF} className="text-[12px] sm:text-[13px] font-medium text-[var(--system-blue)] hover:bg-blue-50 px-2 sm:px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap">
              <svg aria-hidden="true" className="inline mr-1" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span className="hidden sm:inline">Exportar </span>PDF
            </button>
            <button onClick={handleClose} aria-label="Fechar" className="w-8 h-8 rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] flex items-center justify-center text-[var(--label-secondary)] flex-shrink-0">
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          </div>
        </div>

        {/* ═══ EXPORT DIALOG ═══ */}
        {showExportDlg && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-[4px]" onClick={() => setShowExportDlg(false)}>
            <div className="bg-[var(--bg-primary)] rounded-2xl w-[calc(100%-32px)] max-w-[380px] shadow-[0_24px_80px_rgba(0,0,0,0.2)] overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="px-6 pt-5 pb-3 border-b border-[var(--separator)]">
                <h3 className="text-[16px] font-bold">Exportar PDF</h3>
                <p className="text-[12px] text-[var(--label-secondary)] mt-1">Selecione as seções para exportar:</p>
              </div>
              <div className="px-6 py-4 space-y-3">
                {([
                  ["ficha", "Ficha Técnica", "Dados do produto, tecidos, aviamentos, pilotagem"],
                  ["estamparia", tipoEstTitulo, "Artes, técnicas, simulações e fotos"],
                  ["liberacao", "Liberação", "Tabela de medidas, provas e graduação"],
                  ...(isProd && (statusLib === "APROVADO" || statusLib === "APROVADO COM RESTRIÇÃO") ? [["graduacao", "Graduação de Produção", "Tabela graduada com medidas aprovadas para envio ao fornecedor"]] : []),
                ] as [string, string, string][]).map(([key, label, desc]) => (
                  <label key={key} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${(exportSections as any)[key] ? "border-[var(--system-blue)] bg-[rgba(0,122,255,0.04)]" : "border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                    <input type="checkbox" checked={(exportSections as any)[key]} onChange={e => setExportSections(prev => ({ ...prev, [key]: e.target.checked }))} className="mt-0.5 w-4 h-4 accent-[var(--system-blue)]" />
                    <div>
                      <div className="text-[13px] font-semibold">{label}</div>
                      <div className="text-[11px] text-[var(--label-tertiary)]">{desc}</div>
                    </div>
                  </label>
                ))}
                {tecidosComFicha.map(t => {
                  const marcado = exportTecFichas.includes(t.nome);
                  return (
                    <label key={`tec-${t.nome}`} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${marcado ? "border-[var(--system-blue)] bg-[rgba(0,122,255,0.04)]" : "border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                      <input type="checkbox" checked={marcado} onChange={e => setExportTecFichas(prev => e.target.checked ? [...prev, t.nome] : prev.filter(n => n !== t.nome))} className="mt-0.5 w-4 h-4 accent-[var(--system-blue)]" />
                      <div>
                        <div className="text-[13px] font-semibold">Ficha Técnica do Tecido</div>
                        <div className="text-[11px] text-[var(--label-tertiary)]">{t.nome} — PDF do cadastro, no final da ficha</div>
                      </div>
                    </label>
                  );
                })}
                <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${exportSections.cotacao ? "border-[var(--system-orange)] bg-[rgba(240,122,42,0.06)]" : "border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                  <input type="checkbox" checked={exportSections.cotacao} onChange={e => setExportSections(prev => ({ ...prev, cotacao: e.target.checked }))} className="mt-0.5 w-4 h-4 accent-[var(--system-orange)]" />
                  <div>
                    <div className="text-[13px] font-semibold">FAZER COTAÇÃO</div>
                    <div className="text-[11px] text-[var(--label-tertiary)]">O fornecedor da peça não aparece no PDF</div>
                  </div>
                </label>
              </div>
              <div className="px-6 pb-5 flex gap-2.5 justify-end">
                <button onClick={() => setShowExportDlg(false)} disabled={preparandoPdf} className="apple-btn-secondary disabled:opacity-40">Cancelar</button>
                <button onClick={doExport} disabled={preparandoPdf || (!exportSections.ficha && !exportSections.estamparia && !exportSections.liberacao && !exportTecFichas.some(n => tecidosComFicha.some(t => t.nome === n)))} className="apple-btn-primary disabled:opacity-40">{preparandoPdf ? "Preparando…" : "Exportar"}</button>
              </div>
            </div>
          </div>
        )}

        {/* Somente leitura: o conteúdo das abas não recebe clique nem digitação.
            Abas, exportar PDF e fechar ficam fora deste bloco e seguem funcionando. */}
        <LineFaixaFicha produtoId={row.id} lines={lines} coresDaFicha={(tec[0]?.cores || []).filter(Boolean)} podeMarcar={!somenteLeitura} temporada={temporadaLine} />
        {somenteLeitura && (
          <div className="mx-3 sm:mx-6 mt-3 text-[12px] font-medium text-[var(--label-secondary)] bg-[var(--bg-secondary)] rounded-lg px-3 py-2">
            Somente visualização — para alterar a ficha, abra pelo Desenvolvimento.
          </div>
        )}
        <div className={somenteLeitura ? "pointer-events-none" : undefined} aria-readonly={somenteLeitura || undefined}>
        {/* ═══ FICHA TÉCNICA ═══ */}
        {tab === "ficha" && (<div className="px-3 sm:px-6 py-4 sm:py-6 space-y-5">
          <div style={{ background: fichaColor }} className={`${fichaColor === "#F0BC1F" ? "text-[#16171D]" : "text-white"} rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2`}>
            <span className="text-[13px] font-bold">{tr("FICHA TÉCNICA")}</span>
            <span className="text-[11px] font-semibold bg-white/15 px-3 py-0.5 rounded-full whitespace-nowrap">{tr((s => s.includes("REPILOTANDO") ? "REPILOTANDO PRODUÇÃO" : s.includes("PRODUÇÃO") || s.includes("PRODUCAO") ? "PRODUÇÃO" : s.includes("MOSTRUÁRIO") || s.includes("MOSTRUARIO") ? "MOSTRUÁRIO" : s.includes("CANCELADO") ? "CANCELADO" : "DESENVOLVIMENTO")((row.status || "").toUpperCase()))}</span>
            <span className="text-[12px]"><span className="text-white/50">{tr("Temporada")}</span> <span className="font-semibold ml-1">{temporadaVista}</span></span>
          </div>

          {/* Seletor de temporada — em toda ficha. Ref comum mostra a coleção
              dela como temporada única até ganhar a segunda. */}
          {(isClassic || row.colecao) && (
            <div style={{ background: "var(--bg-secondary)", border: "1px solid var(--separator)", borderRadius: 10, padding: "10px 14px", display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--label-tertiary)", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>Temporada:</span>
              {!isClassic && (
                <span style={{ fontSize: 12, fontWeight: 600, padding: "4px 12px", borderRadius: 20, border: "1.5px solid var(--system-blue)", background: "var(--system-blue)", color: "#fff" }}>{row.colecao}</span>
              )}
              {isClassic && colecaoOpts.map(c => (
                <div key={c}
                  draggable={editandoTemporadas}
                  onDragStart={() => { draggedTemporadaRef.current = c; }}
                  onDragOver={e => editandoTemporadas && e.preventDefault()}
                  onDrop={e => { e.preventDefault(); moverTemporada(c); }}
                  style={{ display: "flex", alignItems: "center", gap: 2, cursor: editandoTemporadas ? "grab" : undefined }}
                >
                  <button onClick={() => { if (!editandoTemporadas) { setSelectedColecao(c); setNewColecaoMode(false); } }}
                    style={{
                      pointerEvents: "auto",
                      fontSize: 12, fontWeight: 600, padding: "4px 12px", borderRadius: 20, border: "1.5px solid",
                      cursor: editandoTemporadas ? "grab" : "pointer", transition: "all .15s",
                      background: selectedColecao === c ? "var(--system-blue)" : "var(--bg-primary)",
                      borderColor: selectedColecao === c ? "var(--system-blue)" : "var(--separator)",
                      color: selectedColecao === c ? "#fff" : "var(--label-primary)",
                    }}>{c}</button>
                  {editandoTemporadas && (
                    <button onClick={() => excluirTemporada(c)} disabled={colecaoOpts.length <= 1}
                      title={colecaoOpts.length <= 1 ? "Precisa sobrar pelo menos uma temporada" : `Excluir ${c}`}
                      style={{
                        fontSize: 11, width: 20, height: 20, borderRadius: "50%", border: "1px solid var(--separator)",
                        background: "var(--bg-tertiary)", color: "var(--label-secondary)",
                        cursor: colecaoOpts.length <= 1 ? "not-allowed" : "pointer",
                        opacity: colecaoOpts.length <= 1 ? 0.4 : 1,
                      }}>✕</button>
                  )}
                </div>
              ))}
              {isClassic && <button onClick={() => setEditandoTemporadas(p => !p)}
                title={editandoTemporadas ? "Concluir edição" : "Reordenar/excluir temporadas"}
                style={{
                  fontSize: 12, padding: "4px 10px", borderRadius: 20, border: "1.5px solid var(--separator)",
                  background: editandoTemporadas ? "var(--system-blue)" : "transparent",
                  color: editandoTemporadas ? "#fff" : "var(--label-secondary)", cursor: "pointer",
                }}>{editandoTemporadas ? "Concluir" : "✎ Editar"}</button>}
              {!newColecaoMode ? (
                <button onClick={() => setNewColecaoMode(true)}
                  style={{ fontSize: 12, fontWeight: 600, padding: "4px 12px", borderRadius: 20, border: "1.5px dashed var(--separator)", background: "transparent", color: "var(--system-blue)", cursor: "pointer" }}>
                  + Adicionar temporada
                </button>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <select
                    autoFocus
                    defaultValue=""
                    onChange={e => { if (e.target.value) adicionarTemporada(e.target.value); }}
                    style={{ fontSize: 12, padding: "4px 10px", borderRadius: 8, border: "1px solid var(--system-blue)", background: "var(--bg-primary)", color: "var(--label-primary)", outline: "none" }}
                  >
                    <option value="">Selecionar coleção…</option>
                    {colecaoCadOpts.filter(c => !colecaoOpts.includes(c) && (isClassic || c !== row.colecao)).map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <button onClick={() => setNewColecaoMode(false)}
                    style={{ fontSize: 11, padding: "4px 8px", borderRadius: 8, background: "var(--bg-tertiary)", color: "var(--label-secondary)", border: "1px solid var(--separator)", cursor: "pointer" }}>✕</button>
                </div>
              )}
              {isClassic && colecaoOpts.length === 0 && !newColecaoMode && (
                <span style={{ fontSize: 11, color: "var(--label-tertiary)", fontStyle: "italic" }}>Nenhuma temporada criada ainda</span>
              )}
            </div>
          )}
          {/* Ficha de importado — o fornecedor de fora não lê português, então
              os rótulos (aqui e no PDF) passam a sair em inglês. A marcação é
              por ficha: um clássico pode ser nacional numa temporada e
              importado em outra. */}
          <label className="apple-card px-4 py-3 flex items-center gap-3 cursor-pointer">
            <input type="checkbox" checked={importado} onChange={e => setImportado(e.target.checked)} className="w-4 h-4 accent-[var(--system-blue)] flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">Ficha de importado</div>
              <div className="text-[11px] text-[var(--label-tertiary)]">
                Exibe os cabeçalhos da ficha e do PDF em inglês. Os valores (cor, tecido, fornecedor, status) continuam em português.
              </div>
            </div>
            {importado && <span className="ml-auto text-[10px] font-bold tracking-wide uppercase text-[var(--system-blue)] bg-[rgba(0,122,255,0.1)] px-2 py-1 rounded-md whitespace-nowrap">EN</span>}
          </label>

          {clonadaDe && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--separator)] text-[12px] text-[var(--label-secondary)]" title="Aviso interno — não sai no PDF">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
              <span>Clonada da ficha original <strong className="text-[var(--label-primary)] tabnum">{clonadaDe}</strong></span>
              <span className="ml-auto text-[10px] uppercase tracking-wide text-[var(--label-tertiary)]">Interno · não sai no PDF</span>
            </div>
          )}

          <div className="apple-card">
            <div className="grid grid-cols-1 sm:grid-cols-2">{([["Referência", row.ref], ["Descrição", row.desc], ["Tecido", row.tecido], ["Forn. tecido", row.forn_tecido], ["Composição", row.composicao || compOf(row.tecido)], ["Operação", row.operacao], ["Fornecedor", row.fornecedor], ["Estilista", row.estilista], ["Tab. medidas", row.tab_medidas]] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4">{([["Drop", row.drop], ["Grade", row.grade], ["Tipo", row.tipo], ["Linha", row.linha]] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}</div>
            <div className="border-t border-[var(--separator)]" />
            <div className="grid grid-cols-2 sm:grid-cols-3">{([["Grupo", row.grupo], ["Subgrupo", row.subgrupo], ["Categoria", row.categoria], ["Subcategoria", row.subcategoria], ["Tipo", row.tipo]] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}<div /></div>
            <div className="border-t border-[var(--separator)]" />
            <div className="px-4 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="text-[11px] text-[var(--label-secondary)] font-medium whitespace-nowrap">NCM:</span>
              <input type="text" value={ncm} onChange={e => { setNcm(e.target.value); setNcmJust(""); }} placeholder="0000.00.00" className="w-[120px] sm:w-[140px] text-[13px] font-mono font-semibold tabnum border border-[var(--separator-opaque)] rounded-lg px-3 py-1.5 outline-none focus:border-[var(--system-blue)]" />
              <button onClick={gerarNcm} disabled={ncmLoading} className="apple-btn-secondary text-[12px] !py-1.5 !px-3 flex items-center gap-1.5">
                {ncmLoading ? <span className="animate-pulse">Gerando...</span> : <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"/></svg>Gerar NCM</>}
              </button>
              {ncmJust && <span className="text-[11px] text-[var(--label-tertiary)] truncate w-full sm:w-auto sm:flex-1" title={ncmJust}>{ncmJust}</span>}
            </div>
            <div className="border-t border-[var(--separator)]" />
            <div className="px-4 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="text-[11px] text-[var(--label-secondary)] font-medium whitespace-nowrap">Peso médio:</span>
              <div className="text-[15px] font-bold tabnum min-w-[92px]">
                {peso?.pesoG != null ? <>{peso.pesoG.toLocaleString("pt-BR")} <span className="text-[12px] font-semibold text-[var(--label-tertiary)]">g</span></> : <span className="text-[13px] font-normal text-[var(--label-quaternary)]">—</span>}
              </div>
              <button onClick={calcularPeso} className="apple-btn-secondary text-[12px] !py-1.5 !px-3 flex items-center gap-1.5">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M5 6h14l-2.5 5h-9L5 6z"/><path d="M3 21h18M7 21v-5a5 5 0 0110 0v5"/></svg>
                Calcular peso
              </button>
              {peso && (
                peso.pesoG == null ? (
                  <span className="text-[11px] text-[var(--system-orange)] w-full sm:w-auto sm:flex-1">
                    Faltou preencher: {peso.faltando.join(" e ")}.
                    {peso.faltando.some(f => f.includes("gramatura")) && nomeTecidoPeso ? ` (tecido ${nomeTecidoPeso}, em Cadastros › Tecidos)` : ""}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--label-tertiary)] w-full sm:w-auto sm:flex-1">
                    {peso.area?.toLocaleString("pt-BR")} m² × {peso.gramatura?.toLocaleString("pt-BR")} g/m²
                    {peso.origemGramatura === "rendimento" ? " (do rendimento × largura)" : ""}
                    {peso.origemGramatura === "oz" ? " (do oz do tecido)" : ""}
                    {peso.encolhimentoIgnorado ? " · sem encolhimento informado" : ` × ${peso.fatorEncolhimento.toLocaleString("pt-BR")} de encolhimento`}
                    {" "}× 1,10 de margem
                  </span>
                )
              )}
            </div>
          </div>
          <div className={`apple-card bg-[var(--bg-secondary)] cursor-pointer hover:border-[var(--system-blue)] relative transition-colors ${dragOver === "img" ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
            onClick={() => fr.current?.click()}
            onDragOver={e => { e.preventDefault(); setDragOver("img"); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={e => hiDrop(e, "imagem_url", setImg, img)}>
            <div className="aspect-[16/9] max-h-[380px] flex items-center justify-center">{img ? <img src={img} alt="Desenho" className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}</div>
            {/* Foto do tecido, junto do desenho — só dos tecidos que têm foto no cadastro.
                stopPropagation: o card inteiro abre o seletor de arquivo do desenho. */}
            {tec.some((t: any) => imgTecOf(t.artigo)) && (
              <div onClick={e => e.stopPropagation()} className="flex flex-wrap items-center gap-3 px-3 py-2.5 border-t border-[var(--separator)] bg-[var(--bg-primary)] cursor-default">
                {tec.map((t: any, ti: number) => {
                  const u = imgTecOf(t.artigo);
                  if (!u) return null;
                  return (
                    <div key={ti} className="flex items-center gap-2">
                      <img src={u} alt={`Tecido ${t.artigo}`} className="w-20 h-20 rounded-lg object-cover border border-[var(--separator)] bg-white" />
                      <div className="leading-tight">
                        <div className="text-[10px] text-[var(--label-tertiary)]">Tec.{String(ti + 1).padStart(2, "0")}</div>
                        <div className="text-[12px] font-semibold">{t.artigo}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {img && <button onClick={e => { e.stopPropagation(); deleteImg(); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
          </div>
          <input ref={fr} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => hi(e, "imagem_url", setImg, img)} />

          {/* Piloto / mostruário (coluna do Desenvolvimento), em destaque logo
              abaixo do desenho. Sempre pede a referência anterior (repeat,
              piloto ou mostruário direto) — guardada no JSON da ficha (estamparia),
              como o "clonada de", para não depender de coluna nova no banco. */}
          {row.piloto_most && (
            <div className="rounded-xl border-2 border-[var(--system-blue)] bg-blue-50/60 px-4 py-3">
              <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--system-blue)]">{tr("Piloto / mostruário")}</div>
              <div className="text-[15px] font-extrabold text-[var(--label-primary)]">{row.piloto_most}</div>
              {(
                <label className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Referência anterior")}:</span>
                  <input
                    value={estamparia?.refAnterior || ""}
                    onChange={e => { const v = e.target.value.toUpperCase(); setEstamparia((prev: any) => ({ ...prev, refAnterior: v })); }}
                    placeholder="Ex.: 21090019"
                    className="apple-input !py-1 w-44 text-[13px] font-semibold tabnum"
                  />
                </label>
              )}
            </div>
          )}

          {/* Mostruário por cor: pedir x usar antigo, com o total da referência.
              Grava direto (produto_mostruario) — o mesmo das Variantes e do
              Desenvolvimento. */}
          {row?.id && (
            <MostruarioFichaBox produtoId={row.id} temporada={mostTemporada} cores={tec[0]?.cores || []} canceladas={canceladasLine} mapa={mostMapa} podeEditar={!somenteLeitura} />
          )}

          {/* Observações em destaque: mesmo amarelo + texto vermelho do PDF */}
          <div className="rounded-xl px-3.5 py-3" style={{ background: "#FDF3C9", border: "1.5px solid #E0A800" }}>
            <div className="text-[11px] font-bold uppercase tracking-[0.04em] mb-2" style={{ color: "#6E5200" }}>{tr("Observações")}</div>
            <textarea value={obs} onChange={e => setObs(e.target.value)} placeholder="Observações técnicas, instruções especiais..." rows={3} className="apple-input w-full resize-none font-semibold" style={{ color: "#D3342E", borderColor: "#EBD58A" }} />
          </div>

          <div className="apple-card overflow-x-auto"><table className="plm-table"><thead><tr><th className="px-4">{tr("Artigo")}</th><th className="w-24">{tr("Fornec.")}</th><th className="w-36">{tr("Composição")}</th><th className="text-center w-16">{tr("Preço")}</th>{Array.from({length: numVars}, (_, i) => { const cor = tec[0]?.cores?.[i]; const pal = cor ? COR_PALETTE[cor] : null; return (<th key={i} className="text-center w-[120px]"><div>Var {String(i+1).padStart(2,"0")}</div>{cor && canceladasLine.includes(cor) && <div className="mt-1 mx-auto w-fit rounded px-1.5 py-0.5 text-[9px] font-bold text-white bg-[#D3342E]" title="Cancelada no LINE — não sai no PDF">CANCELADA LINE</div>}{cor && <div className="mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold" style={pal ? { background: pal.bg, color: pal.text } : { background: "var(--bg-tertiary)", color: "var(--label-secondary)" }}>{cor}</div>}</th>); })}</tr></thead><tbody>{tec.map((t: any, ti: number) => { const cs = t.cores || []; while (cs.length < numVars) cs.push(""); return (<Fragment key={ti}><tr><td className="px-4"><span className="text-[var(--label-tertiary)] text-[11px] mr-1.5">Tec.{String(ti + 1).padStart(2, "0")}</span>{ti === 0 ? <span className="font-semibold" title="O tecido principal vem do SKU (coluna Tecido, em Desenvolvimento)">{t.artigo}</span> : <button type="button" onClick={() => { setTecPick(ti); setTsq(""); }} className={`text-left font-semibold underline decoration-dotted decoration-[var(--separator-opaque)] underline-offset-2 hover:decoration-[var(--system-blue)] hover:text-[var(--system-blue)] ${t.artigo ? "" : "text-[var(--system-blue)]"}`} title="Escolher tecido do cadastro">{t.artigo || "Selecionar tecido..."}</button>}<input value={t.local || ""} onChange={e => setTec(p => p.map((x: any, j: number) => j === ti ? { ...x, local: e.target.value.toUpperCase() } : x))} placeholder="Localização (ex.: CORPO, FORRO)" className="mt-1 block w-full max-w-[260px] text-[12px] border border-[var(--separator-opaque)] rounded-lg px-2.5 py-1 outline-none focus:border-[var(--system-blue)]" /></td><td>{t.forn || "—"}</td><td className="text-[12px] text-[var(--label-secondary)] px-3">{compOf(t.artigo) || "—"}</td><td className="text-center tabnum">{t.preco > 0 ? t.preco.toFixed(2) : "—"}</td>{cs.slice(0, numVars).map((c: string, ci: number) => { const pal = c ? COR_PALETTE[c] : null; return (<td key={ci} className="px-1.5 py-1.5"><select value={c} onChange={e => utc(ti, ci, e.target.value)} className="w-full text-[12px] px-2 py-1.5 rounded-lg border outline-none cursor-pointer font-bold" style={pal ? { background: pal.bg, color: pal.text, borderColor: pal.bg } : { borderColor: "var(--separator-opaque)", color: "var(--label-quaternary)" }}><option value="">Selecionar</option>{corOpts.map(x => <option key={x} value={x}>{x}</option>)}</select></td>); })}</tr>
                <tr className="bg-[var(--bg-secondary)]">
                  <td colSpan={3} className="px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] whitespace-nowrap">{tr("Pantone / Código")}{tec.length > 1 && <span className="ml-1.5 normal-case tracking-normal text-[var(--label-tertiary)]">Tec.{String(ti + 1).padStart(2, "0")}</span>}</td>
                  <td />
                  {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVars).map(k => (
                    <td key={k} className="px-1.5 py-1.5">
                      <textarea
                        value={ti === 0 ? varCodigos[k] : (t.pantones?.[k] || "")}
                        onChange={e => { const v = e.target.value; if (ti === 0) setVarCodigos(prev => ({ ...prev, [k]: v })); else setTec(p => p.map((x: any, j: number) => j === ti ? { ...x, pantones: { ...(x.pantones || {}), [k]: v } } : x)); }}
                        placeholder="P. 000 C"
                        rows={1}
                        className="w-full text-[12px] px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] outline-none focus:border-[var(--system-blue)] text-center font-mono tracking-wide resize-none overflow-hidden"
                        style={{ minHeight: "32px" }}
                        onInput={e => { const el = e.target as HTMLTextAreaElement; el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; }}
                      />
                    </td>
                  ))}
                </tr></Fragment>); })}</tbody><tfoot>
                <tr className="border-t border-[var(--separator-opaque)]">
                  <td colSpan={3} className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] whitespace-nowrap">{tr("Tipo de Tingimento")}</td>
                  <td />
                  {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVars).map(k => (
                    <td key={k} className="px-1.5 py-1.5">
                      <select
                        value={varTingimento[k]}
                        onChange={e => setVarTingimento(prev => ({ ...prev, [k]: e.target.value }))}
                        className="w-full text-[11px] px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] outline-none focus:border-[var(--system-blue)]"
                      >
                        <option value="">—</option>
                        {Array.from(new Set(tingimentoOpts.length ? tingimentoOpts : ["AMACIADO","CORASTONED","ESTONADO","FIO TINTO","MARMORIZADO LEVE","REATIVO","SOBRETINTO","SPRAY LOCALIZADO","TINTO A SECO","TINTO EM ROLO"])).sort().map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </td>
                  ))}
                </tr>
                {showQtdRow && (
                <tr className="border-t-2 border-[var(--system-blue)]/30 bg-blue-50/40">
                  <td colSpan={3} className="px-4 py-2.5 whitespace-nowrap">
                    <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--system-blue)]">{qtdRowLabel}</span>
                    <span className="text-[10px] text-[var(--label-tertiary)] ml-1.5">pçs / cor</span>
                  </td>
                  <td />
                  {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVars).map(k => {
                    if (isProd) {
                      const vc = vcFor(k);
                      const qtd = vc?.qtd_compra1;
                      return (
                        <td key={k} className="px-1.5 py-1.5">
                          <div className="w-full text-[13px] font-bold tabnum text-center px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] bg-[var(--bg-secondary)] text-[var(--label-primary)]" title="Preenchido em Compras > Variantes (somente leitura)">
                            {qtd != null && qtd !== "" ? Math.round(Number(qtd)) : "—"}
                          </div>
                        </td>
                      );
                    }
                    return (
                      <td key={k} className="px-1.5 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={qtdMost[k] ?? ""}
                          onChange={e => setQtdMost(prev => ({ ...prev, [k]: e.target.value === "" ? null : Number(e.target.value) }))}
                          placeholder="0"
                          className="w-full text-[13px] font-bold tabnum text-center px-2 py-1.5 rounded-lg border border-[var(--system-blue)]/40 bg-white outline-none focus:border-[var(--system-blue)] focus:ring-1 focus:ring-[var(--system-blue)]/20"
                        />
                      </td>
                    );
                  })}
                </tr>
                )}
                {isProd && (
                <tr className="border-t border-[var(--system-blue)]/20 bg-blue-50/40">
                  <td colSpan={3} className="px-4 py-2.5 whitespace-nowrap">
                    <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--system-blue)]">{tr("NÚMERO DO PEDIDO 1")}</span>
                    <span className="text-[10px] text-[var(--label-tertiary)] ml-1.5">por cor</span>
                  </td>
                  <td />
                  {(["var01","var02","var03","var04","var05","var06"] as const).slice(0, numVars).map(k => {
                    const vc = vcFor(k);
                    const ped = vc?.pedido1;
                    return (
                      <td key={k} className="px-1.5 py-1.5">
                        <div className="w-full text-[12px] font-semibold text-center px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] bg-[var(--bg-secondary)] text-[var(--label-primary)] truncate" title={ped || "Preenchido em Compras > Variantes (somente leitura)"}>
                          {ped || "—"}
                        </div>
                      </td>
                    );
                  })}
                </tr>
                )}
              </tfoot></table></div>
          {/* Seletor de tecido do cadastro (Cadastros › Tecidos) */}
          {tecPick !== null && (
            <div className="apple-card p-3.5 mt-2 bg-[rgba(0,122,255,0.03)] border-[var(--system-blue)]">
              <div className="flex gap-2 mb-2">
                <input type="text" value={tsq} onChange={e => setTsq(e.target.value)} placeholder={`Buscar tecido para o Tec.${String(tecPick + 1).padStart(2, "0")}...`} className="apple-input flex-1" autoFocus />
                <button onClick={() => { setTecPick(null); setTsq(""); }} className="text-[13px] text-[var(--label-secondary)] px-2">Cancelar</button>
              </div>
              <div className="max-h-[240px] overflow-y-auto overscroll-y-contain border border-[var(--separator-opaque)] rounded-xl bg-[var(--bg-primary)]">
                {ft.map((c: any) => (
                  <button key={c.nome} onClick={() => pickTec(tecPick, c)} className="w-full text-left px-4 py-2.5 text-[13px] hover:bg-[var(--bg-secondary)] border-b border-[var(--separator)] flex items-center gap-3">
                    {c.imagem ? <img src={c.imagem} alt={c.nome} className="w-8 h-8 object-cover rounded border border-[var(--separator)] flex-shrink-0" /> : <div className="w-8 h-8 rounded border border-dashed border-[var(--separator-opaque)] flex-shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{c.nome}</div>
                      <div className="text-[11px] text-[var(--label-secondary)] truncate">{[c.forn, c.comp].filter(Boolean).join(" · ") || "—"}</div>
                    </div>
                    {c.preco ? <span className="text-[12px] tabnum text-[var(--label-secondary)] flex-shrink-0">{c.preco}</span> : null}
                  </button>
                ))}
                {!ft.length && <div className="px-4 py-3 text-[13px] text-[var(--label-tertiary)]">Nenhum tecido encontrado</div>}
              </div>
              {ftAll.length > ft.length && (
                <p className="text-[11px] text-[var(--label-tertiary)] mt-2">Mostrando {ft.length} de {ftAll.length} tecidos — refine a busca.</p>
              )}
            </div>
          )}

          <div className="flex gap-2 mt-2 mb-1">
            {numVars > 1 && <button onClick={() => setNumVars(n => n - 1)} className="apple-btn-secondary text-[12px]">− Remover variante</button>}
            {numVars < 6 && <button onClick={() => setNumVars(n => n + 1)} className="apple-btn-secondary text-[12px]">+ Adicionar variante</button>}
            {/* Até 5 tecidos. Gravação, pantone (porTecido) e PDF já percorrem a lista toda. */}
            {tec.length < 5 && (
              <button
                onClick={() => { setTec(p => [...p, { artigo: "", forn: "", composicao: "", preco: 0, cores: Array(numVars).fill("") }]); setTecPick(tec.length); setTsq(""); }}
                className="apple-btn-secondary text-[12px]"
              >+ Adicionar tecido</button>
            )}
            {tec.length > 1 && (
              <button
                onClick={() => { setTec(p => p.slice(0, -1)); setTecPick(null); setTsq(""); }}
                className="apple-btn-secondary text-[12px] text-[var(--system-red)]"
              >− Remover Tec.{String(tec.length).padStart(2, "0")}</button>
            )}
          </div>

          {hasComprasData && (
            <div className="apple-card p-0 overflow-hidden border border-[var(--separator)]">
              <div className="px-4 py-2.5 bg-[var(--bg-secondary)] border-b border-[var(--separator)] flex items-center gap-2">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--system-blue)" strokeWidth="2.2" strokeLinecap="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>
                <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--system-blue)]">{tr("Informações de Compras")}</span>
              </div>
              <div className="grid grid-cols-2 divide-x divide-[var(--separator)]">
                <div className="p-4 space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--label-tertiary)] mb-3">{tr("Compra 1")}</p>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Qtd. Compra")}</span>
                    <span className="text-[13px] font-bold tabnum text-[var(--label-primary)]">{row.qtd_compra1 ? Math.round(Number(row.qtd_compra1)) : "—"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Pedido")}</span>
                    <span className="text-[13px] font-semibold text-[var(--label-primary)]">{row.pedido1 || "—"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Entrega")}</span>
                    <span className="text-[13px] font-semibold text-[var(--label-primary)]">{row.data_entrega1 ? String(row.data_entrega1).split("-").reverse().join("/") : "—"}</span>
                  </div>
                </div>
                <div className="p-4 space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--label-tertiary)] mb-3">{tr("Compra 2")}</p>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Qtd. Compra")}</span>
                    <span className="text-[13px] font-bold tabnum text-[var(--label-primary)]">{row.qtd_compra2 ? Math.round(Number(row.qtd_compra2)) : "—"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Pedido")}</span>
                    <span className="text-[13px] font-semibold text-[var(--label-primary)]">{row.pedido2 || "—"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-[var(--label-secondary)] w-20 shrink-0">{tr("Entrega")}</span>
                    <span className="text-[13px] font-semibold text-[var(--label-primary)]">{row.data_entrega2 ? String(row.data_entrega2).split("-").reverse().join("/") : "—"}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={{ borderTop: `2px solid ${fichaColor}` }} className="pt-5">
            <div style={{ background: fichaColor }} className="text-white rounded-xl px-5 py-3 flex items-center justify-between mb-4"><span className="text-[13px] font-bold">{tr("AVIAMENTAÇÃO")}</span></div>
            <div className="mb-3 rounded-xl border border-[var(--separator)]" style={{ maxHeight: "420px", overflowX: "auto", overflowY: "auto" }}><table className="plm-table" style={{ minWidth: "max-content" }}><thead className="sticky top-0 z-10 bg-[var(--bg-secondary)]"><tr>
              <th className="w-8 px-1"></th>
              <th className="text-center w-8 px-2">#</th>
              <th className="w-28">{tr("Código")}</th>
              <th className="px-4">{tr("Matéria prima")}</th>
              <th className="min-w-[120px]">{tr("Fornecedor")}</th>
              <th className="w-32">{tr("Cód. forn.")}</th>
              <th className="text-center w-12">{tr("Qtd")}</th>
              <th className="text-right w-16">{tr("Valor")}</th>
              <th className="min-w-[200px]">{tr("Localização")}</th>
              {Array.from({length: numVars}, (_, i) => { const cor = tec[0]?.cores?.[i]; const pal = cor ? COR_PALETTE[cor] : null; return (<th key={i} className="text-center w-24"><div>Var {String(i+1).padStart(2,"0")}</div>{cor && canceladasLine.includes(cor) && <div className="mt-1 mx-auto w-fit rounded px-1.5 py-0.5 text-[9px] font-bold text-white bg-[#D3342E]" title="Cancelada no LINE — não sai no PDF">CANCELADA LINE</div>}{cor && <div className="mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold" style={pal ? { background: pal.bg, color: pal.text } : { background: "var(--bg-tertiary)", color: "var(--label-secondary)" }}>{cor}</div>}</th>); })}
            </tr></thead><tbody className="overflow-y-auto">{avi.map((a: any, i: number) => (
              <tr key={i}>
                <td className="px-1 py-1 text-center">
                  <button onClick={() => ra(i)} className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--label-quaternary)] hover:bg-red-50 hover:text-red-500 transition-colors" title="Remover">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </td>
                <td className="text-center text-[11px] font-bold text-[var(--label-tertiary)] px-2">{String(i+1).padStart(2,"0")}</td>
                <td className="font-mono text-[14px] font-bold px-4">{a.cod}</td>
                <td className="font-medium px-4">{a.item}</td>
                <td className="text-[12px] text-[var(--label-secondary)] px-4">{a.fornecedor || "—"}</td>
                <td className="font-mono text-[12px] text-[var(--label-tertiary)] px-4">{a.codigo_fornecedor || "—"}</td>
                <td className="text-center px-1"><input type="number" value={a.qtd} onChange={e => ua(i, "qtd", parseInt(e.target.value) || 1)} className="w-11 text-center text-[13px] border border-[var(--separator-opaque)] rounded-md px-1 py-1 outline-none" /></td>
                <td className="text-right tabnum">{a.valor > 0 ? a.valor.toFixed(2) : "—"}</td>
                <td className="px-1 py-1"><textarea value={a.local} onChange={e => ua(i, "local", e.target.value)} rows={2} className="w-full text-[12px] border border-[var(--separator-opaque)] rounded-lg px-2.5 py-1.5 outline-none resize-none leading-tight" placeholder="Localização..." /></td>
                {(["var01", "var02", "var03", "var04", "var05", "var06"] as const).slice(0, numVars).map(k => { const av = a[k] || ""; const pal = av ? COR_PALETTE[av] : null; return (<td key={k} className="px-1 py-1"><select value={av} onChange={e => ua(i, k, e.target.value)} className="w-full text-[11px] rounded-md px-1.5 py-1 outline-none border font-bold" style={pal ? { background: pal.bg, color: pal.text, borderColor: pal.bg } : { borderColor: "var(--separator-opaque)", color: "var(--label-quaternary)" }}><option value="">—</option>{(a.cores_disponiveis?.length ? a.cores_disponiveis : corOpts).map((c:string) => <option key={c} value={c}>{c}</option>)}</select></td>); })}
              </tr>
            ))}{avi.length > 0 && <tr className="border-t border-[var(--separator-opaque)]"><td /><td colSpan={4} className="px-4 py-2.5 font-bold">{tr("Total")}</td><td className="text-right tabnum font-bold py-2.5">R$ {avT.toFixed(2)}</td><td colSpan={numVars + 1} /></tr>}</tbody></table></div>

            {!sap ? <button onClick={() => setSap(true)} className="apple-btn-secondary mb-4">+ Adicionar aviamento</button> : (
              <div className="apple-card p-3.5 mb-4 bg-[rgba(0,122,255,0.03)] border-[var(--system-blue)]"><div className="flex gap-2 mb-2"><input type="text" value={asq} onChange={e => setAsq(e.target.value)} placeholder="Buscar aviamento..." className="apple-input flex-1" autoFocus /><button onClick={() => { setSap(false); setAsq(""); }} className="text-[13px] text-[var(--label-secondary)] px-2">Cancelar</button></div><div className="max-h-[240px] overflow-y-auto overscroll-y-contain border border-[var(--separator-opaque)] rounded-xl bg-[var(--bg-primary)]">{fa.map((a: any) => (
                <button key={a.cod} onClick={() => aa(a)} className="w-full text-left px-4 py-2.5 text-[13px] hover:bg-[var(--bg-secondary)] border-b border-[var(--separator)] flex items-center gap-3">
                  {a.imagem ? <img src={a.imagem} alt={a.nome} className="w-8 h-8 object-contain rounded border border-[var(--separator)] flex-shrink-0"/> : <div className="w-8 h-8 rounded border border-dashed border-[var(--separator-opaque)] flex-shrink-0 flex items-center justify-center text-[var(--label-quaternary)]"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></div>}
                  <div className="flex-1 min-w-0">
                    <div><span className="font-mono text-[11px] text-[var(--label-tertiary)] mr-2">{a.cod}</span><span className="font-medium">{a.nome}</span></div>
                    {a.localizacao_padrao && <div className="text-[11px] text-[var(--label-secondary)] truncate">{a.localizacao_padrao}</div>}
                  </div>
                  <span className="tabnum text-[var(--label-secondary)] flex-shrink-0">{a.preco > 0 ? `R$ ${a.preco.toFixed(2)}` : "—"}</span>
                </button>
              ))}</div></div>
            )}

            {/* ── Galeria de imagens dos aviamentos ──
                 Itens com foto por cor (cores_disponiveis > 1) mostram só as
                 cores realmente escolhidas nas variantes desta ficha — não
                 todas as cores disponíveis no cadastro. */}
            {avi.some((a: any) => fotosParaExibir(a, numVars, varAtiva).length > 0) && (
              <div className="apple-card p-4 mb-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--label-tertiary)] mb-3">{tr("Referência Visual")}</div>
                <div className="flex flex-wrap gap-4">
                  {avi.flatMap((a: any, i: number) => fotosParaExibir(a, numVars, varAtiva).map(f => (
                    <div key={`${i}-${f.key}`} className="flex flex-col items-center gap-1.5" style={{ width: "280px" }}>
                      <div className="relative w-full">
                        <span className="absolute -top-2 -left-2 z-10 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shadow-sm" style={{ background: fichaColor }}>{String(i+1).padStart(2,"0")}</span>
                        <img src={f.url} alt={a.item} className="w-full aspect-square object-contain rounded-xl border border-[var(--separator)] bg-white p-2.5"/>
                      </div>
                      <p className="text-[13px] font-mono font-bold text-center leading-tight w-full">{a.cod}</p>
                      <p className="text-[9px] text-[var(--label-tertiary)] text-center leading-tight line-clamp-2 w-full">{a.item}{f.cor ? ` — ${f.cor}` : ""}</p>
                    </div>
                  )))}
                </div>
              </div>
            )}
          </div>

          {/* ── Custo Detalhado ── */}
          <div className="apple-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-tertiary)] mb-3">{tr("Detalhamento de Custo")}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--label-secondary)] mb-2">{tr("Mão de Obra")}</div>
                <table className="w-full text-[12px]">
                  <tbody>
                    <tr className="border-b border-[var(--separator)]">
                      <td className="py-1.5 text-[var(--label-secondary)]">{tr("M.P.")}</td>
                      <td className="py-1.5 text-right"><input type="text" value={custoDet.mp} onChange={e => setCustoDet(p => ({ ...p, mp: e.target.value }))} placeholder="R$ —" className="w-24 text-right text-[12px] tabnum border border-[var(--separator-opaque)] rounded-lg px-2 py-1 outline-none focus:border-[var(--system-blue)]" /></td>
                    </tr>
                    <tr className="border-b border-[var(--separator)]">
                      <td className="py-1.5 text-[var(--label-secondary)]">{tr("M.O.")}</td>
                      <td className="py-1.5 text-right"><input type="text" value={custoDet.mo} onChange={e => setCustoDet(p => ({ ...p, mo: e.target.value }))} placeholder="R$ —" className="w-24 text-right text-[12px] tabnum border border-[var(--separator-opaque)] rounded-lg px-2 py-1 outline-none focus:border-[var(--system-blue)]" /></td>
                    </tr>
                    <tr className="border-b border-[var(--separator)]">
                      <td className="py-1.5 text-[var(--label-secondary)]">{tr("Avios.")}</td>
                      <td className="py-1.5 text-right tabnum text-[var(--label-secondary)]">R$ {avT.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 font-bold">{tr("Total M.O.")}</td>
                      <td className="py-1.5 text-right tabnum font-bold">
                        {(() => { const mp = parseFloat(custoDet.mp.replace(",",".")) || 0; const mo = parseFloat(custoDet.mo.replace(",",".")) || 0; return `R$ ${(mp + mo + avT).toFixed(2)}`; })()}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--label-secondary)] mb-2">{tr("Produto Acabado")}</div>
                <table className="w-full text-[12px]">
                  <tbody>
                    <tr className="border-b border-[var(--separator)]">
                      <td className="py-1.5 text-[var(--label-secondary)]">{tr("Custo Forn.")}</td>
                      <td className="py-1.5 text-right tabnum text-[var(--label-secondary)]">{row.custo_forn ? `R$ ${Number(row.custo_forn).toFixed(2)}` : "—"}</td>
                    </tr>
                    <tr className="border-b border-[var(--separator)]">
                      <td className="py-1.5 text-[var(--label-secondary)]">{tr("Avios.")}</td>
                      <td className="py-1.5 text-right tabnum text-[var(--label-secondary)]">R$ {avT.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 font-bold">{tr("Total P.A.")}</td>
                      <td className="py-1.5 text-right tabnum font-bold">
                        {row.custo_forn ? `R$ ${(Number(row.custo_forn) + avT).toFixed(2)}` : "—"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div className="mt-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--label-secondary)] mb-1.5">{tr("Observações de fechamento de custo")}</div>
              <textarea value={obsCusto} onChange={e => setObsCusto(e.target.value)} placeholder="Observações sobre o fechamento de custo..." rows={2} className="apple-input w-full resize-none text-[12px]" />
            </div>
          </div>

        </div>)}

        {/* ═══ ESTAMPARIA ═══ */}
        {tab === "estamparia" && (<div className="px-3 sm:px-6 py-4 sm:py-6 space-y-5">
          {/* Header */}
          <div style={{ background: fichaColor }} className={`${fichaColor === "#F0BC1F" ? "text-[#16171D]" : "text-white"} rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2`}>
            <span className="text-[13px] font-bold flex items-center gap-2">
              {!tr.importado && "FICHA TECNICA DE"}
              <select
                value={tipoEst}
                onChange={e => setEstamparia((prev: any) => ({ ...prev, tipo: e.target.value }))}
                className="bg-white text-[var(--label-primary)] text-[12px] font-bold rounded-lg pl-2.5 pr-1.5 py-1 outline-none cursor-pointer shadow-sm"
                title="Tipo desta ficha — sai no título do PDF"
              >
                {TIPOS_EST.map(t => <option key={t} value={t}>{nomeTipoEstamparia(tr, t)}</option>)}
              </select>
              {tr.importado && "TECH PACK"}
            </span>
            <span className="text-[11px] font-semibold bg-white/15 px-3 py-0.5 rounded-full whitespace-nowrap">{tr((s => s.includes("REPILOTANDO") ? "REPILOTANDO PRODUÇÃO" : s.includes("PRODUÇÃO") || s.includes("PRODUCAO") ? "PRODUÇÃO" : s.includes("MOSTRUÁRIO") || s.includes("MOSTRUARIO") ? "MOSTRUÁRIO" : s.includes("CANCELADO") ? "CANCELADO" : "DESENVOLVIMENTO")((row.status || "").toUpperCase()))}</span>
            <span className="text-[12px]"><span className="text-white/50">{tr("Temporada")}</span> <span className="font-semibold ml-1">{temporadaVista}</span></span>
          </div>

          {/* Product info */}
          <div className="apple-card">
            <div className="grid grid-cols-1 sm:grid-cols-2">{([["Referência", row.ref], ["Descrição", row.desc], ["Operação", row.operacao], ["Fornecedor", row.fornecedor], ["Estilista", row.estilista], ["Grade", row.grade], ["Drop", row.drop], ["Tecido", row.tecido]] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}</div>
          </div>

          {/* Artes: a posição de cada uma é escolhida (frente, costas, lateral, tagless) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {(estamparia.artes || []).map((a: any, i: number) => ({ arte: a, ai: i })).filter((x: any) => x.arte.posicao !== "TAGLESS").map(({ arte, ai }: any) => isArteExtra(arte) ? (
              <div key={ai} className="space-y-2.5">
                <div style={{ background: fichaColor }} className="rounded-lg px-4 py-2 flex items-center gap-2" title="Título livre — clique para editar">
                  <input value={arte.tituloLocal || ""} onChange={e => updArte(ai, "tituloLocal", e.target.value.toUpperCase())} placeholder="TÍTULO (EX: MANUAL MEDIDAS)" className="flex-1 min-w-0 bg-transparent text-center text-[12px] font-bold tracking-wide uppercase text-white placeholder:text-white/60 outline-none" />
                  <button type="button" onClick={() => removeArte(ai)} title="Remover este bloco" className="w-6 h-6 shrink-0 rounded-full bg-white/15 hover:bg-white/30 flex items-center justify-center transition-colors"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                </div>
                <div className={`apple-card bg-[var(--bg-secondary)] aspect-[4/3] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `local-${ai}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                  onClick={() => triggerEstImg("arteLocal", String(ai))}
                  onDragOver={e => { e.preventDefault(); setDragOver(`local-${ai}`); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={e => dropEstImg(e, "arteLocal", String(ai))}>
                  {arte.imagemLocal ? <img src={arte.imagemLocal} alt={arte.tituloLocal || "Extra"} className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}
                  {arte.imagemLocal && <button onClick={e => { e.stopPropagation(); deleteEstImg("arteLocal", String(ai), arte.imagemLocal); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                </div>
                <textarea value={arte.localizacao || ""} onChange={e => updArte(ai, "localizacao", e.target.value)} placeholder="Texto (opcional)..." rows={3} className="apple-input w-full resize-none text-[12px]" />
              </div>
            ) : (
              <div key={ai} className="space-y-2.5">
                <div style={{ background: fichaColor }} className="text-white rounded-lg px-4 py-2 flex items-center justify-center gap-2">
                  <span className="text-[12px] font-bold tracking-wide">{tr(lavanderia ? "LAVAGEM" : "ARTE")}</span>
                  <select value={arte.posicao || ""} onChange={e => updArte(ai, "posicao", e.target.value)} className="bg-white text-[var(--label-primary)] text-[12px] font-bold rounded-lg pl-2.5 pr-1.5 py-1 outline-none cursor-pointer shadow-sm" title="Posição desta arte — muda o título no PDF">
                    {POSICOES_ARTE.map(pos => <option key={pos} value={pos}>{tr(pos)}</option>)}
                  </select>
                  <button type="button" onClick={() => removeArte(ai)} title="Remover este bloco" className="ml-1 w-6 h-6 rounded-full bg-white/15 hover:bg-white/30 flex items-center justify-center transition-colors"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                </div>
                <div className={`apple-card bg-[var(--bg-secondary)] aspect-[4/3] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `arte-${ai}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                  onClick={() => triggerEstImg("arte", String(ai))}
                  onDragOver={e => { e.preventDefault(); setDragOver(`arte-${ai}`); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={e => dropEstImg(e, "arte", String(ai))}>
                  {arte.imagem ? <img src={arte.imagem} alt={`Arte ${arte.posicao}`} className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}
                  {arte.imagem && <button onClick={e => { e.stopPropagation(); deleteEstImg("arte", String(ai), arte.imagem); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                </div>
                <input type="text" value={arte.largura} onChange={e => updArte(ai, "largura", e.target.value)} placeholder="Ex: 34CM LARG." className="apple-input w-full text-[12px]" />
                <div style={{ background: fichaColor }} className="rounded-lg px-4 py-2" title="Título livre — clique para editar (vazio usa o padrão)"><input value={arte.tituloLocal || ""} onChange={e => updArte(ai, "tituloLocal", e.target.value.toUpperCase())} placeholder={`${tr(lavanderia ? "LOCALIZAÇÃO LAVAGEM" : "LOCALIZAÇÃO ARTE")} ${tr(arte.posicao)}`} className="w-full bg-transparent text-center text-[12px] font-bold tracking-wide uppercase text-white placeholder:text-white outline-none focus:placeholder:text-white/50" /></div>
                <div className={`apple-card bg-[var(--bg-secondary)] aspect-[4/3] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `local-${ai}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                  onClick={() => triggerEstImg("arteLocal", String(ai))}
                  onDragOver={e => { e.preventDefault(); setDragOver(`local-${ai}`); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={e => dropEstImg(e, "arteLocal", String(ai))}>
                  {arte.imagemLocal ? <img src={arte.imagemLocal} alt={`Localização ${arte.posicao}`} className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}
                  {arte.imagemLocal && <button onClick={e => { e.stopPropagation(); deleteEstImg("arteLocal", String(ai), arte.imagemLocal); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                </div>
                <textarea value={arte.localizacao} onChange={e => updArte(ai, "localizacao", e.target.value)} placeholder={lavanderia ? "Descreva a lavagem..." : "Descreva a localização da estampa..."} rows={3} className="apple-input w-full resize-none text-[12px]" />
              </div>
            ))}
          </div>
          <button type="button" onClick={addArte} className="apple-btn-secondary w-full text-[12px] py-2">+ Adicionar campo extra</button>

          {/* TAGLESS */}
          {(() => { const tgi = (estamparia.artes || []).findIndex((a: any) => a.posicao === "TAGLESS"); if (tgi < 0) return null; const tg = estamparia.artes[tgi]; return (
            <div className="space-y-2.5">
              <div style={{ background: fichaColor }} className="text-white rounded-lg px-4 py-2 flex items-center justify-center gap-2">
                <span className="text-[12px] font-bold tracking-wide">{tr("ARTE")}</span>
                <select value={tg.posicao || ""} onChange={e => updArte(tgi, "posicao", e.target.value)} className="bg-white text-[var(--label-primary)] text-[12px] font-bold rounded-lg pl-2.5 pr-1.5 py-1 outline-none cursor-pointer shadow-sm" title="Posição desta arte — muda o título no PDF">
                  {POSICOES_ARTE.map(pos => <option key={pos} value={pos}>{tr(pos)}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className={`apple-card bg-[var(--bg-secondary)] aspect-[3/2] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `arte-${tgi}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                  onClick={() => triggerEstImg("arte", String(tgi))}
                  onDragOver={e => { e.preventDefault(); setDragOver(`arte-${tgi}`); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={e => dropEstImg(e, "arte", String(tgi))}>
                  {tg.imagem ? <img src={tg.imagem} alt="Tagless" className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}
                  {tg.imagem && <button onClick={e => { e.stopPropagation(); deleteEstImg("arte", String(tgi), tg.imagem); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                </div>
                <div className="space-y-2">
                  <input type="text" value={tg.largura} onChange={e => updArte(tgi, "largura", e.target.value)} placeholder="Ex: 5,5CM" className="apple-input w-full text-[12px]" />
                  <div style={{ background: fichaColor }} className="rounded-lg px-4 py-2" title="Título livre — clique para editar (vazio usa o padrão)"><input value={tg.tituloLocal || ""} onChange={e => updArte(tgi, "tituloLocal", e.target.value.toUpperCase())} placeholder={tr("LOCALIZAÇÃO ARTE TAGLESS")} className="w-full bg-transparent text-center text-[12px] font-bold tracking-wide uppercase text-white placeholder:text-white outline-none focus:placeholder:text-white/50" /></div>
                  <div className={`apple-card bg-[var(--bg-secondary)] aspect-[3/2] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `local-${tgi}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                    onClick={() => triggerEstImg("arteLocal", String(tgi))}
                    onDragOver={e => { e.preventDefault(); setDragOver(`local-${tgi}`); }}
                    onDragLeave={() => setDragOver(null)}
                    onDrop={e => dropEstImg(e, "arteLocal", String(tgi))}>
                    {tg.imagemLocal ? <img src={tg.imagemLocal} alt="Localização TAGLESS" className="w-full h-full object-contain p-3" /> : <div className="text-center"><svg className="mx-auto mb-2 text-[var(--label-quaternary)]" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[13px] text-[var(--label-tertiary)]">Arrastar aqui ou clique</p></div>}
                    {tg.imagemLocal && <button onClick={e => { e.stopPropagation(); deleteEstImg("arteLocal", String(tgi), tg.imagemLocal); }} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                  </div>
                  <textarea value={tg.localizacao} onChange={e => updArte(tgi, "localizacao", e.target.value)} placeholder="Ex: Tagless centralizado na parte interna das costas a 1,5cm do cobre gola" rows={3} className="apple-input w-full resize-none text-[12px]" />
                </div>
              </div>
            </div>
          ); })()}

          {/* Técnicas de Estamparia */}
          <div style={{ borderTop: `2px solid ${fichaColor}` }} className="pt-5">
            <div style={{ background: fichaColor }} className="text-white rounded-xl px-5 py-3 flex items-center justify-between mb-4"><span className="text-[13px] font-bold">{tr("TÉCNICA DE ESTAMPARIA")}</span></div>
            <div className="apple-card overflow-x-auto">
              <table className="plm-table">
                <thead><tr>
                  <th className="text-center w-10">#</th>
                  <th className="min-w-[180px]">{tr("Técnica de Estamparia")}</th>
                  {Array.from({length: numVars}, (_, i) => { const cor = tec[0]?.cores?.[i]; const pal = cor ? COR_PALETTE[cor] : null; return (<th key={i} className="text-center w-[110px]">Variante {String(i+1).padStart(2,"0")}{cor && canceladasLine.includes(cor) && <div className="mt-1 mx-auto w-fit rounded px-1.5 py-0.5 text-[9px] font-bold text-white bg-[#D3342E]" title="Cancelada no LINE — não sai no PDF">CANCELADA LINE</div>}{cor ? <div className="mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold" style={pal ? { background: pal.bg, color: pal.text } : { background: "var(--bg-tertiary)", color: "var(--label-secondary)" }}>{cor}</div> : null}</th>); })}
                  <th className="w-8"></th>
                </tr></thead>
                <tbody>{(estamparia.tecnicas || []).map((t: any, i: number) => (
                  <tr key={i}>
                    <td className="text-center font-bold text-[var(--label-secondary)]">{i + 1}</td>
                    <td className="px-1 py-1.5"><select value={t.tecnica} onChange={e => updTecnica(i, "tecnica", e.target.value)} className="w-full text-[12px] px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] outline-none focus:border-[var(--system-blue)]"><option value="">Selecionar técnica</option>{TECNICAS_OPTS.map(o => <option key={o} value={o}>{o}</option>)}</select></td>
                    {(["var01", "var02", "var03", "var04", "var05", "var06"] as const).slice(0, numVars).map(k => (
                      <td key={k} className="px-1 py-1.5"><input type="text" value={t[k] || ""} onChange={e => updTecnica(i, k, e.target.value)} placeholder="Cor / Pantone" className="w-full text-[12px] text-center px-2 py-1.5 rounded-lg border border-[var(--separator-opaque)] outline-none focus:border-[var(--system-blue)]" /></td>
                    ))}
                    <td className="text-center"><button onClick={() => removeTecnica(i)} className="text-[var(--label-quaternary)] hover:text-[var(--system-red)] text-[16px]">×</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <button onClick={addTecnica} className="apple-btn-secondary mt-3">+ Adicionar técnica</button>
          </div>

          {/* Simulações e Fotos por Variante */}
          <div style={{ borderTop: `2px solid ${fichaColor}` }} className="pt-5">
            <div style={{ background: fichaColor }} className="text-white rounded-xl px-5 py-3 flex items-center justify-between mb-4"><span className="text-[13px] font-bold">{tr("SIMULAÇÕES E FOTOS")}</span></div>
            <div className="space-y-5">
              {(["var01", "var02", "var03", "var04", "var05", "var06"] as const).slice(0, numVars).map((vk, vi) => {
                const corName = tec[0]?.cores?.[vi] || "";
                const sim = estamparia.simulacoes?.[vk] || { nome: "", imgSim: "", imgFoto: "", status: "" };
                return (
                  <div key={vk} className="apple-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="text-[14px] font-bold">Variante {String(vi + 1).padStart(2, "0")}</span>
                        {corName && (() => { const pal = COR_PALETTE[corName]; return <span className="text-[12px] font-bold px-3 py-0.5 rounded-full" style={pal ? { background: pal.bg, color: pal.text } : { background: "var(--bg-secondary)", color: "var(--label-secondary)" }}>{corName}</span>; })()}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          ["APROVADA IDEM PILOTO",             "Aprov. Idem Piloto",  "bg-[rgba(52,199,89,0.14)] text-[#248a3d] border-[rgba(52,199,89,0.25)]"],
                          ["LIBERADA DIRETO MOSTRUÁRIO",       "Liberada Direto",     "bg-[rgba(255,149,0,0.15)] text-[#9a5000] border-[rgba(255,149,0,0.35)]"],
                          ["APROVADA IDEM MOSTRUÁRIO",         "Aprov. Idem Mostr.",  "bg-[rgba(52,199,89,0.14)] text-[#248a3d] border-[rgba(52,199,89,0.25)]"],
                          ["COR NOVA - ENVIAR BANDEIRA",       "Cor Nova",            "bg-[rgba(255,149,0,0.15)] text-[#9a5000] border-[rgba(255,149,0,0.35)]"],
                          ["REPROVADA - ENVIAR BANDEIRA CORRIGIDA", "Reprovada",      "bg-[rgba(255,59,48,0.12)] text-[#d70015] border-[rgba(255,59,48,0.25)]"],
                        ] as [string, string, string][]).map(([val, label, cls]) => (
                          <button key={val} onClick={() => updSim(vk, "status", sim.status === val ? "" : val)} className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${sim.status === val ? cls : "border-[var(--separator-opaque)] text-[var(--label-quaternary)] bg-transparent hover:border-[var(--label-tertiary)]"}`}>{tr(label)}</button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Simulação")}</div>
                        <div className={`apple-card bg-[var(--bg-secondary)] aspect-[4/3] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `sim-${vk}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                          onClick={() => triggerEstImg("sim", vk)}
                          onDragOver={e => { e.preventDefault(); setDragOver(`sim-${vk}`); }}
                          onDragLeave={() => setDragOver(null)}
                          onDrop={e => dropEstImg(e, "sim", vk)}>
                          {sim.imgSim ? <img src={sim.imgSim} alt={`Simulação ${vk}`} className="w-full h-full object-contain p-2" /> : <div className="text-center"><svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg><p className="text-[12px] text-[var(--label-tertiary)]">Arrastar ou clique</p></div>}
                          {sim.imgSim && <button onClick={e => { e.stopPropagation(); deleteEstImg("sim", vk, sim.imgSim); }} className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center"><svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Foto")}</div>
                        <div className={`apple-card bg-[var(--bg-secondary)] aspect-[4/3] flex items-center justify-center cursor-pointer hover:border-[var(--system-blue)] relative overflow-hidden transition-colors ${dragOver === `foto-${vk}` ? "border-[var(--system-blue)] bg-blue-50/40" : ""}`}
                          onClick={() => triggerEstImg("foto", vk)}
                          onDragOver={e => { e.preventDefault(); setDragOver(`foto-${vk}`); }}
                          onDragLeave={() => setDragOver(null)}
                          onDrop={e => dropEstImg(e, "foto", vk)}>
                          {sim.imgFoto ? <img src={sim.imgFoto} alt={`Foto ${vk}`} className="w-full h-full object-contain p-2" /> : <div className="text-center"><svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg><p className="text-[12px] text-[var(--label-tertiary)]">Arrastar ou clique</p></div>}
                          {sim.imgFoto && <button onClick={e => { e.stopPropagation(); deleteEstImg("foto", vk, sim.imgFoto); }} className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center"><svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Observações */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] mb-2">{tr("Observações")}</div>
            <textarea value={estamparia.observacoes || ""} onChange={e => setEstamparia((prev: any) => ({ ...prev, observacoes: e.target.value }))} placeholder="Observações de estamparia..." rows={3} className="apple-input w-full resize-none" />
          </div>

          {/* Hidden file input for estamparia uploads */}
          <input ref={estImgRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleEstImg} />
        </div>)}

        {/* ═══ LIBERAÇÃO ═══ */}
        {tab === "liberacao" && (<div className="px-3 sm:px-6 py-4 sm:py-6 space-y-5">
          <div style={{ background: modelagemColor }} className="text-white rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[13px] font-bold">{tr("TABELA DE MEDIDAS — LIBERAÇÃO DE")} {tr(_s.includes('PRODUÇÃO') || _s.includes('PRODUCAO') ? 'PRODUÇÃO' : _s.includes('MOSTRUÁRIO') || _s.includes('MOSTRUARIO') ? 'MOSTRUÁRIO' : 'DESENVOLVIMENTO')}</span><span className="text-[12px]"><span className="text-white/50">{tr("Temporada")}</span> <span className="font-semibold ml-1">{temporadaVista}</span></span></div>
          <div className="apple-card"><div className="grid grid-cols-1 sm:grid-cols-2">{([["Referência", row.ref], ["Descrição", row.desc], ["Tabela base", tm], ["Tamanho", gradBase || "—"], ["Tecido", row.tecido], ["Fornecedor", row.fornecedor], ["Estilista", row.estilista], ["Grade", row.grade]] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}</div></div>

          {/* Foto do produto — frente e costas lado a lado */}
          <div className="apple-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] mb-3">{tr("Foto do produto")}</div>
            <input ref={frenteRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => hi(e, "imagem_frente", setImgFrente, imgFrente)} />
            <input ref={costasRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => hi(e, "imagem_costas", setImgCostas, imgCostas)} />
            <div className="grid grid-cols-2 gap-4">
              {([["Frente", imgFrente, setImgFrente, frenteRef, "imagem_frente", fotoTeceo?.frente], ["Costas", imgCostas, setImgCostas, costasRef, "imagem_costas", fotoTeceo?.costas]] as [string, string|null, (v:any)=>void, any, string, string|null|undefined][]).map(([lbl, url, setter, ref, field, teceo]) => (
                <div key={field}>
                  <div className="text-[11px] font-medium text-[var(--label-tertiary)] mb-1.5 text-center">{lbl}</div>
                  <div onClick={() => ref.current?.click()} className="relative border border-[var(--separator)] rounded-xl overflow-hidden cursor-pointer hover:border-[var(--system-blue)] transition-colors aspect-[3/4] flex items-center justify-center bg-[var(--bg-secondary)]">
                    {url
                      ? <img src={url} alt={lbl} className="w-full h-full object-contain" />
                      : teceo
                      ? <><img src={teceo} alt={lbl} className="w-full h-full object-contain" /><span className="absolute bottom-1.5 left-1.5 right-1.5 text-center text-[10px] text-white bg-black/50 rounded-md px-1.5 py-0.5 truncate">Catálogo Teceo{fotoTeceo?.cor ? ` · ${fotoTeceo.cor}` : ""}</span></>
                      : <div className="text-center text-[var(--label-quaternary)]"><svg className="mx-auto mb-1" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><span className="text-[11px]">Adicionar foto</span></div>}
                    {url && <button onClick={e => { e.stopPropagation(); setter(null); if (fichaId) saveFichaImagem(fichaId, field, ""); }} className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center" title="Remover"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Estágio da ficha — escolhido à mão.
              Antes era deduzido do status do SKU, e deduzir errava: aprovar
              uma prova de mostruário pintava a ficha de verde de produção.
              Aqui quem monta a ficha diz o que ela é, e a tarja do PDF e o
              status automático da liberação seguem essa escolha. */}
          <div className="apple-card px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Estágio da ficha")}</span>
            <div className="flex flex-wrap gap-2">
              {([
                ["DESENVOLVIMENTO", "Desenvolvimento", "bg-[rgba(68,100,175,0.12)] text-[#3655EA] border-[rgba(68,100,175,0.35)]"],
                ["MOSTRUÁRIO",      "Mostruário",      "bg-[rgba(237,202,53,0.22)] text-[#856500] border-[rgba(237,202,53,0.55)]"],
                ["PRODUÇÃO",        "Produção",        "bg-[rgba(45,181,100,0.15)] text-[#1a7a35] border-[rgba(45,181,100,0.4)]"],
              ] as [string, string, string][]).map(([val, label, cls]) => (
                <button key={val} onClick={() => setEstagio(prev => prev === val ? "" : val)}
                  className={`px-3.5 py-1 rounded-full text-[12px] font-semibold border transition-all ${estagio === val ? cls : "bg-transparent text-[var(--label-tertiary)] border-[var(--separator-opaque)] hover:border-[var(--label-tertiary)]"}`}>
                  {tr(label)}
                </button>
              ))}
            </div>
          </div>

          <div className="apple-card px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Status da liberação")}</span>
            <div className="flex flex-wrap gap-2">
              {([
                ["AGUARDANDO PROVA",       "Aguardando prova",    "bg-[rgba(68,100,175,0.12)] text-[#3655EA] border-[rgba(68,100,175,0.3)]"],
                ["REPROVADO",              "Reprovado",           "bg-[rgba(255,59,48,0.12)] text-[#d70015] border-[rgba(255,59,48,0.25)]"],
                ["APROVADO COM RESTRIÇÃO", "Aprov. c/ restrição", "bg-[rgba(255,204,0,0.18)] text-[#856500]  border-[rgba(255,204,0,0.35)]"],
                ["APROVADO",              "Aprovado",            "bg-[rgba(52,199,89,0.14)] text-[#248a3d] border-[rgba(52,199,89,0.25)]"],
              ] as [string, string, string][]).map(([val, label, cls]) => (
                <button key={val} onClick={() => setStatusLib(prev => prev === val ? "" : val)}
                  className={`px-3.5 py-1 rounded-full text-[12px] font-semibold border transition-all ${statusLib === val ? cls : "border-[var(--separator-opaque)] text-[var(--label-quaternary)] bg-transparent hover:border-[var(--label-tertiary)]"}`}>
                  {tr(label)}
                </button>
              ))}
            </div>
          </div>

          {!tm ? <div className="apple-card p-16 text-center"><p className="text-[16px] font-medium text-[var(--label-secondary)]">Nenhuma tabela selecionada</p></div> : (<>

            {/* Toggle tabela especial */}
            <div className="apple-card px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Tabela de medidas")}</span>
                {tEsp && <span className="text-[10px] font-bold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-full bg-[rgba(255,159,10,0.14)] text-[#c77c00]">{tr("Especial")}</span>}
              </div>
              <button onClick={toggleEsp} className={`px-3.5 py-1 rounded-full text-[12px] font-semibold border transition-all ${tEsp ? "bg-[rgba(255,159,10,0.14)] text-[#c77c00] border-[rgba(255,159,10,0.3)]" : "border-[var(--separator-opaque)] text-[var(--label-tertiary)] hover:border-[var(--label-secondary)]"}`}>
                {tEsp ? "Desativar especial" : "Ativar tabela especial"}
              </button>
            </div>

            {/* Tabela de medidas (pontos) */}
            <div className="apple-card overflow-x-auto"><table className="plm-table"><thead>
              {/* Linha 1: labels PROVA */}
              <tr>
                <th colSpan={3} className="border-b-0" />
                {(["p1","p2","p3"] as const).map((pk, pi) => {
                  const info = provaInfo[pk] || { data: "", status: "" };
                  const st = info.status;
                  const isBlue = pi === 0;
                  const stBg = st === "REPROVADO" ? "rgba(234,47,70,0.10)" : st === "LIBERADO" ? "rgba(45,181,100,0.10)" : st === "LIBERADO C/ RESTRIÇÃO" ? "rgba(237,202,53,0.12)" : "rgba(68,100,175,0.08)";
                  const stColor = st === "REPROVADO" ? "#D3342E" : st === "LIBERADO" ? "#138350" : st === "LIBERADO C/ RESTRIÇÃO" ? "#7A5C00" : "#3655EA";
                  const stBorder = st === "REPROVADO" ? "rgba(234,47,70,0.35)" : st === "LIBERADO" ? "rgba(45,181,100,0.35)" : st === "LIBERADO C/ RESTRIÇÃO" ? "rgba(237,202,53,0.5)" : "rgba(68,100,175,0.3)";
                  return (
                    <th key={pk} colSpan={2} className={`border-b border-l border-[var(--separator-opaque)] py-0 !font-semibold text-[11px] tracking-[0.06em] uppercase ${isBlue ? "!text-[var(--system-blue)] !bg-[rgba(0,122,255,0.04)] border-blue-100" : "text-[var(--label-secondary)]"}`}>
                      <div className="flex flex-col items-center gap-1.5 px-3 py-2.5">
                        <span className="text-[11px] font-bold tracking-[0.08em]">{rotuloProva(tr, pi + 1)}</span>
                        <input
                          type="text"
                          value={dataProvaDraft[pk] ?? (info.data ? info.data.split('-').reverse().join('/') : "")}
                          onChange={e => {
                            // aceita DD/MM/AAAA e converte para YYYY-MM-DD internamente
                            const raw = e.target.value.replace(/\D/g, '').slice(0, 8);
                            let display = raw;
                            if (raw.length > 4) display = raw.slice(0, 2) + '/' + raw.slice(2, 4) + '/' + raw.slice(4);
                            else if (raw.length > 2) display = raw.slice(0, 2) + '/' + raw.slice(2);
                            setDataProvaDraft(prev => ({ ...prev, [pk]: display }));
                            const iso = raw.length === 8 ? `${raw.slice(4)}-${raw.slice(2, 4)}-${raw.slice(0, 2)}` : "";
                            setProvaInfo(prev => ({ ...prev, [pk]: { ...info, data: iso } }));
                          }}
                          // Ao sair do campo, descarta o rascunho: volta a exibir o que foi
                          // efetivamente salvo (data incompleta não é guardada).
                          onBlur={() => setDataProvaDraft(prev => { const n = { ...prev }; delete n[pk]; return n; })}
                          placeholder="DD/MM/AAAA"
                          className="w-full text-[11px] tabnum border border-[var(--separator-opaque)] rounded-lg px-2 py-1.5 outline-none focus:border-[var(--system-blue)] text-center bg-[var(--bg-primary)] font-normal"
                        />
                        <select
                          value={st}
                          onChange={e => setProvaInfo(prev => ({ ...prev, [pk]: { ...info, status: e.target.value } }))}
                          style={{ background: stBg, color: stColor, borderColor: stBorder }}
                          className="w-full text-[11px] font-semibold rounded-lg px-2 py-1.5 outline-none border cursor-pointer"
                        >
                          <option value="">Status...</option>
                          <option value="AGUARDANDO PROVA">{tr("Aguardando prova")}</option>
                          <option value="LIBERADO">{tr("Liberado")}</option>
                          <option value="LIBERADO C/ RESTRIÇÃO">{tr("Liberado c/ restrição")}</option>
                          <option value="REPROVADO">{tr("Reprovado")}</option>
                        </select>
                        <select
                          value={(info as any).tipo || ""}
                          onChange={e => setProvaInfo(prev => ({ ...prev, [pk]: { ...info, tipo: e.target.value } }))}
                          className="w-full text-[11px] rounded-lg px-2 py-1.5 outline-none border border-[var(--separator-opaque)] cursor-pointer bg-[var(--bg-primary)] text-[var(--label-primary)]"
                        >
                          <option value="">Tipo de prova...</option>
                          <option value="MOSTRUÁRIO">Mostruário</option>
                          <option value="PRODUÇÃO">Produção</option>
                        </select>
                      </div>
                    </th>
                  );
                })}
                <th className="border-b-0" />
              </tr>
              {/* Linha 2: sub-cabeçalhos de coluna */}
              <tr>
                <th className="text-center w-12">{tr("Cód")}</th>
                <th>{tr("Descrição")}</th>
                <th className="text-center w-16">{tEsp ? <span className="text-[var(--system-orange)]">Tabela{gradBase ? ` (tam. ${gradBase})` : ""}</span> : `Tabela${gradBase ? ` (tam. ${gradBase})` : ""}`}</th>
                <th className="text-center w-24 !bg-[rgba(0,122,255,0.04)] !text-[var(--system-blue)] border-l border-[var(--separator-opaque)]">{tr("Medida")}</th>
                <th className="text-center w-24 !bg-[rgba(0,122,255,0.04)] !text-[var(--system-blue)]">{tr("Diferença")}</th>
                <th className="text-center w-24 border-l border-[var(--separator-opaque)]">{tr("Medida")}</th><th className="text-center w-24">{tr("Diferença")}</th>
                <th className="text-center w-24 border-l border-[var(--separator-opaque)]">{tr("Medida")}</th><th className="text-center w-24">{tr("Diferença")}</th>
                <th className="text-center w-28 border-l border-[var(--separator-opaque)]">{tr("Tolerância")}</th>
              </tr>
            </thead><tbody>{ptsAtivo.map((p: any, pi: number) => { const v = pv[p.cod] || { p1: "", p2: "", p3: "" }; return (<tr key={p.cod}>
              <td className="text-center font-bold text-[var(--label-secondary)] px-3">{p.cod}</td>
              <td className="font-medium px-3">{traduzirPontoMedida(tr, p.desc)}</td>
              <td className={`text-center tabnum font-semibold px-1 ${tEsp ? "bg-[rgba(255,159,10,0.04)]" : ""}`}>{tEsp
                ? <input type="text" value={p.tabela} onChange={e => updPtsEsp(pi, "tabela", e.target.value)} className="w-14 text-center text-[13px] tabnum border border-[rgba(255,159,10,0.4)] rounded-md px-1 py-1 outline-none focus:border-[var(--system-orange)] bg-[rgba(255,159,10,0.04)]" />
                : p.tabela
              }</td>
              {(["p1", "p2", "p3"] as const).map(pk => { const val = v[pk]; const d = gd(p.tabela, val); const cl = gc(p.tabela, val); return [<td key={pk} className={`px-1 py-1 border-l border-[var(--separator-opaque)] ${pk === "p1" ? "bg-[rgba(0,122,255,0.02)]" : ""}`}><input id={`ficha-prova-${pk}-${pi}`} type="text" value={val} onChange={e => { setPv(prev => ({ ...prev, [p.cod]: { ...v, [pk]: e.target.value } })); }} onKeyDown={e => focusCampoAbaixo(e, `ficha-prova-${pk}-${pi + 1}`)} className="w-14 text-center text-[13px] tabnum border border-[var(--separator-opaque)] rounded-md px-1 py-1 outline-none focus:border-[var(--system-blue)]" placeholder="—" /></td>, <td key={pk + "d"} className={`text-center tabnum text-[12px] ${cl} ${!cl && pk === "p1" ? "bg-[rgba(0,122,255,0.02)]" : ""}`}>{d || "—"}</td>]; })}
              <td className="text-center text-[12px] text-[var(--label-secondary)] px-2 border-l border-[var(--separator-opaque)]">{p.tol}</td>
            </tr>); })}</tbody></table></div>

            {/* Graduação — só para produção aprovada */}
            {gradAtivo.length > 0 && isProd && (statusLib === "APROVADO" || statusLib === "APROVADO COM RESTRIÇÃO") && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">Graduação — {tEsp ? "Especial" : tm}{row.grade ? ` · grade ${row.grade}` : ""}</span>
                  {tEsp && <span className="text-[10px] text-[var(--system-orange)]">Edite {gradBase} — os outros tamanhos são calculados</span>}
                </div>
                <div className="apple-card overflow-hidden overflow-x-auto">
                  <table className="plm-table">
                    <thead><tr>
                      <th>{tr("Descrição")}</th>
                      {gradTamanhos.map(t => (
                        <th key={t} className={`text-center w-16 ${t === gradBase ? "!bg-[rgba(0,122,255,0.06)] !text-[var(--system-blue)]" : ""}`}>{t}</th>
                      ))}
                      <th className="text-center w-24">{tr("Tolerância")}</th>
                    </tr></thead>
                    <tbody>{gradAtivo.map((g: any, i: number) => (
                      <tr key={i}>
                        <td className="font-medium px-3">{traduzirPontoMedida(tr, g.desc)}</td>
                        {gradTamanhos.map(t => (
                          t === gradBase ? (
                            <td key={t} className={`text-center tabnum font-bold px-1 ${tEsp ? "bg-[rgba(255,159,10,0.04)]" : "bg-[rgba(0,122,255,0.03)]"}`}>{tEsp
                              ? <input type="text" value={g.valores?.[t] ?? ""} onChange={e => updMedidaEsp(i, e.target.value)} className="w-14 text-center text-[13px] tabnum font-bold border border-[rgba(255,159,10,0.4)] rounded-md px-1 py-1 outline-none focus:border-[var(--system-orange)] bg-[rgba(255,159,10,0.04)]" />
                              : valorGrad(g, t)
                            }</td>
                          ) : (
                            <td key={t} className="text-center tabnum px-2" style={tEsp ? { background: "rgba(0,122,255,0.02)", color: "var(--label-tertiary)" } : {}}>{valorGrad(g, t)}</td>
                          )
                        ))}
                        <td className="text-center text-[12px] text-[var(--label-secondary)] px-2">{g.tol}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <p className="text-[11px] text-[var(--label-tertiary)] mt-2">{tEsp ? `Especial desta ficha: os demais tamanhos seguem as ampliações da tabela ${tm || "original"}, deslocadas pela medida de ${gradBase} que você informou. As tabelas do cadastro não são alteradas.` : `Tamanhos exibidos conforme a grade do produto. Base: ${gradBase}.`}</p>
              </div>
            )}
            {/* Fotos das Provas — 3 por prova */}
            {(() => {
              const sides: { key: "fotoFrente"|"fotoLado"|"fotoCostas"; label: string; side: "frente"|"lado"|"costas" }[] = [
                { key: "fotoFrente", label: "Frente", side: "frente" },
                { key: "fotoLado",   label: "Lado",   side: "lado"   },
                { key: "fotoCostas", label: "Costas", side: "costas" },
              ];
              return (
                <div className="apple-card p-4 space-y-4">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)]">{tr("Fotos das Provas")}</div>
                  {(["p1","p2","p3"] as const).map((pk, pi) => {
                    const info = provaInfo[pk] || {};
                    const hasAny = (info as any).fotoFrente || (info as any).fotoLado || (info as any).fotoCostas;
                    return (
                      <div key={pk}>
                        <div className="text-[11px] font-bold text-[var(--label-tertiary)] mb-2">Prova {pi+1}{provaInfo[pk]?.data ? ` — ${provaInfo[pk].data.split('-').reverse().join('/')}` : ""}</div>
                        <div className="grid grid-cols-3 gap-3">
                          {sides.map(({ key, label, side }) => {
                            const url = (info as any)[key] || "";
                            const dragKey = `${pk}_${side}`;
                            const isDragging = dragOver === dragKey;
                            return (
                              <div key={side} className="space-y-1">
                                <div className="text-[10px] font-semibold text-center text-[var(--label-tertiary)] uppercase tracking-[0.05em]">{label}</div>
                                <div
                                  className={`apple-card bg-[var(--bg-secondary)] aspect-square flex items-center justify-center cursor-pointer overflow-hidden relative transition-all ${isDragging ? "border-[var(--system-blue)] bg-[rgba(0,122,255,0.06)]" : "hover:border-[var(--system-blue)]"}`}
                                  onClick={() => { setFotoProvaTarget({ prova: pk, side }); fotoProvaRef.current?.click(); }}
                                  onDragOver={e => { e.preventDefault(); setDragOver(dragKey); }}
                                  onDragLeave={() => setDragOver(null)}
                                  onDrop={e => handleDropProva(e, pk, side)}
                                >
                                  {url ? (
                                    <>
                                      <img src={url} alt={`Prova ${pi+1} ${label}`} className="w-full h-full object-cover" />
                                      <button onClick={e => { e.stopPropagation(); setProvaInfo(prev => ({ ...prev, [pk]: { ...prev[pk], [key]: "" } })); }} className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center">
                                        <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                      </button>
                                    </>
                                  ) : (
                                    <div className="text-center p-2">
                                      <svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>
                                      <p className="text-[9px] text-[var(--label-quaternary)] leading-tight">Clique ou<br/>arraste</p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Vídeo da prova — ao lado das fotos, porque é o mesmo
                            momento de registro. No celular o seletor abre a
                            câmera já em modo vídeo (capture). */}
                        <div className="mt-2">
                          {videoEnvio?.prova === pk ? (
                            <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--system-blue)]">
                              <span className="whitespace-nowrap">{videoEnvio.fase === "reduzindo" ? "Reduzindo vídeo" : "Enviando vídeo"} {Math.round(videoEnvio.p * 100)}%</span>
                              <div className="h-1.5 w-28 rounded-full bg-[var(--fill-tertiary,#e5e5ea)] overflow-hidden">
                                <div className="h-full bg-[var(--system-blue)] transition-all" style={{ width: `${Math.round(videoEnvio.p * 100)}%` }} />
                              </div>
                            </div>
                          ) : (info as any).videoArquivo ? (
                            <div className="flex items-center gap-2 text-[12px]">
                              <a href={(info as any).videoArquivo} target="_blank" rel="noopener noreferrer"
                                 className="inline-flex items-center gap-1.5 font-semibold text-[var(--system-blue)] hover:underline">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
                                {tr("Vídeo da prova")}
                              </a>
                              <button onClick={() => setProvaInfo(prev => ({ ...prev, [pk]: { ...prev[pk], videoArquivo: "" } }))}
                                className="text-[var(--label-quaternary)] hover:text-[var(--system-red)]" title="Remover o vídeo">×</button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              <button disabled={!!videoEnvio} onClick={() => { setVideoProvaTarget(pk); setTimeout(() => videoProvaRef.current?.click(), 0); }}
                                className="text-[11px] font-medium text-[var(--label-quaternary)] hover:text-[var(--system-blue)] border border-dashed border-[var(--separator-opaque)] hover:border-[var(--system-blue)] rounded-lg px-2.5 py-1 transition-colors">
                                🎥 {tr("Gravar vídeo")}
                              </button>
                              <button disabled={!!videoEnvio} onClick={() => { setVideoProvaTarget(pk); setTimeout(() => videoProvaArquivoRef.current?.click(), 0); }}
                                className="text-[11px] font-medium text-[var(--label-quaternary)] hover:text-[var(--system-blue)] border border-dashed border-[var(--separator-opaque)] hover:border-[var(--system-blue)] rounded-lg px-2.5 py-1 transition-colors">
                                + {tr("Escolher vídeo")}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* Modo de medir — vem da tabela de medidas, somente leitura */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] mb-1.5">
                Modo de medir
                {row.tab_medidas && <span className="ml-1.5 font-normal normal-case text-[var(--label-tertiary)]">— {row.tab_medidas}</span>}
              </div>
              <div className="apple-card bg-[var(--bg-secondary)] flex items-center justify-center overflow-hidden min-h-[120px]">
                {imgModoMedir
                  ? <img src={imgModoMedir} alt="Modo de medir" className="w-full object-contain p-2" />
                  : <div className="text-center py-6">
                      <svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                      <p className="text-[11px] text-[var(--label-tertiary)]">
                        {row.tab_medidas ? "Adicione a imagem na aba Medidas" : "Produto sem tabela de medidas"}
                      </p>
                    </div>}
              </div>
            </div>

            {/* Modelo — Frente e Costas da última prova */}
            {(() => {
              const frenteAuto = provaInfo.p3?.fotoFrente || provaInfo.p2?.fotoFrente || provaInfo.p1?.fotoFrente || null;
              const costasAuto = provaInfo.p3?.fotoCostas || provaInfo.p2?.fotoCostas || provaInfo.p1?.fotoCostas || null;
              const isAuto = !imgModelo && (frenteAuto || costasAuto);
              return (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] mb-2">
                    Modelo
                    {isAuto && <span className="ml-2 text-[10px] font-normal text-[var(--label-tertiary)] normal-case">(da última prova)</span>}
                  </div>
                  {imgModelo ? (
                    /* Imagem do campo "modelo": vem da prancheta MODELO do Illustrator
                       ou de um envio feito aqui. Antes ela era gravada no banco mas
                       nunca aparecia — este bloco só mostrava as fotos da prova. */
                    <div className="relative">
                      <div onClick={() => mrr.current?.click()} title="Clique para trocar"
                        className="apple-card bg-[var(--bg-secondary)] overflow-hidden cursor-pointer hover:border-[var(--system-blue)] transition-colors flex items-center justify-center min-h-[220px]">
                        <img src={imgModelo} alt="Imagem do modelo" className="w-full h-full object-contain p-1" />
                      </div>
                      <button onClick={e => { e.stopPropagation(); deleteImgModelo(); }} title="Remover"
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      </button>
                    </div>
                  ) : (<>
                  <div className="grid grid-cols-2 gap-3">
                    {/* Frente */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-center text-[var(--label-tertiary)] uppercase tracking-[0.05em]">{tr("Frente")}</div>
                      <div className="apple-card bg-[var(--bg-secondary)] aspect-[3/4] flex items-center justify-center overflow-hidden">
                        {frenteAuto
                          ? <img src={frenteAuto} alt="Modelo Frente" className="w-full h-full object-contain p-1" />
                          : <div className="text-center"><svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><p className="text-[10px] text-[var(--label-quaternary)]">{tr("Sem foto")}</p></div>
                        }
                      </div>
                    </div>
                    {/* Costas */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-center text-[var(--label-tertiary)] uppercase tracking-[0.05em]">{tr("Costas")}</div>
                      <div className="apple-card bg-[var(--bg-secondary)] aspect-[3/4] flex items-center justify-center overflow-hidden">
                        {costasAuto
                          ? <img src={costasAuto} alt="Modelo Costas" className="w-full h-full object-contain p-1" />
                          : <div className="text-center"><svg className="mx-auto mb-1 text-[var(--label-quaternary)]" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><p className="text-[10px] text-[var(--label-quaternary)]">{tr("Sem foto")}</p></div>
                        }
                      </div>
                    </div>
                  </div>
                  <button onClick={() => mrr.current?.click()} className="mt-2 text-[11px] font-medium text-[var(--system-blue)] hover:underline">
                    Adicionar imagem do modelo
                  </button>
                  </>)}
                  <input ref={mrr} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => hi(e, "imagem_modelo", setImgModelo, imgModelo)} />
                </div>
              );
            })()}
            <div className="space-y-3">{([1, 2, 3] as const).map(n => {
              const k = `p${n}` as "p1" | "p2" | "p3";
              const a = an[k] || { texto: "", video: "" };
              const pilRow = pil[n - 1] || { num: "", lacre: "", envio: "", receb: "", prova: "", status: "" };
              const bullets: string[] = a.texto ? a.texto.split('\n') : [""];
              const piStatus = provaInfo[k]?.status || "";
              const statusColor = piStatus.includes("REPROV") ? "text-[var(--system-red)]" : piStatus.includes("RESTR") ? "text-[var(--system-orange)]" : piStatus.includes("APROV") || piStatus.includes("LIBER") ? "text-[var(--system-green)]" : "text-[var(--label-secondary)]";
              return (
                <div key={n} className="apple-card p-4">
                  {/* Cabeçalho: Prova N + tipo */}
                  <div className="flex items-center gap-3 mb-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--label-secondary)] shrink-0">Prova {n}</div>
                    <select value={pilRow.num || ""} onChange={e => setPil(prev => prev.map((r, i) => i === n - 1 ? { ...r, num: e.target.value } : r))} className="apple-select text-[12px]">
                      <option value="">Tipo...</option>
                      {["Piloto 1","Piloto 2","Peça de Mostruário","Repilotagem 1","Repilotagem 2","Repilotagem 3"].map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                  {/* Tópicos / bullets */}
                  <div className="space-y-1.5 mb-3">
                    {bullets.map((line, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-[var(--label-tertiary)] text-[13px] select-none shrink-0">•</span>
                        <input type="text" value={line} onChange={e => {
                          const nb = [...bullets]; nb[i] = e.target.value;
                          setAn(prev => ({ ...prev, [k]: { ...a, texto: nb.join('\n') } }));
                        }} placeholder="Anotação..." className="apple-input flex-1 text-[12px]" />
                        {bullets.length > 1 && (
                          <button onClick={() => {
                            const nb = bullets.filter((_, j) => j !== i);
                            setAn(prev => ({ ...prev, [k]: { ...a, texto: nb.join('\n') } }));
                          }} className="text-[var(--label-tertiary)] hover:text-[var(--system-red)] text-[16px] leading-none shrink-0">×</button>
                        )}
                      </div>
                    ))}
                    <button onClick={() => setAn(prev => ({ ...prev, [k]: { ...a, texto: a.texto ? a.texto + '\n' : '\n' } }))} className="text-[11px] text-[var(--system-blue)] font-medium ml-5 mt-0.5">+ Adicionar tópico</button>
                  </div>
                  {/* Campos de pilotagem */}
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <div className="text-[10px] text-[var(--label-tertiary)] mb-1 uppercase tracking-wide">{tr("Nº Lacre")}</div>
                      <input type="text" value={pilRow.lacre || ""} onChange={e => setPil(prev => prev.map((r, i) => i === n - 1 ? { ...r, lacre: e.target.value } : r))} className="apple-input w-full text-[12px]" placeholder="—" />
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--label-tertiary)] mb-1 uppercase tracking-wide">{tr("Data de Prova")}</div>
                      <div className="apple-input w-full text-[12px] text-[var(--label-secondary)]">{provaInfo[k]?.data ? provaInfo[k].data.split('-').reverse().join('/') : "—"}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--label-tertiary)] mb-1 uppercase tracking-wide">{tr("Status")}</div>
                      <div className={`apple-input w-full text-[12px] font-semibold ${statusColor}`}>{piStatus || "—"}</div>
                    </div>
                  </div>
                </div>
              );
            })}</div>
          </>)}
        </div>)}

        {/* ═══ GRADUAÇÃO DE PRODUÇÃO ═══ */}
        {tab === "graduacao" && isProd && (statusLib === "APROVADO" || statusLib === "APROVADO COM RESTRIÇÃO") && (() => {
          // A base da graduação é a medida da TABELA BASE — não a medida
          // aferida na prova. A prova registra o que veio da peça piloto; a
          // graduação parte do que a tabela define para o tamanho base.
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
          const gradColor = statusLib === "APROVADO COM RESTRIÇÃO" ? "#f97316" : "#138350";
          return (
          <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-5">
            {/* Header */}
            <div style={{ background: gradColor }} className="text-white rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-bold tracking-[0.04em]">{tr("GRADUAÇÃO DE PRODUÇÃO")}</span>
              <span className="text-[11px] font-semibold bg-white/15 px-3 py-0.5 rounded-full">{tr(statusLib)}</span>
              <span className="text-[12px]"><span className="text-white/60">{tr("Temporada")}</span> <span className="font-semibold ml-1">{temporadaVista}</span></span>
            </div>

            {/* Info */}
            <div className="apple-card">
              <div className="grid grid-cols-2 sm:grid-cols-3">
                {([
                  ["Referência", row.ref],
                  ["Descrição", row.desc],
                  ["Operação", row.operacao],
                  ["Fornecedor", row.fornecedor],
                  ["Estilista", row.estilista],
                  ["Grade", row.grade],
                  ["Grupo", row.grupo],
                  ["Tabela Base", tm],
                  ["Tamanho", gradBase || "—"],
                  ["Tecido", row.tecido],
                  ["Composição", row.composicao],
                ] as [string, any][]).map(([l, v]) => <F key={l} l={tr(l)} v={v} />)}
              </div>
            </div>

            {/* Tabela de Graduação */}
            {gradAtivo.length === 0 ? (
              <div className="apple-card p-16 text-center"><p className="text-[15px] font-medium text-[var(--label-secondary)]">Nenhuma graduação cadastrada para esta tabela</p></div>
            ) : (
              <div className="apple-card overflow-x-auto">
                <table className="plm-table">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="text-left min-w-[180px]">{tr("Descrição")}</th>
                      <th colSpan={gradTamanhos.length} className="text-center bg-[rgba(45,181,100,0.08)] text-[#2a7a4a]" style={{ borderBottom: "2px solid #13835044" }}>{tr("GRADUAÇÃO")}</th>
                      <th rowSpan={2} className="text-center w-24">{tr("Tolerância")}</th>
                    </tr>
                    <tr>
                      {gradTamanhos.map(t => (
                        <th key={t} className={`text-center w-16 ${t === gradBase ? "bg-[rgba(255,204,0,0.18)] text-[#856500] font-bold" : "bg-[rgba(45,181,100,0.04)] text-[#2a7a4a]"}`}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {gradAtivo.map((g: any, i: number) => {
                      const calc = calcRow(g);
                      return (
                        <tr key={i}>
                          <td className="font-medium px-3">{traduzirPontoMedida(tr, g.desc)}</td>
                          {gradTamanhos.map(t => (
                            t === gradBase ? (
                              <td key={t} className="text-center tabnum text-[13px] font-bold px-2 bg-[rgba(255,204,0,0.14)] text-[#856500]">{calc[t] || "—"}</td>
                            ) : (
                              <td key={t} className="text-center tabnum text-[13px] px-2 bg-[rgba(45,181,100,0.03)]">{calc[t] || "—"}</td>
                            )
                          ))}
                          <td className="text-center text-[12px] text-[var(--label-secondary)] px-2">{g.tol || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-[11px] text-[var(--label-tertiary)]">
              Coluna {gradBase} = medida da tabela base. Demais tamanhos calculados a partir dela somando as ampliações.
              {statusLib === "APROVADO COM RESTRIÇÃO" && <span className="ml-1 text-orange-500 font-semibold">{tr("Liberado com restrição — verificar pontos em vermelho antes de produção.")}</span>}
            </p>
          </div>
          );
        })()}

        </div>
        </div>
        )}
        {/* Fica fora das tabs (sempre montado) mas dentro do diálogo: como filho
            do overlay, o .click() programático borbulharia até ele e fecharia a ficha. */}
        <input ref={fotoProvaRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFotoProva} />
        <input ref={videoProvaRef} type="file" accept="video/*" capture="environment" className="hidden" onChange={handleVideoProva} />
        <input ref={videoProvaArquivoRef} type="file" accept="video/*" className="hidden" onChange={handleVideoProva} />
      </div>
      <ConfirmDialog />
    </div>
  );
}

function F({ l, v }: { l: string; v: any }) { return <div className="flex items-baseline gap-2.5 px-4 py-2 border-b border-r border-[var(--separator)]"><span className="text-[11px] text-[var(--label-secondary)] whitespace-nowrap font-medium">{l}:</span><span className="text-[13px] font-semibold">{v || "—"}</span></div>; }
