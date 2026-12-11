// Tradução dos RÓTULOS da ficha técnica para inglês, usada quando a ficha está
// marcada como "importado" (fichas_tecnicas.importado) — o fornecedor de fora
// precisa ler o documento.
//
// Só entram cabeçalhos de campo, de tabela e de seção. Os VALORES continuam em
// português de propósito: nome de cor, tecido, fornecedor e subgrupo vêm dos
// cadastros e do Linx, onde qualquer item novo entra em português; um
// dicionário de valores nasceria desatualizado no primeiro cadastro criado.
//
// A exceção é o estágio da ficha (DESENVOLVIMENTO/MOSTRUÁRIO/PRODUÇÃO): ele é
// a tarja que identifica o documento, não um dado da peça, e vem de uma lista
// fechada — está traduzido logo abaixo.
//
// Botões, avisos de salvamento e placeholders da tela também ficam em
// português: quem opera o PLM é o time interno.

const EN: Record<string, string> = {
  // ── Identificação do produto ──
  "Referência": "Reference",
  "Descrição": "Description",
  "Coleção": "Collection",
  "Temporada": "Season",
  "Piloto / mostruário": "Proto / sample",
  "Referência anterior": "Previous style",
  "Pedir": "Order",
  "Usar antigo": "Use previous",
  "PEDIR MOSTRUÁRIO": "ORDER SAMPLES",
  "USAR MOSTRUÁRIO ANTIGO": "USE PREVIOUS SAMPLES",
  "COMPRAR MOSTRUÁRIO PARCIAL": "PARTIAL SAMPLE ORDER",
  "FAZER MOSTRUÁRIO DA VARIANTE": "MAKE SAMPLE OF COLORWAY",
  "FAZER MOSTRUÁRIO DAS VARIANTES": "MAKE SAMPLES OF COLORWAYS",
  "FAZER APENAS MOSTRUÁRIO DA VARIANTE": "MAKE SAMPLE ONLY OF COLORWAY",
  "FAZER APENAS MOSTRUÁRIO DAS VARIANTES": "MAKE SAMPLES ONLY OF COLORWAYS",
  "USAREMOS O MOSTRUÁRIO JÁ EXISTENTE": "WE WILL USE THE EXISTING SAMPLES",
  "FAZER MOSTRUÁRIO": "MAKE SAMPLE",
  "NÃO FAZER MOSTRUÁRIO": "NO SAMPLE",
  "Usar bandeira de cor": "Use color flag",
  "USAR BANDEIRA DE COR": "USE COLOR FLAG",
  "USAR ANTIGO + BANDEIRA DE COR": "USE PREVIOUS SAMPLES + COLOR FLAG",
  "BANDEIRA DE COR": "COLOR FLAG",
  "USAREMOS BANDEIRA DE COR": "WE WILL USE A COLOR FLAG",
  "NÃO FAZER MOSTRUÁRIO — USAR O JÁ EXISTENTE": "NO SAMPLE — USE EXISTING",
  "NÃO FAZER MOSTRUÁRIO — USAR BANDEIRA DE COR": "NO SAMPLE — USE COLOR FLAG",
  "Tecido": "Fabric",
  "Forn. tecido": "Fabric supplier",
  "Forn. Tecido": "Fabric Supplier",
  "Composição": "Composition",
  "Operação": "Operation",
  "Fornecedor": "Supplier",
  "Fornec.": "Supplier",
  "Forn.": "Supplier",
  "Estilista": "Designer",
  "Tab. medidas": "Size chart",
  "Tabela de Medidas": "Size Chart",
  "Tabela base": "Base chart",
  "Tabela Base": "Base Chart",
  "Tabela de medidas": "Measurement chart",
  "NCM": "HS Code",
  "Peso Estimado": "Estimated Weight",
  "Drop": "Drop",
  "Grade": "Size range",
  "Tamanho": "Size",
  "Padrão": "Base size",
  "Tipo": "Type",
  "Linha": "Line",
  "Grupo": "Group",
  "Subgrupo": "Subgroup",
  "Categoria": "Category",
  "Subcategoria": "Subcategory",

  // ── Estágio da ficha (a tarja do cabeçalho) ──
  // Única exceção à regra de manter valores em português: a tarja identifica o
  // documento, e sair "DESENVOLVIMENTO" numa ficha em inglês confunde o
  // fornecedor. "SMS" (salesman sample) é como o mostruário é chamado lá fora.
  "DESENVOLVIMENTO": "DEVELOPMENT",
  "MOSTRUÁRIO": "SMS",
  "PRODUÇÃO": "PRODUCTION",
  "REPILOTANDO PRODUÇÃO": "PRODUCTION RE-SAMPLING",
  "CANCELADO": "CANCELLED",

  // ── Status: liberação, prova e simulação ──
  // Listas fechadas, escolhidas em botão/seletor — não são cadastro livre como
  // cor e fornecedor. Cada uma entra duas vezes: o valor gravado (em caixa
  // alta, que é o que sai impresso) e o rótulo do botão (em caixa mista).
  "AGUARDANDO PROVA": "PENDING FITTING",
  "Aguardando prova": "Pending fitting",
  "APROVADO": "APPROVED",
  "Aprovado": "Approved",
  "REPROVADO": "NOT APPROVED",
  "Reprovado": "Not approved",
  "APROVADO COM RESTRIÇÃO": "APPROVED WITH COMMENTS",
  "Aprov. c/ restrição": "Appr. w/ comments",
  "LIBERADO": "APPROVED",
  "Liberado": "Approved",
  "LIBERADO C/ RESTRIÇÃO": "APPROVED W/ COMMENTS",
  "Liberado c/ restrição": "Appr. w/ comments",
  "APROVADA IDEM PILOTO": "APPROVED SAME AS SAMPLE",
  "Aprov. Idem Piloto": "Appr. same as sample",
  "LIBERADA DIRETO MOSTRUÁRIO": "APPROVED DIRECT TO SMS",
  "Liberada Direto": "Appr. direct",
  "APROVADA IDEM MOSTRUÁRIO": "APPROVED SAME AS SMS",
  "Aprov. Idem Mostr.": "Appr. same as SMS",
  "COR NOVA - ENVIAR BANDEIRA": "NEW COLOR - SEND COLOR SAMPLE",
  "Cor Nova": "New color",
  "REPROVADA - ENVIAR BANDEIRA CORRIGIDA": "NOT APPROVED - SEND CORRECTED COLOR SAMPLE",
  "Reprovada": "Not approved",
  "Liberado com restrição — verificar pontos em vermelho antes de produção.":
    "Approved with comments — check the points in red before production.",

  // ── Seções e cabeçalhos de página ──
  "FICHA TÉCNICA": "TECH PACK",
  "Ficha Técnica": "Tech Pack",
  "FICHA TÉCNICA DO TECIDO": "FABRIC SPEC SHEET",
  "Desenho Técnico": "Technical Drawing",
  "Tecidos & Variantes": "Fabrics & Colorways",
  "Aviamentação": "Trims & Notions",
  "AVIAMENTAÇÃO": "TRIMS & NOTIONS",
  "Referência Visual": "Visual Reference",
  "Total Aviamentos": "Trims Total",
  "Observações": "Remarks",
  "Atenção": "Warning",
  // Os asteriscos marcam a ênfase e têm de sobreviver à tradução — o FichaPDF
  // parte a frase neles para sublinhar o trecho de dentro.
  "Preço dos aviamentos como base — pode ter atualizações. *Sempre* confirmar com o fornecedor de cada aviamento.":
    "Trim prices are a baseline and may change. *Always* confirm with the supplier of each trim.",
  "Nenhuma observação.": "No remarks.",
  "Liberação": "Approval",
  "Graduação de Produção": "Production Grading",
  "GRADUAÇÃO DE PRODUÇÃO": "PRODUCTION GRADING",
  "GRADUAÇÃO": "GRADING",
  "FOTO DO PRODUTO": "PRODUCT PHOTO",
  "Foto do produto": "Product photo",
  "COMENTÁRIOS DE PROVA": "FITTING COMMENTS",
  "TABELA DE PRODUÇÃO": "PRODUCTION MEASUREMENT CHART",
  "TABELA DE MOSTRUÁRIO": "SMS MEASUREMENT CHART",
  "TABELA DE DESENVOLVIMENTO": "DEVELOPMENT MEASUREMENT CHART",
  "TABELA DE MEDIDAS — LIBERAÇÃO DE": "MEASUREMENT CHART — APPROVAL FOR",
  "Detalhamento de Custo": "Cost Breakdown",
  "Informações de Compras": "Purchasing Information",

  // ── Tabela de tecidos ──
  // A coluna "Artigo" da tabela de tecidos é o próprio tecido — "Article" não
  // diz nada para o fornecedor de fora.
  "Artigo": "Fabric",
  "Preço": "Price",
  "Pantone": "Pantone",
  "Pantone / Código": "Pantone / Code",
  "Tipo de Tingimento": "Dyeing Type",
  "Qtd. Compra 1": "Order Qty 1",
  "Nº Pedido 1": "PO No. 1",
  "Qtd. Compra": "Order Qty",
  "NÚMERO DO PEDIDO 1": "PURCHASE ORDER No. 1",

  // ── Aviamentos ──
  "Código": "Code",
  "Cód": "Code",
  "Cód. forn.": "Supplier code",
  "Matéria prima": "Material",
  "Qtd": "Qty",
  "Valor": "Value",
  "Localização": "Placement",
  "Total": "Total",

  // ── Estamparia ──
  "ESTAMPARIA": "PRINTING",
  "Estamparia": "Printing",
  "BORDADO": "EMBROIDERY",
  "Bordado": "Embroidery",
  "APLIQUE": "APPLIQUE",
  "Aplique": "Applique",
  "LAVANDERIA": "LAUNDRY",
  "Lavanderia": "Laundry",
  // Na ficha de lavanderia as "artes" frente/costas são a lavagem da peça.
  "LAVAGEM": "WASH",
  "Lavagem": "Wash",
  "Localização Lavagem": "Wash Placement",
  "LOCALIZAÇÃO LAVAGEM": "WASH PLACEMENT",
  "ARTE": "ARTWORK",
  "Arte": "Artwork",
  // "Localização Arte" é uma expressão só: em inglês a ordem inverte
  // ("Artwork Placement"), então não pode sair da soma dos dois rótulos.
  "Localização Arte": "Artwork Placement",
  "LOCALIZAÇÃO ARTE": "ARTWORK PLACEMENT",
  // Posição da arte — valor de lista fechada, como o estágio da ficha.
  "LATERAL": "SIDE",
  "TAGLESS": "TAGLESS",
  "Tagless": "Tagless",
  "Localização Arte Tagless": "Artwork Placement Tagless",
  "LOCALIZAÇÃO ARTE TAGLESS": "ARTWORK PLACEMENT TAGLESS",
  "Técnica": "Technique",
  "Técnica de Estamparia": "Printing Technique",
  "TÉCNICA DE ESTAMPARIA": "PRINTING TECHNIQUE",
  "Simulação": "Mock-up",
  "SIMULAÇÕES E FOTOS": "MOCK-UPS & PHOTOS",
  "Variante": "Colorway",
  "Foto": "Photo",
  "Sem imagem": "No image",
  "Sem foto": "No photo",

  // ── Liberação / provas ──
  "Frente": "Front",
  "Costas": "Back",
  "Lado": "Side",
  "FRENTE": "FRONT",
  "COSTAS": "BACK",
  "LADO": "SIDE",
  "Pendente": "Pending",
  "Medida": "Measurement",
  "Diferença": "Difference",
  "MED.": "MEAS.",
  "DIF": "DIFF",
  "Tol.": "Tol.",
  "Tolerância": "Tolerance",
  "Tab.": "Spec",
  "Nº Lacre": "Seal No.",
  "Data de Prova": "Fitting Date",
  "Status": "Status",
  "Status da liberação": "Approval status",
  "Estágio da ficha": "Tech pack stage",
  "Desenvolvimento": "Development",
  "Mostruário": "SMS",
  "Produção": "Production",
  "Modo de Medir": "How to Measure",
  "Modelo": "Fit Model",
  "Fotos das Provas": "Fitting Photos",
  "LINK DO VÍDEO:": "VIDEO LINK:",
  "Vídeo da prova": "Fitting video",
  "Gravar vídeo": "Record video",
  "Escolher vídeo": "Choose video",

  // ── Custo ──
  "Mão de Obra": "Labour",
  "Total M.O.": "Labour Total",
  "Produto Acabado": "Finished Goods",
  "Total P.A.": "Finished Goods Total",
  "Custo Forn.": "Supplier Cost",
  "M.P.": "Raw material",
  "M.O.": "Labour",
  "Avios.": "Trims",
  "Compra 1": "Order 1",
  "Compra 2": "Order 2",
  "Pedido": "PO",
  "Entrega": "Delivery",
  "Especial": "Custom",
  "Observações de fechamento de custo": "Cost closing remarks",

  // ── Avisos impressos no PDF ──
  "⚠ ATENÇÃO: SE AS ALTERAÇÕES SOLICITADAS NÃO FOREM FEITAS, A PEÇA PODE SER DEVOLVIDA":
    "⚠ WARNING: IF THE REQUESTED CHANGES ARE NOT MADE, THE GARMENT MAY BE RETURNED",
  "✗ PEÇA REPROVADA — FAVOR CORRIGIR CONFORME ANOTAÇÕES DE PROVA":
    "✗ GARMENT NOT APPROVED — PLEASE CORRECT AS PER FITTING COMMENTS",
  "ATENÇÃO — Liberado com Restrição": "WARNING — Approved with Comments",
  "Valores em vermelho excedem a tolerância. Verificar antes de iniciar a produção completa.":
    "Values in red exceed tolerance. Please check before starting bulk production.",
  "ATENÇÃO — LIBERADO COM RESTRIÇÃO": "WARNING — APPROVED WITH COMMENTS",
  "CONFERIR E CORRIGIR as medidas e comentários conforme a última prova de roupa.":
    "CHECK AND CORRECT the measurements and comments according to the last fitting.",
  "A tabela de graduação é como a PRÉ PRODUÇÃO e PRODUÇÃO devem ser entregues - SE ATENTAR ÀS MEDIDAS E TOLERÂNCIAS":
    "The grading chart is how the PRE-PRODUCTION and PRODUCTION must be delivered - PAY ATTENTION TO MEASUREMENTS AND TOLERANCES",
  "Se as alterações solicitadas não forem feitas, a produção pode ser recusada":
    "If the requested changes are not made, the production may be rejected",
  "ATENÇÃO — REPROVADO — AGUARDANDO REPILOTAGEM": "WARNING — NOT APPROVED — AWAITING NEW SAMPLE",
  "Corrigir conforme as medidas e os comentários da última prova de roupa.":
    "Correct according to the measurements and comments from the last fitting.",
  "A GRADUAÇÃO COM TODOS OS TAMANHOS só será liberada mediante a LIBERAÇÃO DA PRODUÇÃO.":
    "The GRADING FOR ALL SIZES will only be released once PRODUCTION IS APPROVED.",
  // ── Graduação: ampliação e tolerância ──
  "AMPLIAÇÃO": "GRADE RULE",
  "parte do": "from",
  "base": "base",
  "ou": "or",
  "Ampliação: parte do tamanho base": "Grade rule: starts from the base size",
  "e cada tamanho é calculado a partir do vizinho indicado pela seta — os menores subtraem, os maiores somam.":
    "and each size is calculated from the neighbour shown by the arrow — smaller sizes subtract, larger sizes add.",
  "Tolerância ±: a medida pode variar esse valor para mais ou para menos.":
    "Tolerance ±: the measurement may vary by this amount, up or down.",
  "ESCANEAR O QR CODE PARA VER O VÍDEO DE CADA PROVA": "SCAN THE QR CODE TO WATCH THE VIDEO OF EACH FITTING",
  "DATA DA PROVA:": "FITTING DATE:",
  "Verde: dentro da medida da tabela": "Green: matches the chart measurement",
  "Amarelo: fora da medida, mas dentro da tolerância": "Yellow: off the measurement, but within tolerance",
  "Vermelho: fora da tolerância permitida": "Red: outside the allowed tolerance",
  "Austral® · Confidencial": "Austral® · Confidential",
};

