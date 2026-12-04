// Cor de tela aproximada para o nome da cor do produto ("C02 - PRETO" → preto).
// Só para gráficos e amostras — não é a cor oficial do tecido.

const EXATAS: Record<string, string> = {
  "PRETO": "#1C1C1E",
  "BRANCO": "#FFFFFF",
  "OFF WHITE": "#F4F0E6",
  "NATURAL": "#E9DFC9",
  "AREIA": "#D9C7A3",
  "BEGE": "#D6C2A0",
  "KHAKI": "#B5A47A",
  "MARROM": "#6E4B33",
  "AZUL ESCURO": "#1F2F4D",
  "AZUL MARINHO": "#1B2A44",
  "AZUL CLARO": "#9DBBD6",
  "VERDE": "#4E6B45",
  "VERDE CLARO": "#A9C29A",
  "VERDE MÉDIO": "#6F8E5E",
  "CINZA ESCURO": "#55585E",
  "CINZA CLARO": "#C9CBCF",
  "CORAL": "#E8806B",
  "AMARELO": "#E9C74A",
  "STONE CREME": "#E6DCC2",
  "STONE AZUL MAR": "#4C6E8C",
  "STONE AZUL MIDNIGHT": "#26324A",
  "STONE AZUL ESCURO": "#2C3E5C",
  "STONE VERDE MUSGO": "#6A6B45",
  "STONE VERDE ESCURO": "#3B4A36",
  "STONE VERDE SELVA": "#3F5A3A",
  "STONE CINZA GRANITO": "#6B6D70",
  "STONE CINZA CLARO": "#B9BBBE",
  "STONE CINZA OLD": "#8A8B8D",
  "STONE PRETO OLD": "#3A3A3C",
  "STONE VINHO": "#6E2A35",
};

// Para nomes novos: a primeira palavra-chave que aparecer no nome.
const PALAVRAS: [RegExp, string][] = [
  [/PRETO/, "#2C2C2E"], [/BRANCO|OFF/, "#F4F0E6"], [/VINHO|BORD/, "#6E2A35"],
  [/MARINHO|MIDNIGHT/, "#1F2F4D"], [/AZUL/, "#5C7FA6"], [/VERDE|MUSGO|OLIVA/, "#5E7A50"],
  [/CINZA|GRAFITE|CHUMBO/, "#8A8B8D"], [/MARROM|CAF[EÉ]|CHOCOLATE/, "#6E4B33"],
  [/KHAKI|CAQUI/, "#B5A47A"], [/BEGE|AREIA|CREME|NATURAL|CRU/, "#E0D2B4"],
  [/VERMELH/, "#B8352F"], [/ROSA/, "#E3A1A8"], [/CORAL|SALM/, "#E8806B"],
  [/LARANJA|TERRA|FERRUG/, "#C46A3A"], [/AMAREL|MOSTARDA/, "#E0B83E"], [/LIL[AÁ]S|ROXO/, "#7D5E9A"],
];

export const SEM_COR_HEX = "#E5E5EA";

export function nomeDaCor(cor: string): string {
  if (!cor || cor === "—") return "Sem cor";
  return cor.includes(" - ") ? cor.split(" - ").slice(1).join(" - ").trim() : cor.trim();
}

export function codigoDaCor(cor: string): string {
  if (!cor || cor === "—") return "";
  return cor.includes(" - ") ? cor.split(" - ")[0].trim() : "";
}

export function hexDaCor(cor: string): string {
  if (!cor || cor === "—") return SEM_COR_HEX;
  const nome = nomeDaCor(cor).toUpperCase();
  if (EXATAS[nome]) return EXATAS[nome];
  for (const [re, hex] of PALAVRAS) if (re.test(nome)) return hex;
  return "#A0A0A5";
}

/** Cor clara demais para aparecer sobre fundo branco sem contorno. */
export function corClara(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 215;
}
