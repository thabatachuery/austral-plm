// Temporada em desenvolvimento agora. Sem filtro de coleção, é nela que o
// LINE e o mostruário de ref com mais de uma temporada são lidos e gravados,
// e é a temporada que a ficha do clássico abre. Trocar aqui na virada.
export const TEMPORADA_ATUAL = "VERÃO 28";
const normTemp = (s: string | null | undefined) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
export const ehTemporadaAtual = (s: string | null | undefined) => !!s && normTemp(s) === normTemp(TEMPORADA_ATUAL);
/** A temporada atual dentro de uma lista (do jeito que está escrita nela), ou undefined. */
export const temporadaAtualEm = (lista: string[]) => lista.find(ehTemporadaAtual);

// Status de desenvolvimento (aba Estilo)
export const STATUS_ESTILO = {
  DESENVOLVIMENTO:       "DESENVOLVIMENTO",
  MOSTARIO_LIBERADO:     "MOSTRUÁRIO LIBERADO",
  PRODUCAO_LIBERADA:     "PRODUÇÃO LIBERADA",
  REPILOTANDO_PRODUCAO:  "REPILOTANDO PRODUÇÃO",
  CANCELADO:             "CANCELADO",
} as const;

export const STATUS_ESTILO_OPTS = [
  STATUS_ESTILO.DESENVOLVIMENTO,
  STATUS_ESTILO.MOSTARIO_LIBERADO,
  STATUS_ESTILO.PRODUCAO_LIBERADA,
  STATUS_ESTILO.REPILOTANDO_PRODUCAO,
  STATUS_ESTILO.CANCELADO,
];

// Status de compras (aba Compras)
export const STATUS_COMPRAS = {
  PEDIDO_MOST_COLOCADO:      "PEDIDO MOST. COLOCADO",
  MOSTARIO_ENTREGUE:         "MOSTRUÁRIO ENTREGUE",
  PED_PRODUCAO_COLOCADO:     "PED. DE PRODUÇÃO COLOCADO",
  PRODUCAO_ENTREGUE:         "PRODUÇÃO ENTREGUE",
} as const;

export const STATUS_COMPRAS_OPTS = [
  STATUS_COMPRAS.PEDIDO_MOST_COLOCADO,
  STATUS_COMPRAS.MOSTARIO_ENTREGUE,
  STATUS_COMPRAS.PED_PRODUCAO_COLOCADO,
  STATUS_COMPRAS.PRODUCAO_ENTREGUE,
];

// Status de liberação da ficha (pilotagem/prova)
export const STATUS_LIB = {
  APROVADO:              "APROVADO",
  APROVADO_COM_RESTRICAO:"APROVADO COM RESTRIÇÃO",
  REPROVADO:             "REPROVADO",
} as const;

// Status visíveis no filtro de compras (produtos que devem aparecer na aba)
export const COMPRAS_STATUS_ALLOW = [
  STATUS_ESTILO.DESENVOLVIMENTO,
  STATUS_ESTILO.MOSTARIO_LIBERADO,
  STATUS_ESTILO.PRODUCAO_LIBERADA,
  STATUS_ESTILO.REPILOTANDO_PRODUCAO,
];

// Status do laudo de pré-produção — mesmas opções do campo status_pre_producao
// do Controle de Fluxo (tabela antiga, hoje substituída pelo kanban), reaproveitadas
// dentro de cada laudo/pedido (components/preproducao).
export const STATUS_PRE_PRODUCAO_OPTS = ["", "LIBERADA", "LIBERADA COM RESTRIÇÃO", "REPROVADA - CORRIGIR", "REPROVADA - NEGOCIAR"];

export const STATUS_PRE_PRODUCAO_COLORS: Record<string, { bg: string; color: string }> = {
  "LIBERADA":               { bg: "#E2F2E9",  color: "#0E6A40" },
  "LIBERADA COM RESTRIÇÃO": { bg: "#FDEBDD",  color: "#8A3A08" },
  "REPROVADA - CORRIGIR":   { bg: "#FBE6E5",  color: "#A8221D" },
  "REPROVADA - NEGOCIAR":   { bg: "#FBE6E5",  color: "#A8221D" },
  "LIBERADA ANTES DO PLM":  { bg: "#E2F2E9",  color: "#0E6A40" },
};

// Marcação manual (sem laudo) para referências cuja pré-produção foi liberada
// antes de existir o PLM — tira da contagem de pendentes. Não é opção do laudo:
// se depois for criado um laudo, o status dele passa a valer.
export const STATUS_PP_LIBERADA_ANTES = "LIBERADA ANTES DO PLM";