export type Tradutor = ((pt: string) => string) & { importado: boolean };

// Devolve o tradutor da ficha. Fora do modo importado (e para qualquer texto
// sem tradução cadastrada) o texto sai exatamente como entrou — assim um rótulo
// novo aparece em português em vez de sumir.
export function criarTradutor(importado: boolean): Tradutor {
  const t = importado
    ? (pt: string) => EN[pt] ?? pt
    : (pt: string) => pt;
  return Object.assign(t, { importado });
}

// Título da ficha de estamparia. Não sai por concatenação de rótulo porque a
// ordem das palavras inverte: "FICHA TÉCNICA DE BORDADO" vira "EMBROIDERY TECH
// PACK". Os nomes em inglês também não são tradução literal — é o vocabulário
// que o fornecedor de fora usa (aplique → embellishment).
const TIPO_EST_EN: Record<string, string> = {
  ESTAMPARIA: "Print",
  BORDADO: "Embroidery",
  APLIQUE: "Embellishment",
  LAVANDERIA: "Wash",
};
const normalizaTipoEst = (tipo: string) => String(tipo || "ESTAMPARIA").trim().toUpperCase() || "ESTAMPARIA";

// Só o nome do tipo (para as opções do seletor na tela).
export function nomeTipoEstamparia(t: Tradutor, tipo: string) {
  const tp = normalizaTipoEst(tipo);
  return t.importado ? (TIPO_EST_EN[tp] ?? tp).toUpperCase() : tp;
}

// Título completo da ficha, em caixa alta (faixa da tela) ou title case (PDF).
export function tituloFichaEstamparia(t: Tradutor, tipo: string, caixaAlta = false) {
  const tp = normalizaTipoEst(tipo);
  if (!t.importado) {
    const titulo = tp.charAt(0) + tp.slice(1).toLowerCase();
    return caixaAlta ? `FICHA TÉCNICA DE ${tp}` : titulo;
  }
  const en = `${TIPO_EST_EN[tp] ?? tp.charAt(0) + tp.slice(1).toLowerCase()} Tech Pack`;
  return caixaAlta ? en.toUpperCase() : en;
}

// Título da tabela de técnicas — usa só o nome do tipo, não o título da ficha
// (senão sairia "Print Tech Pack Techniques").
export function tituloTecnicas(t: Tradutor, tipo: string) {
  const tp = normalizaTipoEst(tipo);
  const nome = tp.charAt(0) + tp.slice(1).toLowerCase();
  return t.importado ? `${TIPO_EST_EN[tp] ?? nome} Techniques` : `Técnicas de ${nome}`;
}

// ── Pontos de medida ────────────────────────────────────────────────────────
// Descrição de ponto de medida é cadastro (tabela_medida_pontos.descricao), mas
// ao contrário de cor e fornecedor é vocabulário fechado de ficha técnica — e é
// justamente o que o fornecedor de fora precisa entender pra medir a peça certo.
// Ponto novo que não esteja aqui sai em português, como qualquer outro rótulo.
const MEDIDAS: [string, string][] = [
  ["TORAX", "CHEST"],
  ["CINTURA", "WAIST"],
  ["QUADRIL", "HIP"],
  ["BARRA", "HEM"],
  ["BARRA DA MANGA", "SLEEVE HEM"],
  ["BARRA C/ PUNHO", "HEM W/ CUFF"],
  ["BARRA S/ PUNHO", "HEM W/O CUFF"],
  ["OMBRO A OMBRO", "SHOULDER TO SHOULDER"],
  ["COMPRIMENTO TOTAL", "TOTAL LENGTH"],
  ["COMPRIMENTO TOTAL(HPS)", "TOTAL LENGTH (HPS)"],
  ["COMPRIMENTO LATERAL", "SIDE LENGTH"],
  ["COMP. TOTAL TRASEIRO CENTRO", "CENTER BACK TOTAL LENGTH"],
  ["COMP. TOTAL TRASEIRO - BARRA RETA", "CENTER BACK LENGTH - STRAIGHT HEM"],
  ["COMP. TOTAL TRASEIRO - BARRA CURVA", "CENTER BACK LENGTH - CURVED HEM"],
  ["COMPRIMENTO DA MANGA", "SLEEVE LENGTH"],
  ["COMPRIMENTO DA MANGA RAGLAN", "RAGLAN SLEEVE LENGTH"],
  ["ABERTURA DA MANGA", "SLEEVE OPENING"],
  ["ABERTURA DA MANGA C/ PUNHO", "SLEEVE OPENING W/ CUFF"],
  ["BICEPS", "BICEPS"],
  ["COTOVELO", "ELBOW"],
  ["PUNHO", "CUFF"],
  ["PUNHO FECHADO", "CUFF CLOSED"],
  ["CAVA RETA", "ARMHOLE STRAIGHT"],
  ["CAVA RAGLAN FRENTE", "FRONT RAGLAN ARMHOLE"],
  ["CAVA RAGLAN COSTAS", "BACK RAGLAN ARMHOLE"],
  ["ENTRE CAVAS FRENTE", "ACROSS FRONT"],
  ["ENTRE CAVAS COSTAS", "ACROSS BACK"],
  ["ABERTURA DO DECOTE", "NECK WIDTH"],
  ["PROFUNDIDADE DO DECOTE", "NECK DROP"],
  ["CIRCUNFERENCIA DO DECOTE", "NECK CIRCUMFERENCE"],
  ["ABERTURA DECOTE C/ CAPUZ", "NECK WIDTH W/ HOOD"],
  ["PROFUNDIDADE DECOTE C/ CAPUZ", "NECK DROP W/ HOOD"],
  ["ALTURA DO CAPUZ", "HOOD HEIGHT"],
  ["LARGURA DO CAPUZ", "HOOD WIDTH"],
  ["COLARINHO", "COLLAR"],
  ["COLARINHO COM PÉ DE GOLA", "COLLAR WITH STAND"],
  ["COLARINHO SEM PÉ DE GOLA", "COLLAR WITHOUT STAND"],
  ["CONTORNO S/ PÉ DE GOLA", "NECK CIRCUMFERENCE W/O STAND"],
  ["GOLA", "COLLAR"],
  ["PONTA DE GOLA", "COLLAR POINT"],
  ["COMPRIMENTO DA VISTA", "PLACKET LENGTH"],
  ["LARGURA DA VISTA", "PLACKET WIDTH"],
  ["COMP. TOTAL DA CARCELA", "SLEEVE PLACKET TOTAL LENGTH"],
  ["ABERTURA DA CARCELA", "SLEEVE PLACKET OPENING"],
  ["GANCHO DIANTEIRO COM CÓS", "FRONT RISE INCL. WAISTBAND"],
  ["GANCHO TRASEIRO COM CÓS", "BACK RISE INCL. WAISTBAND"],
  ["ENTREPERNAS", "INSEAM"],
  ["COXA", "THIGH"],
  ["JOELHO A 31 CM DO GANCHO", "KNEE AT 31 CM FROM CROTCH"],
  ["COMPRIMENTO TOTAL FRENTE", "FRONT TOTAL LENGTH"],
  ["COMPRIMENTO", "LENGTH"],
  ["LARGURA", "WIDTH"],
  ["CAVA FRENTE", "FRONT ARMHOLE"],
  ["CAVA COSTAS", "BACK ARMHOLE"],
  ["CONTORNO DO DECOTE", "NECK CIRCUMFERENCE"],
  ["CIRCUNFERENCIA DA GOLA", "COLLAR CIRCUMFERENCE"],
  ["ABERTURA DA BARRA RETA", "STRAIGHT HEM OPENING"],
  ["BAINHA", "HEM"],
  ["PROFUNDIDADE DO DECOTE FRENTE", "FRONT NECK DROP"],
  ["ABERTURA DO DECOTE CARECA", "CREW NECK WIDTH"],
  ["PROFUNDIDADO DO DECOTE COM CAPUZ", "NECK DROP W/ HOOD"], // erro de digitação em tabela antiga
  ["TAM ÚNICO", "ONE SIZE"],
];

// A busca ignora acento, caixa e pontuação: o mesmo ponto aparece cadastrado
// como "COMPRIMENTO TOTAL(HPS)" e "Comprimento Total (HPS)" em tabelas
// diferentes, e as duas formas têm de cair na mesma tradução.
// Também tira as preposições e lê "C/" e "S/" como "COM" e "SEM": "GANCHO
// DIANTEIRO C/ CÓS", "ABERTURA DECOTE C/ CAPUZ" e "ABERTURA DO DECOTE COM
// CAPUZ" são o mesmo ponto escrito de jeitos diferentes.
const chaveMedida = (d: string) =>
  String(d ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
    .replace(/\bC\//g, " COM ").replace(/\bS\//g, " SEM ")
    .split(/[^A-Z0-9]+/).filter(p => p && !["DO", "DA", "DE", "DOS", "DAS"].includes(p)).join("");

const MEDIDAS_EN = new Map(MEDIDAS.map(([pt, en]) => [chaveMedida(pt), en]));

export function traduzirPontoMedida(t: Tradutor, descricao: string) {
  if (!t.importado) return descricao;
  return MEDIDAS_EN.get(chaveMedida(descricao)) ?? descricao;
}

// Rótulos montados em tempo de execução ("Prova 2", "Arte COSTAS"): traduz só a
// parte fixa e mantém o resto, que costuma ser valor (posição, número).
export function rotuloProva(t: Tradutor, n: number | string) {
  return t.importado ? `FITTING ${n}` : `PROVA ${n}`;
}
export function rotuloFotosProva(t: Tradutor, n: number | string) {
  return t.importado ? `Fitting ${n} Photos` : `Fotos da Prova ${n}`;
}
export function rotuloAnotacoesProva(t: Tradutor, n: number | string) {
  return t.importado ? `Fitting ${n} Comments` : `Anotações da Prova ${n}`;
}
