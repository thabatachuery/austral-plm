import { getSupabase } from "./supabase";
import { gravarMovimento, hojeISO, type FluxoEstado, type FluxoMeta, type FluxoEvento, type Movimento } from "./fluxo";
import { pedidosDaLista, type PedidoListaPP } from "./preproducao";
const sb = () => getSupabase();

// ── Cache simples em memória com TTL de 5 minutos ─────────────────────────
const _cache: Record<string, { data: any; exp: number }> = {};
const TTL = 5 * 60 * 1000;
function fromCache<T>(key: string): T | null {
  const c = _cache[key];
  return c && Date.now() < c.exp ? c.data : null;
}
function toCache(key: string, data: any) {
  _cache[key] = { data, exp: Date.now() + TTL };
}
export function invalidateCache(key?: string) {
  if (key) delete _cache[key]; else Object.keys(_cache).forEach(k => delete _cache[k]);
}

// A API do Supabase devolve no máximo 1000 linhas por requisição, sem avisar
// que cortou. Toda leitura de tabela inteira precisa paginar — sem isso o dado
// some silenciosamente (foi o que escondeu os tecidos de P a Z, incluindo o
// "TABHAE1054 - SPINNING PLUS", do campo de seleção).
const PAGINA = 1000;
async function selectAll<T = any>(
  build: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: any }>,
  rotulo: string,
): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await build(de, de + PAGINA - 1);
    if (error) { console.error(`${rotulo}:`, error); break; }
    const lote = data || [];
    todas.push(...lote);
    if (lote.length < PAGINA) break;
  }
  return todas;
}

// ══ CADASTROS ══
export async function fetchCadastros() {
  const cached = fromCache<Record<string, string[]>>("cadastros");
  if (cached) return cached;
  const data = await selectAll((de, ate) => sb().from("cadastros").select("*").order("nome").range(de, ate), "fetchCadastros");
  const g: Record<string, string[]> = {};
  data.forEach((i: any) => { if (!g[i.tabela]) g[i.tabela] = []; g[i.tabela].push(i.nome); });
  toCache("cadastros", g);
  return g;
}
export async function addCadastro(tabela: string, nome: string) {
  const { error } = await sb().from("cadastros").insert({ tabela, nome });
  if (error) console.error("addCadastro:", error);
  invalidateCache("cadastros");
}
export async function removeCadastro(tabela: string, nome: string) {
  const { error } = await sb().from("cadastros").delete().eq("tabela", tabela).eq("nome", nome);
  if (error) console.error("removeCadastro:", error);
  invalidateCache("cadastros");
}
// Insere vários itens de uma vez num cadastro (usado na importação do Linx).
export async function addCadastrosBulk(tabela: string, nomes: string[]): Promise<string | null> {
  if (!nomes.length) return null;
  const rows = nomes.map(nome => ({ tabela, nome }));
  const { error } = await sb().from("cadastros").insert(rows);
  if (error) { console.error("addCadastrosBulk:", error); return error.message || "Erro ao importar"; }
  invalidateCache("cadastros");
  return null;
}

// ══ TECIDOS ══
export async function fetchTecidos() {
  const cached = fromCache<any[]>("tecidos");
  if (cached) return cached;
  const data = await selectAll((de, ate) => sb().from("tecidos").select("*").order("nome").range(de, ate), "fetchTecidos");
  const result = data.map((t: any) => ({
    nome: t.nome, forn: t.fornecedor, comp: t.composicao, preco: t.preco || "",
    // Dados técnicos (podem estar vazios até alguém preencher no cadastro)
    gramatura: t.gramatura ?? "", oz: t.oz ?? "", largura: t.largura ?? "",
    enc_largura: t.encolhimento_largura ?? "", enc_altura: t.encolhimento_altura ?? "",
    rendimento: t.rendimento ?? "", imagem: t.imagem ?? "", ficha_pdf: t.ficha_pdf ?? "",
  }));
  toCache("tecidos", result);
  return result;
}

// Aceita "1,60" (vírgula) e devolve null quando vazio — os campos técnicos
// são opcionais e NUMERIC no banco.
const numOuNull = (v: any) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return isNaN(n) ? null : n;
};

export type TecidoTecnico = {
  gramatura?: any; oz?: any; largura?: any; enc_largura?: any; enc_altura?: any; rendimento?: any;
};

export async function addTecido(t: { nome: string; forn: string; comp: string; preco: string; imagem?: string; ficha_pdf?: string } & TecidoTecnico) {
  const { error } = await sb().from("tecidos").insert({
    nome: t.nome, fornecedor: t.forn, composicao: t.comp, preco: numOuNull(t.preco),
    gramatura: numOuNull(t.gramatura), oz: numOuNull(t.oz), largura: numOuNull(t.largura),
    encolhimento_largura: numOuNull(t.enc_largura), encolhimento_altura: numOuNull(t.enc_altura),
    rendimento: numOuNull(t.rendimento), imagem: t.imagem || "", ficha_pdf: t.ficha_pdf || "",
  });
  if (error) console.error("addTecido:", error);
  invalidateCache("tecidos");
}

// Atualiza campos do tecido pelo nome (chave única). Só envia o que veio.
export async function updateTecido(nome: string, patch: { forn?: string; comp?: string; preco?: any; imagem?: string; ficha_pdf?: string } & TecidoTecnico) {
  const mapa: Record<string, string> = {
    forn: "fornecedor", comp: "composicao", preco: "preco",
    gramatura: "gramatura", oz: "oz", largura: "largura",
    enc_largura: "encolhimento_largura", enc_altura: "encolhimento_altura",
    rendimento: "rendimento", imagem: "imagem", ficha_pdf: "ficha_pdf",
  };
  const numericos = new Set(["preco", "gramatura", "oz", "largura", "enc_largura", "enc_altura", "rendimento"]);
  const upd: Record<string, any> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!mapa[k]) continue;
    upd[mapa[k]] = numericos.has(k) ? numOuNull(v) : v;
  }
  if (!Object.keys(upd).length) return null;
  const { error } = await sb().from("tecidos").update(upd).eq("nome", nome);
  invalidateCache("tecidos");
  if (error) { console.error("updateTecido:", error); return error.message || "Erro ao salvar o tecido."; }
  return null;
}

// Renomear tecido é diferente de editar os outros campos: o nome é a chave que o
// resto do sistema guarda (produtos.tecido e ficha_tecidos.artigo são texto, não
// id). Sem propagar a troca, o SKU e a ficha ficariam apontando para um tecido
// que não existe mais.
export async function renameTecido(antigo: string, novo: string): Promise<{ error?: string; produtos: number; fichas: number }> {
  const nome = novo.trim();
  const vazio = { produtos: 0, fichas: 0 };
  if (!nome) return { ...vazio, error: "O nome do tecido não pode ficar vazio." };
  if (nome === antigo) return vazio;

  const { data: existente } = await sb().from("tecidos").select("nome").eq("nome", nome).maybeSingle();
  if (existente) return { ...vazio, error: `Já existe um tecido chamado "${nome}".` };

  const { error } = await sb().from("tecidos").update({ nome }).eq("nome", antigo);
  if (error) {
    console.error("renameTecido:", error);
    return { ...vazio, error: error.message || "Erro ao renomear o tecido." };
  }

  const { data: prods, error: errProd } = await sb().from("produtos").update({ tecido: nome }).eq("tecido", antigo).select("id");
  if (errProd) console.error("renameTecido/produtos:", errProd);
  const { data: fic, error: errFicha } = await sb().from("ficha_tecidos").update({ artigo: nome }).eq("artigo", antigo).select("id");
  if (errFicha) console.error("renameTecido/ficha_tecidos:", errFicha);

  // O nome aparece em produtos, fichas e mapas — limpa o cache inteiro.
  invalidateCache();
  return { produtos: prods?.length || 0, fichas: fic?.length || 0 };
}
export async function removeTecido(nome: string) {
  const { error } = await sb().from("tecidos").delete().eq("nome", nome);
  if (error) console.error("removeTecido:", error);
  invalidateCache("tecidos");
}

// ══ AVIAMENTOS ══
export async function fetchAviamentos() {
  const cached = fromCache<any[]>("aviamentos");
  if (cached) return cached;
  const data = await selectAll((de, ate) => sb().from("aviamentos").select("*").order("nome").range(de, ate), "fetchAviamentos");
  const result = data.map((a: any) => ({ cod: a.codigo, nome: a.nome, preco: Number(a.preco) || 0, localizacao_padrao: a.localizacao_padrao || "", imagem: a.imagem || "", imagens_cores: a.imagens_cores || {}, cores_disponiveis: a.cores_disponiveis || [], fornecedor: a.fornecedor || "", codigo_fornecedor: a.codigo_fornecedor || "", unidade: a.unidade || "", cores_fabricante: a.cores_fabricante || [] }));
  toCache("aviamentos", result);
  return result;
}
export async function addAviamento(a: { cod: string; nome: string; preco: number; localizacao_padrao?: string; imagem?: string; fornecedor?: string; codigo_fornecedor?: string }): Promise<string | null> {
  const { error } = await sb().from("aviamentos").insert({
    codigo: a.cod, nome: a.nome, preco: a.preco,
    localizacao_padrao: a.localizacao_padrao || "",
    imagem: a.imagem || "",
    fornecedor: a.fornecedor || "",
    codigo_fornecedor: a.codigo_fornecedor || "",
  });
  if (error) { console.error("addAviamento:", error); return error.message || "Erro ao adicionar aviamento"; }
  invalidateCache("aviamentos");
  return null;
}
export async function updateAviamento(cod: string, data: { localizacao_padrao?: string; imagem?: string; imagens_cores?: Record<string, string>; nome?: string; preco?: number; cores_disponiveis?: string[]; fornecedor?: string; codigo_fornecedor?: string; unidade?: string; cores_fabricante?: { cor: string; ref: string }[] }) {
  const { error } = await sb().from("aviamentos").update(data).eq("codigo", cod);
  if (error) console.error("updateAviamento:", error);
  invalidateCache("aviamentos");
}
// Insere vários aviamentos de uma vez (usado na importação do Linx).
export async function addAviamentosBulk(items: { cod: string; nome: string; preco?: number; fornecedor?: string; codigo_fornecedor?: string; unidade?: string; cores_disponiveis?: string[]; cores_fabricante?: { cor: string; ref: string }[] }[]): Promise<string | null> {
  if (!items.length) return null;
  const rows = items.map(a => ({
    codigo: a.cod, nome: a.nome, preco: a.preco || 0, fornecedor: a.fornecedor || "",
    codigo_fornecedor: a.codigo_fornecedor || "", unidade: a.unidade || "",
    cores_disponiveis: a.cores_disponiveis || [], cores_fabricante: a.cores_fabricante || [],
  }));
  const { error } = await sb().from("aviamentos").insert(rows);
  if (error) { console.error("addAviamentosBulk:", error); return error.message || "Erro ao importar aviamentos"; }
  invalidateCache("aviamentos");
  return null;
}
export async function removeAviamento(cod: string) {
  const { error } = await sb().from("aviamentos").delete().eq("codigo", cod);
  if (error) console.error("removeAviamento:", error);
  invalidateCache("aviamentos");
}

// ══ PRODUTOS ══
export async function fetchProdutos() {
  const [data, tecidos] = await Promise.all([
    selectAll((de, ate) => sb().from("produtos").select("*").order("ref").range(de, ate), "fetchProdutos"),
    selectAll((de, ate) => sb().from("tecidos").select("nome, composicao").range(de, ate), "fetchProdutos/tecidos"),
  ]);

  // A composição fica gravada no próprio SKU, mas SKUs antigos vieram sem ela —
  // nesses o cadastro de tecidos preenche a lacuna.
  const tecidoCompMap: Record<string, string> = {};
  tecidos.forEach((t: any) => { if (t.composicao) tecidoCompMap[t.nome] = t.composicao; });
  return data.map((p: any) => ({
    ...mapProduto(p),
    composicao: p.composicao || tecidoCompMap[p.tecido] || "",
  }));
}
export async function insertProduto(p: any): Promise<{ data: any; error: string | null }> {
  const { data, error } = await sb().from("produtos").insert({
    ref: String(p.ref ?? "").trim(), descricao: p.desc || "", tecido: p.tecido || "",
    forn_tecido: p.forn_tecido || "", status: p.status || "DESENVOLVIMENTO",
    piloto_most: p.piloto_most || "", colecao: p.colecao || "",
    grupo: p.grupo || "", subgrupo: p.subgrupo || "",
    operacao: p.operacao || "", fornecedor: p.fornecedor || "",
    grade: p.grade || "", categoria: p.categoria || "",
    subcategoria: p.subcategoria || "", lavagem: p.lavagem || "",
    tab_medidas: p.tab_medidas || "", tipo: p.tipo || "",
    linha: p.linha || "", drop_num: p.drop || "", estilista: p.estilista || "",
  }).select().single();
  if (error) console.error("insertProduto:", error);
  return { data, error: error ? (error.message || "Erro ao criar produto") : null };
}
// A tabela produtos usa nomes de coluna diferentes dos que a tela lê
// (descricao→desc, drop_num→drop). Toda entrada de produto no estado — a carga
// inicial E o realtime — tem que passar por aqui: sem isso a alteração chega
// numa chave que ninguém lê e o campo "não atualiza" na tela.
export function mapProduto(p: any): Record<string, any> {
  return {
    id: p.id, ref: p.ref, desc: p.descricao || "", tecido: p.tecido || "",
    composicao: p.composicao || "",
    forn_tecido: p.forn_tecido || "", status: p.status || "",
    piloto_most: p.piloto_most || "", colecao: p.colecao || "",
    grupo: p.grupo || "", subgrupo: p.subgrupo || "",
    operacao: p.operacao || "", fornecedor: p.fornecedor || "",
    grade: p.grade || "", categoria: p.categoria || "",
    subcategoria: p.subcategoria || "", lavagem: p.lavagem || "",
    tab_medidas: p.tab_medidas || "", tipo: p.tipo || "",
    linha: p.linha || "", drop: p.drop_num || "", estilista: p.estilista || "",
    custo_inicial:   p.custo_inicial  != null ? Number(p.custo_inicial)  : null,
    markup_inicial:  p.markup_inicial != null ? Number(p.markup_inicial) : null,
    preco_target:    p.preco_target   != null ? Number(p.preco_target)   : null,
    custo_final:     p.custo_final    != null ? Number(p.custo_final)    : null,
    varejo_final:    p.varejo_final   != null ? Number(p.varejo_final)   : null,
    status_preco:    p.status_preco   || "",
    status_compras:  p.status_compras || "",
    etiqueta_impressa_em:       p.etiqueta_impressa_em || null,
    etiqueta_impressa_conteudo: p.etiqueta_impressa_conteudo || null,
    qtd_compra1:     p.qtd_compra1    != null ? Number(p.qtd_compra1)  : null,
    pedido1:         p.pedido1        || "",
    data_entrega1:   p.data_entrega1  || "",
    qtd_compra2:     p.qtd_compra2    != null ? Number(p.qtd_compra2)  : null,
    pedido2:         p.pedido2        || "",
    data_entrega2:   p.data_entrega2  || "",
  };
}

// O Tec.01 da ficha é um espelho do tecido do SKU — a própria tabela da ficha
// avisa que "o tecido principal vem do SKU". Só que ficha_tecidos guarda o nome
// COPIADO e nada reescrevia essa cópia: trocar o tecido em Desenvolvimento
// deixava a ficha, o PDF, as variantes e a explosão de custo mostrando o tecido
// antigo pra sempre. Reescreve a 1ª linha de tecido de todas as fichas da
// referência (clássicos têm uma ficha por temporada), preservando as cores —
// cor é da ficha, não do SKU.
export async function sincronizarTecidoDaFicha(ref: string, artigo: string, fornecedor: string): Promise<void> {
  if (!ref || !artigo) return;
  const { data: fichas, error } = await sb().from("fichas_tecnicas").select("id").eq("produto_ref", ref);
  if (error) { console.error("sincronizarTecidoDaFicha:", error); return; }
  if (!fichas?.length) return;

  // Preço do tecido vem do cadastro, igual ao seletor de tecido da ficha.
  const cad = await fetchTecidos();
  const preco = Number(String(cad.find((t: any) => t.nome === artigo)?.preco ?? "").replace(",", ".")) || 0;

  await Promise.all(fichas.map(async (f: any) => {
    const { data: linhas } = await sb().from("ficha_tecidos").select("id, artigo").eq("ficha_id", f.id).order("id").limit(1);
    const principal = linhas?.[0];
    if (!principal) {
      const { error: e } = await sb().from("ficha_tecidos").insert({ ficha_id: f.id, artigo, fornecedor, preco, cores: [] });
      if (e) console.error("sincronizarTecidoDaFicha/insert:", e);
      return;
    }
    // Com o artigo já espelhado só o fornecedor pode ter mudado (edição no
    // cadastro do tecido) — nesse caso o preço gravado na ficha fica como está.
    const patch = principal.artigo === artigo ? { fornecedor } : { artigo, fornecedor, preco };
    const { error: e } = await sb().from("ficha_tecidos").update(patch).eq("id", principal.id);
    if (e) console.error("sincronizarTecidoDaFicha/update:", e);
  }));
}

export async function updateProdutoField(id: number, field: string, value: any): Promise<string | null> {
  return updateProdutoFields(id, { [field]: value });
}

// Grava vários campos do SKU de uma vez e propaga o que a ficha copia. Trocar o
// tecido mexe em tecido + forn_tecido + composicao: numa chamada só eles nunca
// ficam pela metade se a rede cair no meio.
export async function updateProdutoFields(id: number, patch: Record<string, any>): Promise<string | null> {
  const m: Record<string, string> = { desc: "descricao", drop: "drop_num" };
  const upd: Record<string, any> = {};
  // Apara espaço nas pontas de todo texto. A referência é o que dói: ela é a
  // chave que fichas_tecnicas e controle_fluxo guardam, e um " 23090002 " colado
  // de outra planilha vira uma ref que não casa com nada — a ficha salva sob
  // ela some para o script do Illustrator e para qualquer busca por igualdade.
  for (const [k, v] of Object.entries(patch)) upd[m[k] || k] = typeof v === "string" ? v.trim() : v;
  if (!Object.keys(upd).length) return null;

  // O select devolve a linha já gravada — é dela que saem a referência e o par
  // tecido/fornecedor finais usados na propagação pra ficha.
  const { data, error } = await sb().from("produtos").update(upd).eq("id", id).select("*").maybeSingle();
  if (error) {
    console.error("updateProdutoFields:", error);
    // 23503 = violação de chave estrangeira. Trocar a referência de um SKU que
    // já tem ficha técnica ou controle de fluxo é recusado pelo banco enquanto
    // as FKs não tiverem ON UPDATE CASCADE (migration 029). O texto do Postgres
    // não diz nada pra quem está na tela — some sem explicação.
    if (error.code === "23503" && "ref" in upd) {
      return "Não dá para trocar a referência: existe ficha técnica ou controle de fluxo ligado a ela. Falta rodar a migration 029 no Supabase.";
    }
    return error.message || "Erro ao salvar";
  }

  if (data && ("tecido" in upd || "forn_tecido" in upd)) {
    await sincronizarTecidoDaFicha(data.ref, data.tecido || "", data.forn_tecido || "");
  }
  return null;
}
export async function deleteProduto(id: number, ref?: string): Promise<string | null> {
  const { error } = await sb().from("produtos").delete().eq("id", id);
  if (error) { console.error("deleteProduto:", error); return error.message || "Erro ao excluir"; }
  if (ref) {
    const { deleteImagesByPrefix } = await import("./storage");
    await deleteImagesByPrefix(ref);
  }
  return null;
}
export async function cloneProduto(sourceId: number, newRef: string): Promise<{ data: any; error: string | null; erroFicha?: string | null }> {
  const { data: src, error: fetchErr } = await sb().from("produtos").select("*").eq("id", sourceId).single();
  if (fetchErr || !src) return { data: null, error: "Produto original não encontrado" };
  const { id: _id, ref: _ref, created_at: _ca, updated_at: _ua, ...rest } = src;
  const { data, error } = await sb().from("produtos").insert({ ...rest, ref: newRef, status: "DESENVOLVIMENTO" }).select().single();
  if (error) { console.error("cloneProduto:", error); return { data: null, error: error.message || "Erro ao clonar" }; }
  const erroFicha = await clonarFichas(src.ref, newRef);
  return { data, error: null, erroFicha };
}

// Copia a(s) ficha(s) técnica(s) da referência de origem para o clone: desenho
// e demais imagens (duplicadas no Storage), tecidos, aviamentos, estamparia,
// medidas e tabela especial. Pilotagem, provas, anotações e o estágio/status de
// liberação ficam de fora: são o histórico das amostras da peça original, e o
// clone começa o desenvolvimento do zero. Clássicos têm uma ficha por
// temporada; todas são copiadas.
async function clonarFichas(srcRef: string, newRef: string): Promise<string | null> {
  const { data: fichas, error } = await sb().from("fichas_tecnicas").select("*").eq("produto_ref", srcRef);
  if (error) { console.error("clonarFichas:", error); return error.message; }
  if (!fichas?.length) return null;
  const { copyImagesByPrefix } = await import("./storage");
  const urls = await copyImagesByPrefix(srcRef, newRef);
  // Troca, em qualquer campo (inclusive dentro do JSON da estamparia), as URLs
  // das imagens da origem pelas cópias. Imagens de outras pastas (ex. foto do
  // cadastro de tecido) continuam apontando para o mesmo arquivo.
  const trocaUrls = (obj: any) => {
    let txt = JSON.stringify(obj);
    for (const [de, para] of Object.entries(urls)) txt = txt.split(de).join(para);
    return JSON.parse(txt);
  };
  const semId = ({ id, created_at, updated_at, ficha_id, ...r }: any) => r;
  for (const f of fichas) {
    const { id: oldId, created_at, updated_at, ...resto } = f;
    // A origem vai dentro do JSON da estamparia (já existe, é salvo inteiro
    // pela ficha e o PDF ignora chaves que não conhece) — assim não depende de
    // coluna nova no banco. Aparece só como aviso interno na tela da ficha.
    const nova = trocaUrls({ ...resto, produto_ref: newRef, status_liberacao: "", estagio: null, prova_info: null, estamparia: { ...(resto.estamparia || {}), clonadaDe: srcRef } });
    const ins = await sb().from("fichas_tecnicas").insert(nova).select("id").single();
    if (ins.error) { console.error("clonarFichas insert:", ins.error); return ins.error.message; }
    const fid = ins.data.id;
    for (const tabela of ["ficha_tecidos", "ficha_aviamentos", "ficha_pontos_especiais", "ficha_graduacao_especial"]) {
      const { data: linhas } = await sb().from(tabela).select("*").eq("ficha_id", oldId);
      if (!linhas?.length) continue;
      const { error: e } = await sb().from(tabela).insert(linhas.map((l: any) => ({ ...trocaUrls(semId(l)), ficha_id: fid })));
      if (e) { console.error(`clonarFichas ${tabela}:`, e); return e.message; }
    }
  }
  return null;
}
// Etiqueta Line: marca as refs como impressas, guardando o conteúdo impresso de
// cada uma (pra saber depois se a etiqueta ficou desatualizada).
export async function marcarEtiquetasImpressas(itens: { id: number; conteudo: string }[], quando: string): Promise<string | null> {
  for (const it of itens) {
    const { error } = await sb().from("produtos").update({ etiqueta_impressa_em: quando, etiqueta_impressa_conteudo: it.conteudo }).eq("id", it.id);
    if (error) {
      console.error("marcarEtiquetasImpressas:", error);
      if (/etiqueta_impressa/.test(error.message || "")) return "Falta rodar a migration 046 (supabase/046_etiqueta_line_impressao.sql) no Supabase.";
      return error.message || "Erro ao marcar como impressa";
    }
  }
  return null;
}
export async function desmarcarEtiquetasImpressas(ids: number[]): Promise<string | null> {
  const { error } = await sb().from("produtos").update({ etiqueta_impressa_em: null, etiqueta_impressa_conteudo: null }).in("id", ids);
  if (error) { console.error("desmarcarEtiquetasImpressas:", error); return error.message || "Erro"; }
  return null;
}

export async function bulkUpdateStatus(ids: number[], status: string): Promise<string | null> {
  const { error } = await sb().from("produtos").update({ status }).in("id", ids);
  if (error) { console.error("bulkUpdateStatus:", error); return error.message || "Erro ao atualizar status"; }
  return null;
}

// ══ COMPRAS POR VARIANTE ══
export async function fetchVarianteCompras(): Promise<Record<string, any>> {
  const data = await selectAll((de, ate) => sb().from("produto_variante_compras").select("*").range(de, ate), "fetchVarianteCompras");
  const map: Record<string, any> = {};
  data.forEach((r: any) => {
    map[`${r.produto_id}:${r.cor}`] = r;
  });
  return map;
}

// ══ LINE 1 / LINE 2 (migration 047) ══
// cor "" = a referência inteira; cor preenchida = só aquela variante.
export async function fetchLines(produtoId?: number): Promise<Record<string, any>> {
  const data = produtoId != null
    ? ((await sb().from("produto_line").select("*").eq("produto_id", produtoId)).data || [])
    : await selectAll((de, ate) => sb().from("produto_line").select("*").range(de, ate), "fetchLines");
  const map: Record<string, any> = {};
  data.forEach((r: any) => { map[`${r.produto_id}:${r.temporada || ""}:${r.cor || ""}:${r.line}`] = r; });
  return map;
}

export async function upsertLine(produtoId: number, cor: string, line: number, patch: Record<string, any>, temporada = ""): Promise<string | null> {
  const { atualizado_em: _a, ...campos } = patch;
  void _a;
  const { error } = await sb()
    .from("produto_line")
    .upsert({ produto_id: produtoId, temporada: temporada || "", cor: cor || "", line, ...campos, atualizado_em: new Date().toISOString() }, { onConflict: "produto_id,temporada,cor,line" });
  if (error) {
    console.error("upsertLine:", { produtoId, temporada, cor, line, patch, error });
    if (/temporada|no unique or exclusion constraint/i.test(error.message || "")) return "Falta rodar a migration 049 (LINE por temporada) no Supabase.";
    if (/produto_line/.test(error.message || "") && /does not exist|schema cache/i.test(error.message || "")) return "Falta rodar a migration 047 (LINE) no Supabase.";
    return error.message || "Erro ao salvar";
  }
  return null;
}

// ══ Mostruário por cor: pedir x usar antigo (migration 048) ══
// temporada "" = referência normal; preenchida = ficha do clássico naquela temporada.
export async function fetchMostruarios(produtoId?: number): Promise<Record<string, any>> {
  const data = produtoId != null
    ? ((await sb().from("produto_mostruario").select("*").eq("produto_id", produtoId)).data || [])
    : await selectAll((de, ate) => sb().from("produto_mostruario").select("*").range(de, ate), "fetchMostruarios");
  const map: Record<string, any> = {};
  data.forEach((r: any) => { map[`${r.produto_id}|${r.temporada || ""}|${r.cor}`] = r; });
  return map;
}

export async function upsertMostruarios(regs: { produto_id: number; temporada: string; cor: string; acao: string | null; atualizado_por: string | null }[]): Promise<string | null> {
  if (!regs.length) return null;
  const agora = new Date().toISOString();
  const { error } = await sb()
    .from("produto_mostruario")
    .upsert(regs.map(r => ({ ...r, temporada: r.temporada || "", atualizado_em: agora })), { onConflict: "produto_id,temporada,cor" });
  if (error) {
    console.error("upsertMostruarios:", { regs, error });
    if (/produto_mostruario/.test(error.message || "") && /does not exist|schema cache/i.test(error.message || "")) return "Falta rodar a migration 048 (mostruário por cor) no Supabase.";
    return error.message || "Erro ao salvar";
  }
  return null;
}

// Pedidos de produção da lista de Variantes, por ref (para os laudos de
// pré-produção). produtoId restringe a uma referência.
export async function fetchPedidosProducao(produtoId?: number): Promise<Record<number, PedidoListaPP[]>> {
  const data = produtoId != null
    ? ((await sb().from("produto_variante_compras").select("*").eq("produto_id", produtoId)).data || [])
    : await selectAll((de, ate) => sb().from("produto_variante_compras").select("*").range(de, ate), "fetchPedidosProducao");
  const porProduto: Record<number, any[]> = {};
  data.forEach((r: any) => { (porProduto[r.produto_id] ||= []).push(r); });
  const out: Record<number, PedidoListaPP[]> = {};
  for (const [id, linhas] of Object.entries(porProduto)) {
    const peds = pedidosDaLista(linhas);
    if (peds.length) out[Number(id)] = peds;
  }
  return out;
}

export async function upsertVarianteCompra(produtoId: number, cor: string, field: string, value: any): Promise<string | null> {
  // Use upsert: inserts if not exists, updates only the specified field on conflict
  const { error } = await sb()
    .from("produto_variante_compras")
    .upsert(
      { produto_id: produtoId, cor, [field]: value },
      { onConflict: "produto_id,cor" }
    );
  if (error) { console.error("upsertVarianteCompra:", { produtoId, cor, field, value, error }); return error.message || "Erro ao salvar"; }
  return null;
}

// ══ FICHAS TÉCNICAS ══
export async function fetchFichasColecoes(ref: string): Promise<string[]> {
  const { data } = await sb().from("fichas_tecnicas").select("colecao, ordem").eq("produto_ref", ref).not("colecao", "is", null).order("ordem", { ascending: true }).order("id", { ascending: true });
  return (data || []).map((f: any) => f.colecao).filter(Boolean);
}

// Persiste a nova ordem dos pills de temporada (arrastar-e-soltar na ficha).
// Temporadas ainda não salvas (criadas via "+ Adicionar temporada" mas sem
// nenhum save ainda) simplesmente não têm linha pra atualizar — no-op.
export async function reorderFichaColecoes(ref: string, colecoesEmOrdem: string[]): Promise<void> {
  await Promise.all(colecoesEmOrdem.map((colecao, i) =>
    sb().from("fichas_tecnicas").update({ ordem: i }).eq("produto_ref", ref).eq("colecao", colecao)
  ));
}

// Primeira temporada de uma ref que não é clássico: a ficha dela (salva sem
// temporada) passa a ser a temporada da coleção original, como já era feito à
// mão (ex.: 21050015 VERÃO 27 + INVERNO 27). Só mexe se ainda estiver sem.
export async function rotularFichaComTemporada(fichaId: number, colecao: string): Promise<string | null> {
  const { error } = await sb().from("fichas_tecnicas").update({ colecao, ordem: 0 }).eq("id", fichaId).is("colecao", null);
  if (error) { console.error("rotularFichaComTemporada:", error); return error.message || "Erro ao criar temporada"; }
  return null;
}

// Exclui a ficha de uma temporada específica de um clássico (tecidos,
// aviamentos, provas etc. são apagados via ON DELETE CASCADE).
export async function deleteFichaColecao(ref: string, colecao: string): Promise<string | null> {
  const { error } = await sb().from("fichas_tecnicas").delete().eq("produto_ref", ref).eq("colecao", colecao);
  if (error) { console.error("deleteFichaColecao:", error); return error.message || "Erro ao excluir temporada"; }
  return null;
}

// Referências "clássicos" (ver isClassic em FichaModal.tsx) têm 1 ficha por
// temporada — não existe linha com colecao=null pra elas. Quem não tem UI de
// seletor de temporada (ex. o laudo de pré-produção) precisa desse fallback
// pra achar a ficha mesmo assim, senão trata a referência como "sem ficha".
//
// `colecaoPreferida` (a coleção do SKU) desempata quando mais de uma
// temporada tem conteúdo.
export async function fetchFichaResolvida(ref: string, colecaoPreferida?: string | null) {
  return fetchFicha(ref, null, colecaoPreferida);
}

// Qual ficha de temporada usar quando ninguém escolheu a temporada (exportação
// em lote, laudo, ref que deixou de ser clássico). "A primeira da ordem" não
// serve: já houve ref (21050015, 21060342) com VERÃO 27 vazia na frente e tudo
// preenchido em INVERNO 27 — o PDF saía em branco. Fica com uma que tenha
// conteúdo, de preferência a da coleção do SKU; só cai na primeira se todas
// estiverem vazias.
async function escolherFichaDeTemporada(ref: string, colecaoPreferida?: string | null): Promise<number | null> {
  const { data, error } = await sb().from("fichas_tecnicas")
    .select("id, colecao, imagem_url, imagem_modelo, observacoes, status_liberacao, prova_info, estamparia")
    .eq("produto_ref", ref).not("colecao", "is", null)
    .order("ordem", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`Erro ao ler as temporadas da ficha: ${error.message}`);
  if (!data?.length) return null;
  // estamparia e prova_info vêm como {} ou com a estrutura padrão toda em
  // branco numa ficha vazia — só contam se tiverem algum texto preenchido.
  const temTexto = (v: any): boolean =>
    typeof v === "string" ? v.trim() !== "" : !!v && typeof v === "object" && Object.values(v).some(temTexto);
  const temConteudo = (f: any) => !!(f.imagem_url || f.imagem_modelo || (f.observacoes || "").trim() || f.status_liberacao)
    || temTexto(f.prova_info) || temTexto(f.estamparia);
  const cheias = data.filter(temConteudo);
  const escolhida = cheias.find((f: any) => colecaoPreferida && f.colecao === colecaoPreferida) || cheias[0] || data[0];
  return escolhida.id;
}

export async function fetchFicha(ref: string, colecao?: string | null, colecaoPreferida?: string | null) {
  let q = sb().from("fichas_tecnicas").select("*").eq("produto_ref", ref);
  if (colecao) q = q.eq("colecao", colecao);
  else q = q.is("colecao", null);
  // Deveria existir só uma ficha por (ref, coleção), mas duplicatas já
  // aconteceram. Com maybeSingle() isso virava erro, a ficha abria em branco e
  // o próximo salvamento criava OUTRA duplicata — então pega a mais recente
  // (a que tem os últimos dados salvos) em vez de desistir.
  let { data: achadas, error } = await q.order("id", { ascending: false }).limit(1);
  // Referência que deixou de ser "clássico" (ex.: coleção mudou de CLÁSSICOS
  // para INVERNO 27) tem a ficha salva com temporada, e aqui procura sem.
  // Sem este fallback a ficha abria em branco e o salvamento automático criava
  // uma ficha vazia por cima — parecia que tudo tinha sido apagado. Usa a
  // temporada que tem conteúdo (ver escolherFichaDeTemporada); os salvamentos
  // seguintes atualizam essa mesma linha pelo id.
  if (!error && !achadas?.length && !colecao) {
    const id = await escolherFichaDeTemporada(ref, colecaoPreferida);
    if (id != null) ({ data: achadas, error } = await sb().from("fichas_tecnicas").select("*").eq("id", id).limit(1));
  }
  // Erro de leitura NÃO é "ficha não existe": devolver null aqui fazia a ficha
  // abrir em branco e o auto-save gravar o vazio por cima da ficha real.
  if (error) throw new Error(`Erro ao ler a ficha: ${error.message}`);
  if (!achadas?.length) return null;
  const data = achadas[0];
  const fid = data.id;
  const [tec, avi, pil, prv, ant] = await Promise.all([
    sb().from("ficha_tecidos").select("*").eq("ficha_id", fid).order("id"),
    sb().from("ficha_aviamentos").select("*").eq("ficha_id", fid).order("id"),
    sb().from("ficha_pilotagem").select("*").eq("ficha_id", fid).order("id"),
    sb().from("ficha_provas").select("*").eq("ficha_id", fid),
    sb().from("ficha_anotacoes").select("*").eq("ficha_id", fid),
  ]);
  const erroFilha = [tec, avi, pil, prv, ant].find(r => r.error)?.error;
  if (erroFilha) throw new Error(`Erro ao ler a ficha: ${erroFilha.message}`);
  const result: any = {
    id: fid, produto_ref: data.produto_ref,
    // Temporada da ficha encontrada: o lote usa para o cabeçalho, o LINE e o mostruário.
    colecao: data.colecao ?? null,
    imagem_url: data.imagem_url || null,
    imagem_modelo: data.imagem_modelo || null,
    imagem_modo_medir: data.imagem_modo_medir || null,
    imagem_frente: data.imagem_frente || null,
    imagem_costas: data.imagem_costas || null,
    observacoes: data.observacoes || "", obsFechamento: data.obs_fechamento || "", ncm: data.ncm || "",
    pantones: (data.pantones as Record<string,string>) || {},
    statusLiberacao: data.status_liberacao || "",
    estagio: data.estagio || "",
    provaInfo: data.prova_info || null,
    custoDet: data.custo_det || null,
    obsCusto: data.obs_custo || "",
    pesoCalculo: data.peso_calculo || null,
    tingimento: data.tingimento || null,
    qtdMost: {
      var01: data.qtd_most_var01 ?? null, var02: data.qtd_most_var02 ?? null,
      var03: data.qtd_most_var03 ?? null, var04: data.qtd_most_var04 ?? null,
      var05: data.qtd_most_var05 ?? null, var06: data.qtd_most_var06 ?? null,
    },
    tecidos: (tec.data || []).map((t: any) => ({ artigo: t.artigo, forn: t.fornecedor, preco: Number(t.preco) || 0, cores: t.cores || [], local: t.localizacao || "" })),
    aviamentos: (avi.data || []).map((a: any) => ({ item: a.item, cod: a.codigo, qtd: a.qtd, valor: Number(a.valor) || 0, local: a.localizacao || "", var01: a.var01 || "", var02: a.var02 || "", var03: a.var03 || "", var04: a.var04 || "", var05: a.var05 || "", var06: a.var06 || "" })),
    pilotagem: (pil.data || []).map((p: any) => ({ num: p.num, lacre: p.lacre || "", envio: p.data_envio || "", receb: p.data_recebimento || "", prova: p.data_prova || "", status: p.status || "" })),
    provas: Object.fromEntries((prv.data || []).map((p: any) => [p.ponto_cod, { p1: p.prova1, p2: p.prova2, p3: p.prova3 }])),
    anotacoes: Object.fromEntries((ant.data || []).map((a: any) => [`p${a.prova_num}`, { texto: a.anotacao || "", video: a.video_link || "" }])),
    estamparia: data.estamparia && Object.keys(data.estamparia).length > 0 ? data.estamparia : { artes: [{ posicao: "FRENTE", imagem: "", largura: "", localizacao: "" }, { posicao: "COSTAS", imagem: "", largura: "", localizacao: "" }, { posicao: "TAGLESS", imagem: "", largura: "", localizacao: "" }], tecnicas: [], simulacoes: { var01: { nome: "", imgSim: "", imgFoto: "", status: "" }, var02: { nome: "", imgSim: "", imgFoto: "", status: "" }, var03: { nome: "", imgSim: "", imgFoto: "", status: "" }, var04: { nome: "", imgSim: "", imgFoto: "", status: "" } }, observacoes: "" },
    importado: data.importado || false,
    clonadaDe: data.estamparia?.clonadaDe || "",
    tabelaEspecialAtiva: data.tabela_especial_ativa || false,
    pontosEspeciais: [] as any[],
    gradEspecial: [] as any[],
  };
  if (result.tabelaEspecialAtiva) {
    const [pe, ge] = await Promise.all([
      sb().from("ficha_pontos_especiais").select("*").eq("ficha_id", fid).order("ordem"),
      sb().from("ficha_graduacao_especial").select("*").eq("ficha_id", fid).order("ordem"),
    ]);
    const erroEsp = pe.error || ge.error;
    if (erroEsp) throw new Error(`Erro ao ler a tabela especial: ${erroEsp.message}`);
    result.pontosEspeciais = (pe.data || []).map((p: any) => ({ cod: p.cod, desc: p.descricao, tabela: p.valor_base, tol: p.tolerancia }));
    result.gradEspecial = (ge.data || []).map((g: any) => ({ desc: g.descricao, valores: g.valores || {}, ampliacoes: g.ampliacoes || {}, tol: g.tolerancia }));
  }
  return result;
}

// Temporadas diferentes de um clássico podem apontar pro mesmo arquivo de
// imagem, já que uma temporada nova nasce copiando a anterior. Antes de apagar
// o arquivo do Storage é preciso saber se outra ficha da mesma referência ainda
// o usa — senão trocar o desenho numa temporada quebra a imagem das outras.
export async function imagemUsadaEmOutraFicha(ref: string, fichaId: number | null, url: string): Promise<boolean> {
  if (!url) return false;
  const { data, error } = await sb().from("fichas_tecnicas").select("*").eq("produto_ref", ref);
  // Na dúvida (erro de consulta), prefere manter o arquivo a apagar algo em uso.
  if (error) { console.error("imagemUsadaEmOutraFicha:", error); return true; }
  return (data || []).some((f: any) =>
    f.id !== fichaId &&
    [f.imagem_url, f.imagem_modelo, f.imagem_modo_medir, f.imagem_frente, f.imagem_costas].includes(url)
  );
}

export async function saveFichaImagem(fichaId: number, field: string, url: string) {
  const { error } = await sb().from("fichas_tecnicas").update({ [field]: url }).eq("id", fichaId);
  if (error) console.error("saveFichaImagem:", error);
}

export async function upsertFicha(ref: string, f: any, colecao?: string | null) {
  // Campos base (sempre existem)
  const fichaBase = {
    observacoes: f.observacoes || "", obs_fechamento: f.obsFechamento || "",
    ncm: f.ncm || "", imagem_url: f.imagem_url || "", imagem_modelo: f.imagem_modelo || "",
    pantones: f.pantones || {}, estamparia: f.estamparia || {},
    status_liberacao: f.statusLiberacao || "",
    estagio: f.estagio || null,
    qtd_most_var01: f.qtdMost?.var01 ?? null, qtd_most_var02: f.qtdMost?.var02 ?? null,
    qtd_most_var03: f.qtdMost?.var03 ?? null, qtd_most_var04: f.qtdMost?.var04 ?? null,
    qtd_most_var05: f.qtdMost?.var05 ?? null, qtd_most_var06: f.qtdMost?.var06 ?? null,
  };
  // Campos extras (requerem migration SQL)
  const fichaExtras = {
    imagem_modo_medir: f.imagem_modo_medir || "",
    prova_info: f.provaInfo || null,
    custo_det: f.custoDet || null,
    obs_custo: f.obsCusto || "",
    peso_calculo: f.pesoCalculo || null,
    tingimento: f.tingimento || null,
    imagem_frente: f.imagem_frente || "",
    imagem_costas: f.imagem_costas || "",
  };
  let fid = f.id;
  // Qualquer parte que não gravou faz o save voltar null (erro na tela).
  let falhou = false;
  if (!fid) {
    // Antes de criar, confere se já existe ficha pra essa (ref, coleção): se a
    // leitura falhou ou dois salvamentos correram juntos, criar de novo geraria
    // uma duplicata — e a partir daí toda ficha aberta vinha vazia.
    let busca = sb().from("fichas_tecnicas").select("id").eq("produto_ref", ref);
    busca = colecao ? busca.eq("colecao", colecao) : busca.is("colecao", null);
    const { data: existentes } = await busca.order("id", { ascending: false }).limit(1);
    if (existentes?.length) fid = existentes[0].id;
  }
  if (!fid) {
    // Tenta inserir com todos os campos; se falhar por coluna ausente, insere sem extras
    let result = await sb().from("fichas_tecnicas").insert({
      produto_ref: ref, colecao: colecao || null, ...fichaBase, ...fichaExtras,
    }).select().single();
    if (result.error) {
      console.error("upsertFicha insert sem os campos extras (prova, custo, imagens):", result.error.message);
      falhou = true;
      result = await sb().from("fichas_tecnicas").insert({
        produto_ref: ref, colecao: colecao || null, ...fichaBase,
      }).select().single();
    }
    if (result.error) { console.error("upsertFicha insert:", result.error); return null; }
    fid = result.data.id;
  } else {
    // Update com todos os campos
    let { error } = await sb().from("fichas_tecnicas").update({ ...fichaBase, ...fichaExtras }).eq("id", fid);
    // Se falhou (coluna não existe), tenta só com campos base — mas aí as
    // informações de prova, custo e fotos não gravaram, e a tela tem que saber.
    if (error) {
      console.error("upsertFicha update sem os campos extras (prova, custo, imagens):", error.message);
      falhou = true;
      const retry = await sb().from("fichas_tecnicas").update(fichaBase).eq("id", fid);
      error = retry.error;
    }
    if (error) { console.error("upsertFicha update:", error); return null; }
  }
  // Linhas filhas: apaga e regrava (a ordem de inserção é a ordem da ficha —
  // o 1º tecido é o Tec.01, que define as variantes), mas com rede de
  // segurança em regravarFilhas: duplicata sai antes, e se a inserção falhar
  // as linhas antigas voltam em vez de a ficha ficar sem tecido/aviamento.
  const tecidos = (f.tecidos || []).map((t: any) => ({ ficha_id: fid, artigo: t.artigo, fornecedor: t.forn || "", preco: t.preco || 0, cores: t.cores || [], localizacao: (t.local || "").trim() }));
  const aviamentos = (f.aviamentos || []).map((a: any) => ({ ficha_id: fid, item: a.item, codigo: a.cod, qtd: a.qtd || 1, valor: a.valor || 0, localizacao: a.local || "", var01: a.var01 || "", var02: a.var02 || "", var03: a.var03 || "", var04: a.var04 || "", var05: a.var05 || "", var06: a.var06 || "" }));
  const pilotagem = (f.pilotagem || []).map((p: any) => ({ ficha_id: fid, num: p.num || "", lacre: p.lacre || "", data_envio: p.envio || null, data_recebimento: p.receb || null, data_prova: p.prova || null, status: p.status || "" }));
  const provas = Object.entries(f.provas || {})
    .filter(([, v]: any) => v.p1 || v.p2 || v.p3)
    .map(([cod, v]: any) => ({ ficha_id: fid, ponto_cod: cod, prova1: v.p1 || "", prova2: v.p2 || "", prova3: v.p3 || "" }));
  const anotacoes = Object.entries(f.anotacoes || {}).map(([k, v]: any) => {
    const n = parseInt(k.replace("p", ""));
    return !isNaN(n) ? { ficha_id: fid, prova_num: n, anotacao: v.texto || "", video_link: v.video || "" } : null;
  }).filter(Boolean) as any[];
  const resultados = await Promise.all([
    regravarFilhas("ficha_tecidos", fid, tecidos, l => `${l.artigo}|${l.localizacao}`),
    regravarFilhas("ficha_aviamentos", fid, aviamentos, l => String(l.codigo ?? "")),
    regravarFilhas("ficha_pilotagem", fid, pilotagem, l => String(l.num ?? "")),
    regravarFilhas("ficha_provas", fid, provas, l => String(l.ponto_cod ?? "")),
    regravarFilhas("ficha_anotacoes", fid, anotacoes, l => String(l.prova_num ?? "")),
  ]);
  if (resultados.some(ok => !ok)) falhou = true;
  // Ficha de importado (rótulos em inglês) — gravado à parte de propósito: se
  // ainda não rodaram a migration 030, só este campo se perde, em vez de o
  // salvamento inteiro cair no retry sem os campos extras.
  if (f.importado !== undefined) {
    const { error } = await sb().from("fichas_tecnicas").update({ importado: !!f.importado }).eq("id", fid);
    if (error) console.error("upsertFicha/importado (falta a migration 030?):", error.message);
  }
  // Tabela especial
  if (f.tabelaEspecialAtiva !== undefined) {
    const { error } = await sb().from("fichas_tecnicas").update({ tabela_especial_ativa: f.tabelaEspecialAtiva }).eq("id", fid);
    if (error) { console.error("upsertFicha/tabela_especial_ativa:", error.message); falhou = true; }
  }
  // Grava por UPSERT na chave única (ficha_id+cod / ficha_id+descricao) em vez
  // de apagar e reinserir: o DELETE é restrito a admin, então para os demais
  // ele não apagava nada, a reinserção batia no índice único e falhava calada
  // — a ficha reabria com a cópia antiga (a da tabela base).
  if (f.tabelaEspecialAtiva && f.pontosEspeciais) {
    await gravarLinhasEspeciais("ficha_pontos_especiais", fid, "cod",
      f.pontosEspeciais.map((p: any, i: number) => ({ ficha_id: fid, cod: p.cod, descricao: p.desc, valor_base: p.tabela || "", tolerancia: p.tol || "1,0 + OU -", ordem: i })));
  }
  if (f.tabelaEspecialAtiva && f.gradEspecial) {
    await gravarLinhasEspeciais("ficha_graduacao_especial", fid, "descricao",
      f.gradEspecial.map((g: any, i: number) => ({ ficha_id: fid, descricao: g.desc, valores: g.valores || {}, ampliacoes: g.ampliacoes || {}, tolerancia: g.tol || "1,0 + OU -", ordem: i })));
  }
  return falhou ? null : fid;
}

// Regrava as linhas filhas de uma ficha sem risco de perder o que havia:
//   1. tira duplicatas da chave única (senão a inserção inteira falha);
//   2. guarda as linhas atuais;
//   3. apaga e insere as novas — se a inserção falhar, reinsere as antigas.
// Se o DELETE for negado (RLS), nada é apagado e a inserção também falha pelo
// índice único: a ficha fica como estava e o save avisa erro. Devolve false
// quando a gravação não aconteceu.
async function regravarFilhas(tabela: string, fid: number, linhas: any[], chave: (l: any) => string): Promise<boolean> {
  const vistas = new Set<string>();
  const unicas = linhas.filter(l => { const k = chave(l); if (vistas.has(k)) return false; vistas.add(k); return true; });
  const antes = await sb().from(tabela).select("*").eq("ficha_id", fid).order("id");
  if (antes.error) { console.error(`upsertFicha/${tabela} (ler):`, antes.error.message); return false; }
  const del = await sb().from(tabela).delete().eq("ficha_id", fid);
  if (del.error) { console.error(`upsertFicha/${tabela} (apagar):`, del.error.message); return false; }
  if (!unicas.length) return true;
  let ins = await sb().from(tabela).insert(unicas);
  if (!ins.error) return true;
  console.error(`upsertFicha/${tabela}:`, ins.error.message);
  const antigas = (antes.data || []).map(({ id, created_at, ...l }: any) => l);
  if (antigas.length) {
    const volta = await sb().from(tabela).insert(antigas);
    if (volta.error) console.error(`upsertFicha/${tabela} (restaurar):`, volta.error.message);
  }
  return false;
}

async function gravarLinhasEspeciais(tabela: string, fid: number, chave: "cod" | "descricao", linhas: any[]) {
  // Chave repetida no mesmo upsert dá erro no Postgres; fica a primeira.
  const vistas = new Set<string>();
  const unicas = linhas.filter(l => { const k = String(l[chave] ?? ""); if (vistas.has(k)) return false; vistas.add(k); return true; });
  if (unicas.length) {
    const { error } = await sb().from(tabela).upsert(unicas, { onConflict: `ficha_id,${chave}` });
    if (error) { console.error(`upsertFicha/${tabela}:`, error.message); throw new Error(error.message); }
  }
  // Linhas que saíram da tabela especial (o delete pode ser negado a quem não é admin).
  const { data: atuais } = await sb().from(tabela).select(`id, ${chave}`).eq("ficha_id", fid);
  const sobra = (atuais || []).filter((r: any) => !vistas.has(String(r[chave] ?? ""))).map((r: any) => r.id);
  if (sobra.length) {
    const { error } = await sb().from(tabela).delete().in("id", sobra);
    if (error) console.error(`upsertFicha/${tabela} (remover sobras):`, error.message);
  }
}

// ══ EXPLOSÃO DE AVIAMENTOS ══
export async function fetchExplosaoData() {
  const [fichas, avFichas, avLib, comprasVar, tecFichas] = await Promise.all([
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("id, produto_ref, colecao, ordem, qtd_most_var01, qtd_most_var02, qtd_most_var03, qtd_most_var04, qtd_most_var05, qtd_most_var06").range(de, ate), "fetchExplosaoData/fichas"),
    selectAll((de, ate) => sb().from("ficha_aviamentos").select("ficha_id, codigo, qtd, valor, localizacao, var01, var02, var03, var04, var05, var06").range(de, ate), "fetchExplosaoData/avFichas"),
    selectAll((de, ate) => sb().from("aviamentos").select("codigo, nome, fornecedor, preco, imagem, imagens_cores, codigo_fornecedor").range(de, ate), "fetchExplosaoData/avLib"),
    // As datas de entrega entram porque a explosão em modo Produção só conta
    // pedido ainda não entregue (data vazia ou de hoje pra frente).
    // O pedido entra porque compra sem pedido e sem data não conta (× 0).
    selectAll((de, ate) => sb().from("produto_variante_compras").select("produto_id, cor, qtd_compra1, pedido1, data_entrega1, qtd_compra2, pedido2, data_entrega2").range(de, ate), "fetchExplosaoData/comprasVar"),
    // Cores do tecido por ficha (1º tecido, "Tec.01") — é o que define qual
    // variante (VAR 01, VAR 02...) tem qual cor de peça, pra casar com a cor
    // do aviamento escolhida na mesma variante.
    selectAll((de, ate) => sb().from("ficha_tecidos").select("ficha_id, cores").order("id").range(de, ate), "fetchExplosaoData/tecFichas"),
  ]);
  return {
    fichas: fichas as { id: number; produto_ref: string; colecao: string | null; ordem: number | null; qtd_most_var01: number|null; qtd_most_var02: number|null; qtd_most_var03: number|null; qtd_most_var04: number|null; qtd_most_var05: number|null; qtd_most_var06: number|null }[],
    avFichas: avFichas as { ficha_id: number; codigo: string; qtd: number; valor: number; localizacao: string; var01: string; var02: string; var03: string; var04: string; var05: string; var06: string }[],
    avLib: avLib as { codigo: string; nome: string; fornecedor: string; preco: number; imagem: string; imagens_cores: Record<string, string>; codigo_fornecedor: string }[],
    comprasVar: comprasVar as { produto_id: number; cor: string; qtd_compra1: number|null; pedido1: string|null; data_entrega1: string|null; qtd_compra2: number|null; pedido2: string|null; data_entrega2: string|null }[],
    tecFichas: tecFichas as { ficha_id: number; cores: string[] }[],
  };
}

// ══ TABELAS DE MEDIDAS ══
export async function fetchTabelasMedidas() {
  // Tenta buscar com imagem_modo_medir; se a coluna não existir, busca só id e nome
  const { data, error } = await sb().from("tabelas_medidas").select("id, nome, imagem_modo_medir, tamanhos, tamanho_base, area_media").order("nome");
  if (error) {
    const { data: fallback } = await sb().from("tabelas_medidas").select("id, nome").order("nome");
    return fallback || [];
  }
  return data || [];
}
export async function saveTabelaImagemModoMedir(id: number, url: string) {
  const { error } = await sb().from("tabelas_medidas").update({ imagem_modo_medir: url }).eq("id", id);
  if (error) console.error("saveTabelaImagemModoMedir (coluna pode não existir ainda):", error);
}
// Área média da modelagem, em m² por peça (vazio = null)
export async function saveTabelaAreaMedia(id: number, area: string) {
  const n = parseFloat(String(area ?? "").replace(",", "."));
  const { error } = await sb().from("tabelas_medidas").update({ area_media: isNaN(n) ? null : n }).eq("id", id);
  if (error) console.error("saveTabelaAreaMedia:", error);
}
export async function fetchTabelaPontos(tabelaId: number) {
  const { data, error } = await sb().from("tabela_medida_pontos").select("*").eq("tabela_id", tabelaId).order("ordem");
  if (error) console.error("fetchTabelaPontos:", error);
  return data || [];
}
export async function fetchGraduacoes(tabelaId: number) {
  const { data, error } = await sb().from("graduacoes").select("*").eq("tabela_id", tabelaId).order("ordem");
  if (error) console.error("fetchGraduacoes:", error);
  return data || [];
}
export async function createTabelaMedidas(nome: string, tamanhos: string[] = [], tamanhoBase = "") {
  const { data, error } = await sb().from("tabelas_medidas").insert({ nome, tamanhos, tamanho_base: tamanhoBase }).select().single();
  if (error) console.error("createTabelaMedidas:", error);
  return data;
}
// Edita nome, grade e tamanho base de uma tabela já cadastrada. O nome também
// está gravado em produtos.tab_medidas e fichas_tecnicas.tabela_medidas (é por
// ele que a ficha acha os pontos) — renomear leva os dois junto, senão as
// fichas dessa tabela abririam sem medidas.
export async function updateTabelaMedidas(
  id: number, nomeAntigo: string, dados: { nome: string; tamanhos: string[]; tamanho_base: string },
): Promise<string | null> {
  const nome = dados.nome.trim().toUpperCase();
  if (!nome) return "Informe o nome da tabela.";
  if (nome !== nomeAntigo) {
    const { data: outra } = await sb().from("tabelas_medidas").select("id").eq("nome", nome).neq("id", id).maybeSingle();
    if (outra) return `Já existe uma tabela chamada "${nome}".`;
  }
  const { error } = await sb().from("tabelas_medidas").update({ nome, tamanhos: dados.tamanhos, tamanho_base: dados.tamanho_base }).eq("id", id);
  if (error) { console.error("updateTabelaMedidas:", error); return "Não foi possível salvar a tabela."; }
  if (nome !== nomeAntigo) {
    const [p, f] = await Promise.all([
      sb().from("produtos").update({ tab_medidas: nome }).eq("tab_medidas", nomeAntigo),
      sb().from("fichas_tecnicas").update({ tabela_medidas: nome }).eq("tabela_medidas", nomeAntigo),
    ]);
    if (p.error || f.error) {
      console.error("updateTabelaMedidas (refs):", p.error || f.error);
      return "A tabela foi renomeada, mas nem todos os produtos/fichas foram atualizados. Avise o suporte.";
    }
  }
  return null;
}
export async function deleteTabelaMedidas(id: number) {
  const { error } = await sb().from("tabelas_medidas").delete().eq("id", id);
  if (error) console.error("deleteTabelaMedidas:", error);
}
// Pontos e graduação eram regravados por inteiro (apaga + insere): se o insert
// falhava depois do delete, a tabela ficava vazia (05 - CASACO MOLETOM CAPUZ
// perdeu os pontos assim).
//
// O DELETE dessas tabelas é só de admin (RLS, migration 004). Para quem não é
// admin o "apaga" não apagava nada e não dava erro; a reinserção então somava
// as linhas novas às antigas (com a mesma ordem) — a tabela ficava em dobro e a
// ficha mostrava as medidas velhas. Agora a gravação ATUALIZA as linhas que já
// existem (UPDATE é liberado a todos), insere só as que sobram e apaga só as que
// saíram. Se esse apagar for negado, devolve um aviso em vez de ficar calada.
async function regravarLinhasDaTabela(table: string, tabelaId: number, rows: any[]): Promise<string | null> {
  const { data: antigas, error: lerErr } = await sb().from(table).select("id").eq("tabela_id", tabelaId).order("ordem").order("id");
  if (lerErr) { console.error(`${table} (select):`, lerErr); return "Não foi possível salvar a tabela de medidas."; }
  const ids = (antigas || []).map((r: any) => r.id);
  const comuns = Math.min(ids.length, rows.length);
  const updates = await Promise.all(
    rows.slice(0, comuns).map((r, i) => sb().from(table).update(r).eq("id", ids[i])),
  );
  const erroUpd = updates.find(u => u.error)?.error;
  if (erroUpd) { console.error(`${table} (update):`, erroUpd); return "Não foi possível salvar a tabela de medidas."; }
  if (rows.length > comuns) {
    const { error } = await sb().from(table).insert(rows.slice(comuns));
    if (error) { console.error(`${table} (insert):`, error); return "Não foi possível salvar as linhas novas da tabela de medidas."; }
  }
  const sobram = ids.slice(comuns);
  if (sobram.length) {
    const { data: apagadas, error } = await sb().from(table).delete().in("id", sobram).select("id");
    if (error || (apagadas || []).length < sobram.length) {
      console.error(`${table} (delete):`, error || `apagou ${(apagadas || []).length} de ${sobram.length}`);
      return "Linhas removidas da tabela de medidas não puderam ser apagadas (só admin pode apagar). Peça a um admin para remover.";
    }
  }
  return null;
}
export async function upsertPontos(tabelaId: number, pontos: any[]) {
  const rows = pontos.map((p, i) => ({ tabela_id: tabelaId, cod: p.cod, descricao: p.desc || p.descricao, valor_base: p.tabela || p.valor_base || "", tolerancia: p.tol || p.tolerancia || "1,0 + OU -", ordem: i }));
  return regravarLinhasDaTabela("tabela_medida_pontos", tabelaId, rows);
}
export async function upsertGraduacoes(tabelaId: number, grads: any[]) {
  const rows = grads.map((g, i) => ({ tabela_id: tabelaId, descricao: g.desc || g.descricao, valores: g.valores || {}, ampliacoes: g.ampliacoes || {}, tolerancia: g.tol || g.tolerancia || "1,0 + OU -", ordem: i }));
  return regravarLinhasDaTabela("graduacoes", tabelaId, rows);
}
export async function fetchPontosByTabelaNome(nome: string) {
  const { data: tab } = await sb().from("tabelas_medidas").select("id").eq("nome", nome).maybeSingle();
  if (!tab) return [];
  const { data } = await sb().from("tabela_medida_pontos").select("*").eq("tabela_id", tab.id).order("ordem");
  return (data || []).map((p: any) => ({ cod: p.cod, desc: p.descricao, tabela: p.valor_base, tol: p.tolerancia }));
}

// Devolve a graduação junto com o esquema de tamanhos da tabela — a ficha
// precisa saber quais tamanhos existem e qual é a base para montar as colunas.
export async function fetchGraduacoesByTabelaNome(nome: string): Promise<{ tamanhos: string[]; base: string; linhas: any[] }> {
  const vazio = { tamanhos: [], base: "", linhas: [] };
  const { data: tab } = await sb().from("tabelas_medidas").select("id, tamanhos, tamanho_base").eq("nome", nome).maybeSingle();
  if (!tab) return vazio;
  const { data } = await sb().from("graduacoes").select("*").eq("tabela_id", tab.id).order("ordem");
  return {
    tamanhos: tab.tamanhos || [],
    base: tab.tamanho_base || "",
    linhas: (data || []).map((g: any) => ({ desc: g.descricao, valores: g.valores || {}, ampliacoes: g.ampliacoes || {}, tol: g.tolerancia })),
  };
}

// Nomes das tabelas de medidas, pro select da coluna "Tab. medidas".
// Lista TODAS as tabelas do cadastro, inclusive as que ainda não têm pontos:
// acessórios (07 - ÚNICO) são tamanho único e ficam sem medidas, mas precisam
// poder ser escolhidos no produto.
export async function fetchNomesTabelasMedidas() {
  const { data, error } = await sb().from("tabelas_medidas").select("nome").order("nome");
  if (error) { console.error("fetchNomesTabelasMedidas:", error); return []; }
  return (data || []).map((t: any) => t.nome);
}

// ══ LAUDO DE PRÉ-PRODUÇÃO ══
// Uma referência pode ter vários pedidos de produção, cada um medido em
// cores diferentes e aprovado/reprovado separadamente — por isso o laudo é
// por PEDIDO (ficha_laudo_pp_pedidos), não por ficha. As medidas em si
// (ficha_laudo_pp) apontam pro pedido.
// Datas por pedido (migration 039): entrega da produção (copiada do Linx),
// entrega da pré e laudo feito. Lidas com select("*") para o app não quebrar
// se a migration ainda não tiver rodado — os campos só vêm vazios.
export type LaudoPPPedido = {
  id: number; numero_pedido: string; status: string; updated_at: string;
  data_entrega_producao: string; data_entrega_pre: string; data_laudo: string;
  correcao_de: number | null;   // laudo de correção: id do laudo reprovado (migration 042)
  tem_foto: boolean;            // "foto do produto" é obrigatória para fechar o laudo (migration 044)
};
type LaudoPPDatas = { data_entrega_producao?: string | null; data_entrega_pre?: string | null; data_laudo?: string | null };

const laudoPPDeLinha = (r: any): LaudoPPPedido => ({
  id: r.id, numero_pedido: r.numero_pedido || "", status: r.status || "", updated_at: r.updated_at || "",
  data_entrega_producao: r.data_entrega_producao || "", data_entrega_pre: r.data_entrega_pre || "", data_laudo: r.data_laudo || "",
  correcao_de: r.correcao_de ?? null,
  tem_foto: !!r.foto_produto,
});

export async function fetchLaudoPPPedidos(fichaId: number): Promise<LaudoPPPedido[]> {
  const { data, error } = await sb().from("ficha_laudo_pp_pedidos").select("*").eq("ficha_id", fichaId).order("updated_at", { ascending: false });
  if (error) { console.error("fetchLaudoPPPedidos:", error); return []; }
  return (data || []).map(laudoPPDeLinha);
}

// Data de entrega da produção corrigida à mão (pedidos_producao, migration
// 040). Vazio = desfaz; a sincronização volta a cuidar do pedido.
export async function setProducaoEntregue(ref: string, numero: string, data: string): Promise<string | null> {
  const { error } = await sb().from("pedidos_producao").upsert(
    data
      ? { ref, numero, entregue_em: data, entregue_manual: true, situacao: "ENTREGUE" }
      : { ref, numero, entregue_em: null, entregue_manual: false },
    { onConflict: "ref,numero" });
  if (error) { console.error("setProducaoEntregue:", error); return error.message || "Erro ao salvar"; }
  return null;
}

// Todos os laudos de pré-produção, com a ref (para o resumo da aba).
export async function fetchLaudosPPTodos(): Promise<(LaudoPPPedido & { ref: string })[]> {
  const [laudos, fichas] = await Promise.all([
    selectAll((de, ate) => sb().from("ficha_laudo_pp_pedidos").select("*").order("id").range(de, ate), "fetchLaudosPPTodos"),
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("id, produto_ref").order("id").range(de, ate), "fetchLaudosPPTodos/fichas"),
  ]);
  const refDe: Record<number, string> = {};
  fichas.forEach((f: any) => { refDe[f.id] = f.produto_ref; });
  return laudos
    .filter((l: any) => refDe[l.ficha_id])
    .map((l: any) => ({ ...laudoPPDeLinha(l), ref: refDe[l.ficha_id] }));
}

export async function criarLaudoPPPedido(fichaId: number, inicial?: { numero_pedido?: string } & LaudoPPDatas): Promise<number | null> {
  const ins = async (row: any) => sb().from("ficha_laudo_pp_pedidos").insert(row).select("id").single();
  let { data, error } = await ins({ ficha_id: fichaId, ...(inicial || {}) });
  // Sem a migration 039 a coluna de data não existe: cria só com o número.
  if (error && inicial?.data_entrega_producao !== undefined) {
    ({ data, error } = await ins({ ficha_id: fichaId, numero_pedido: inicial.numero_pedido || "" }));
  }
  if (error) { console.error("criarLaudoPPPedido:", error); return null; }
  return data!.id;
}

// Laudo reprovado para corrigir: abre um laudo novo, em branco, para a pré
// corrigida — mesmo pedido, mesma entrega da produção e mesmas cores por
// tamanho; medidas, fotos, datas e status começam do zero.
export async function criarLaudoPPCorrecao(laudoId: number): Promise<{ id: number | null; erro: string | null }> {
  const { data: orig, error: e1 } = await sb().from("ficha_laudo_pp_pedidos").select("*").eq("id", laudoId).maybeSingle();
  if (e1 || !orig) return { id: null, erro: e1?.message || "Laudo original não encontrado." };
  const { data, error } = await sb().from("ficha_laudo_pp_pedidos").insert({
    ficha_id: orig.ficha_id, numero_pedido: orig.numero_pedido || "", correcao_de: laudoId,
    data_entrega_producao: orig.data_entrega_producao || null, cores_tamanho: orig.cores_tamanho || {},
  }).select("id").single();
  if (error) { console.error("criarLaudoPPCorrecao:", error); return { id: null, erro: error.message }; }
  return { id: data!.id, erro: null };
}

export async function fetchLaudoPPPedido(id: number): Promise<({ numero_pedido: string; status: string; comentarios: string; fotos: string[]; cores_tamanho: Record<string, string>; checklist: Record<string, string>; foto_produto: string; video_url: string } & LaudoPPPedido) | null> {
  const { data, error } = await sb().from("ficha_laudo_pp_pedidos").select("*").eq("id", id).maybeSingle();
  if (error) { console.error("fetchLaudoPPPedido:", error); return null; }
  if (!data) return null;
  return {
    ...laudoPPDeLinha(data),
    comentarios: data.comentarios || "", fotos: data.fotos || [], cores_tamanho: data.cores_tamanho || {},
    checklist: data.checklist || {}, foto_produto: data.foto_produto || "", video_url: data.video_url || "",
  };
}

export async function upsertLaudoPPPedido(id: number, patch: { numero_pedido?: string; status?: string; comentarios?: string; fotos?: string[]; cores_tamanho?: Record<string, string>; checklist?: Record<string, string>; foto_produto?: string | null; video_url?: string | null } & LaudoPPDatas): Promise<string | null> {
  const { error } = await sb().from("ficha_laudo_pp_pedidos").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) { console.error("upsertLaudoPPPedido:", error); return error.message || "Erro ao salvar"; }
  return null;
}

// As medidas em ficha_laudo_pp caem junto via ON DELETE CASCADE (laudo_pedido_id).
export async function deleteLaudoPPPedido(id: number): Promise<string | null> {
  const { error } = await sb().from("ficha_laudo_pp_pedidos").delete().eq("id", id);
  if (error) { console.error("deleteLaudoPPPedido:", error); return error.message || "Erro ao excluir laudo"; }
  return null;
}

// Medida aferida por ponto e por tamanho da grade (diferente de ficha_provas,
// que guarda só 1 valor por ponto — aqui é preciso medir cada tamanho).
export async function fetchLaudoPPMedidas(laudoPedidoId: number): Promise<Record<string, Record<string, string>>> {
  const { data, error } = await sb().from("ficha_laudo_pp").select("ponto_cod, valores").eq("laudo_pedido_id", laudoPedidoId);
  if (error) { console.error("fetchLaudoPPMedidas:", error); return {}; }
  return Object.fromEntries((data || []).map((r: any) => [r.ponto_cod, r.valores || {}]));
}

export async function upsertLaudoPPMedidas(laudoPedidoId: number, medidas: Record<string, Record<string, string>>) {
  await sb().from("ficha_laudo_pp").delete().eq("laudo_pedido_id", laudoPedidoId);
  const rows = Object.entries(medidas)
    .filter(([, valores]) => Object.values(valores || {}).some(v => String(v ?? "").trim() !== ""))
    .map(([ponto_cod, valores]) => ({ laudo_pedido_id: laudoPedidoId, ponto_cod, valores }));
  if (!rows.length) return;
  const { error } = await sb().from("ficha_laudo_pp").insert(rows);
  if (error) console.error("upsertLaudoPPMedidas:", error);
}

// Fetch all product variants (ref -> cores[]) from ficha_tecidos
// Variante = cor da peça, que é a cor do 1º tecido da ficha (Tec.01). Os
// tecidos secundários (forro, correntinha, ribana...) têm cor por variante
// também, mas não criam variante nova — antes a cor "PT" de uma correntinha
// aparecia como variante da calça (22010021).
function soTecidoPrincipal<T extends { ficha_id?: number }>(linhas: T[]): T[] {
  const vistas = new Set<number>();
  return linhas.filter(t => { const id = Number(t.ficha_id); if (vistas.has(id)) return false; vistas.add(id); return true; });
}

export async function fetchAllVariantes(): Promise<Record<string, string[]>> {
  const tecidos = soTecidoPrincipal(await selectAll((de, ate) => sb().from("ficha_tecidos").select("ficha_id, cores, fichas_tecnicas!inner(produto_ref, colecao)").order("id").range(de, ate), "fetchAllVariantes"));
  const result: Record<string, string[]> = {};
  tecidos.forEach((t: any) => {
    const ref = t.fichas_tecnicas?.produto_ref;
    if (!ref || !t.cores?.length) return;
    if (!result[ref]) result[ref] = [];
    t.cores.forEach((c: string) => { if (c && !result[ref].includes(c)) result[ref].push(c); });
  });
  return result;
}

// Botão "+ Cor" das Variantes: põe a cor na próxima variante livre do Tec.01
// da ficha (a variante é a cor do Tec.01), sem abrir a ficha. A ficha e o PDF
// leem dali, então a cor já aparece nos dois. temporada = ficha do clássico;
// sem ela, a ficha "da coleção" (mesma busca de quando a ficha é aberta).
export async function adicionarCorNaFicha(ref: string, cor: string, temporada?: string | null): Promise<{ erro: string | null; coresAntes?: string[]; coresDepois?: string[] }> {
  if (!ref || !cor) return { erro: "Escolha a cor." };
  let ficha: any = null;
  try { ficha = await fetchFicha(ref, temporada || null); } catch (e: any) { return { erro: e?.message || "Erro ao ler a ficha" }; }
  if (!ficha?.id) return { erro: `A referência ${ref} ainda não tem ficha técnica. Abra a ficha uma vez para criá-la.` };

  const { data: tecs, error } = await sb().from("ficha_tecidos").select("id, cores").eq("ficha_id", ficha.id).order("id").limit(1);
  if (error) return { erro: error.message };
  const principal = tecs?.[0];
  if (!principal) return { erro: `A ficha de ${ref} ainda não tem tecido. Escolha o tecido no Desenvolvimento.` };

  const cores: string[] = [...(principal.cores || [])];
  while (cores.length < 6) cores.push("");
  if (cores.includes(cor)) return { erro: `${cor} já é variante de ${ref}.` };
  const livre = cores.findIndex(c => !c);
  if (livre < 0 || livre > 5) return { erro: `A ficha de ${ref} já tem as 6 variantes preenchidas.` };
  const coresAntes = cores.filter(Boolean);
  cores[livre] = cor;

  const { error: e1 } = await sb().from("ficha_tecidos").update({ cores }).eq("id", principal.id);
  if (e1) return { erro: e1.message };

  // A ficha mostra no mínimo 4 colunas de variante e guarda quantas usa em
  // estamparia.numVariantes: a 5ª e a 6ª cor só aparecem se esse número subir.
  const est = ficha.estamparia || {};
  if (livre + 1 > Math.max(4, Number(est.numVariantes) || 4)) {
    const { error: e2 } = await sb().from("fichas_tecnicas").update({ estamparia: { ...est, numVariantes: livre + 1 } }).eq("id", ficha.id);
    if (e2) console.error("adicionarCorNaFicha/numVariantes:", e2);
  }
  return { erro: null, coresAntes, coresDepois: cores.filter(Boolean) };
}

// Cód. fornecedor / Pantone de cada variante, o mesmo campo "PANTONE /
// CÓDIGO" do Tec.01 na ficha (fichas_tecnicas.pantones.var01…var06, na
// posição da cor no Tec.01). Chave: `${ref}|${temporada ou ""}|${cor}`.
export type PantoneVariante = { fichaId: number; varKey: string; valor: string };
const VAR_KEYS = ["var01", "var02", "var03", "var04", "var05", "var06"];

export async function fetchPantonesVariantes(): Promise<Record<string, PantoneVariante>> {
  const [fichas, tecs] = await Promise.all([
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("id, produto_ref, colecao, pantones").order("id").range(de, ate), "fetchPantonesVariantes/fichas"),
    selectAll((de, ate) => sb().from("ficha_tecidos").select("ficha_id, cores").order("id").range(de, ate), "fetchPantonesVariantes/tecidos"),
  ]);
  const principal = soTecidoPrincipal(tecs as any[]);
  const coresPorFicha: Record<number, string[]> = {};
  principal.forEach((t: any) => { coresPorFicha[Number(t.ficha_id)] = t.cores || []; });
  const out: Record<string, PantoneVariante> = {};
  // Fichas mais novas por último: em duplicata vale a mais recente.
  fichas.forEach((f: any) => {
    const cores = coresPorFicha[f.id] || [];
    cores.forEach((cor: string, i: number) => {
      if (!cor || i > 5) return;
      out[`${f.produto_ref}|${f.colecao || ""}|${cor}`] = { fichaId: f.id, varKey: VAR_KEYS[i], valor: String(f.pantones?.[VAR_KEYS[i]] || "") };
    });
  });
  return out;
}

/** Grava o código de uma variante direto na ficha (lê o JSON atual e troca só a chave). */
export async function salvarPantoneVariante(fichaId: number, varKey: string, valor: string): Promise<string | null> {
  const { data, error } = await sb().from("fichas_tecnicas").select("pantones").eq("id", fichaId).maybeSingle();
  if (error) return error.message;
  const pantones = { ...((data?.pantones as any) || {}), [varKey]: valor.trim() };
  const { error: e2 } = await sb().from("fichas_tecnicas").update({ pantones }).eq("id", fichaId);
  return e2 ? e2.message : null;
}

// Fetch season-specific variants for classic refs: ref -> colecao -> cores[]
export async function fetchVariantesPorColecao(): Promise<Record<string, Record<string, string[]>>> {
  const tecidos = soTecidoPrincipal(await selectAll((de, ate) => sb().from("ficha_tecidos").select("ficha_id, cores, fichas_tecnicas!inner(produto_ref, colecao)").order("id").range(de, ate), "fetchVariantesPorColecao"));
  const result: Record<string, Record<string, string[]>> = {};
  tecidos.forEach((t: any) => {
    const ref = t.fichas_tecnicas?.produto_ref;
    const col = t.fichas_tecnicas?.colecao;
    if (!ref || !col || !t.cores?.length) return;
    if (!result[ref]) result[ref] = {};
    if (!result[ref][col]) result[ref][col] = [];
    t.cores.forEach((c: string) => { if (c && !result[ref][col].includes(c)) result[ref][col].push(c); });
  });
  return result;
}

// NCM de cada ficha: chave "ref|temporada" ("" = ficha sem temporada).
export async function fetchNcmPorFicha(): Promise<Record<string, string>> {
  const fichas = await selectAll((de, ate) => sb().from("fichas_tecnicas").select("produto_ref, colecao, ncm").not("ncm", "is", null).neq("ncm", "").order("id").range(de, ate), "fetchNcmPorFicha");
  const result: Record<string, string> = {};
  fichas.forEach((f: any) => { if (f.produto_ref && f.ncm) result[`${f.produto_ref}|${f.colecao || ""}`] = String(f.ncm).trim(); });
  return result;
}

// Temporadas em que cada ref tem ficha (clássicos: fichas_tecnicas.colecao).
// Usado nos filtros de coleção: INVERNO 27 também traz o clássico que tem
// ficha na temporada INVERNO 27, mesmo sem cor cadastrada ainda.
export async function fetchTemporadasPorRef(): Promise<Record<string, string[]>> {
  const fichas = await selectAll((de, ate) => sb().from("fichas_tecnicas").select("produto_ref, colecao").not("colecao", "is", null).order("id").range(de, ate), "fetchTemporadasPorRef");
  const result: Record<string, string[]> = {};
  fichas.forEach((f: any) => {
    if (!f.produto_ref || !f.colecao) return;
    (result[f.produto_ref] ||= []);
    if (!result[f.produto_ref].includes(f.colecao)) result[f.produto_ref].push(f.colecao);
  });
  return result;
}

// ══ CONTROLE DE FLUXO ══
export async function fetchControleFluxo() {
  return await selectAll<Record<string, any>>((de, ate) => sb().from("controle_fluxo").select("*").range(de, ate), "fetchControleFluxo");
}

export async function fetchControleFluxoByRef(produto_ref: string) {
  const { data, error } = await sb().from("controle_fluxo").select("*").eq("produto_ref", produto_ref).maybeSingle();
  if (error) { console.error("fetchControleFluxoByRef:", error); return null; }
  return data;
}

export async function upsertControleFluxo(produto_ref: string, field: string, value: string | null): Promise<string | null> {
  const { error } = await sb()
    .from("controle_fluxo")
    .upsert({ produto_ref, [field]: value || null, updated_at: new Date().toISOString() }, { onConflict: "produto_ref" });
  if (error) { console.error("upsertControleFluxo:", error); return error.message || "Erro ao salvar"; }
  return null;
}

// ══ CALENDÁRIO ══
export type CalendarioTarefa = {
  id: number;
  tarefa: string;
  colecao: string;
  responsavel: string;
  status: string;
  data_inicio: string;
  data_fim: string;
  descricao: string;
};

export async function fetchCalendarioTarefas(): Promise<CalendarioTarefa[]> {
  return await selectAll<CalendarioTarefa>((de, ate) => sb().from("calendario_tarefas").select("*").order("data_inicio").range(de, ate), "fetchCalendarioTarefas");
}

export async function createCalendarioTarefa(t: Omit<CalendarioTarefa, "id">): Promise<{ data: CalendarioTarefa | null; error: string | null }> {
  const { data, error } = await sb().from("calendario_tarefas").insert(t).select().single();
  if (error) { console.error("createCalendarioTarefa:", error); return { data: null, error: error.message || "Erro ao criar tarefa" }; }
  return { data: data as CalendarioTarefa, error: null };
}

export async function updateCalendarioTarefa(id: number, fields: Partial<Omit<CalendarioTarefa, "id">>): Promise<string | null> {
  const { error } = await sb().from("calendario_tarefas").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) { console.error("updateCalendarioTarefa:", error); return error.message || "Erro ao salvar"; }
  return null;
}

export async function deleteCalendarioTarefa(id: number): Promise<string | null> {
  const { error } = await sb().from("calendario_tarefas").delete().eq("id", id);
  if (error) { console.error("deleteCalendarioTarefa:", error); return error.message || "Erro ao excluir"; }
  return null;
}

// ══ MAPA DE COLEÇÃO ══
export async function fetchMapaColecao() {
  const [prods, fichas, tecidos, ficTecidos] = await Promise.all([
    selectAll((de, ate) => sb().from("produtos").select("*").order("grupo").order("ref").range(de, ate), "fetchMapaColecao/produtos"),
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("produto_ref, imagem_url, imagem_modelo, imagem_frente, imagem_costas").range(de, ate), "fetchMapaColecao/fichas"),
    selectAll((de, ate) => sb().from("tecidos").select("nome, composicao, imagem").range(de, ate), "fetchMapaColecao/tecidos"),
    selectAll((de, ate) => sb().from("ficha_tecidos").select("ficha_id, cores, fichas_tecnicas!inner(produto_ref, colecao)").order("id").range(de, ate), "fetchMapaColecao/ficha_tecidos").then(soTecidoPrincipal),
  ]);

  const imgMap: Record<string, string> = {};
  const fotoMap: Record<string, string> = {};
  const frenteMap: Record<string, string> = {};
  const costasMap: Record<string, string> = {};
  fichas.forEach((f: any) => {
    if (f.imagem_url) imgMap[f.produto_ref] = f.imagem_url;
    if (f.imagem_modelo) fotoMap[f.produto_ref] = f.imagem_modelo;
    if (f.imagem_frente) frenteMap[f.produto_ref] = f.imagem_frente;
    if (f.imagem_costas) costasMap[f.produto_ref] = f.imagem_costas;
  });

  const tecidoCompMap: Record<string, string> = {};
  const tecidoImgMap: Record<string, string> = {};
  tecidos.forEach((t: any) => {
    if (t.composicao) tecidoCompMap[t.nome] = t.composicao;
    if (t.imagem) tecidoImgMap[t.nome] = t.imagem;
  });

  const coresMap: Record<string, string[]> = {};
  const fichasPorColecaoMap: Record<string, Record<string, string[]>> = {};
  ficTecidos.forEach((t: any) => {
    const ref = t.fichas_tecnicas?.produto_ref;
    const fichaColecao = t.fichas_tecnicas?.colecao;
    if (!ref || !t.cores?.length) return;
    if (fichaColecao) {
      if (!fichasPorColecaoMap[ref]) fichasPorColecaoMap[ref] = {};
      if (!fichasPorColecaoMap[ref][fichaColecao]) fichasPorColecaoMap[ref][fichaColecao] = [];
      t.cores.forEach((c: string) => { if (c && !fichasPorColecaoMap[ref][fichaColecao].includes(c)) fichasPorColecaoMap[ref][fichaColecao].push(c); });
    } else {
      if (!coresMap[ref]) coresMap[ref] = [];
      t.cores.forEach((c: string) => { if (c && !coresMap[ref].includes(c)) coresMap[ref].push(c); });
    }
  });

  return prods.map((p: any) => ({
    id: p.id, ref: p.ref, desc: p.descricao || "",
    tecido: p.tecido || "", forn_tecido: p.forn_tecido || "",
    composicao: p.composicao || tecidoCompMap[p.tecido] || "",
    // Foto do tecido (cadastro) — aparece junto do desenho no card e no zoom
    tecido_imagem: tecidoImgMap[p.tecido] || "",
    fornecedor: p.fornecedor || "", colecao: p.colecao || "",
    grupo: p.grupo || "", subgrupo: p.subgrupo || "", operacao: p.operacao || "",
    categoria: p.categoria || "", subcategoria: p.subcategoria || "",
    tab_medidas: p.tab_medidas || "", tipo: p.tipo || "",
    linha: p.linha || "", drop: p.drop_num || "", estilista: p.estilista || "",
    piloto_most: p.piloto_most || "", status: p.status || "",
    imagem_url: imgMap[p.ref] || "",
    imagem_modelo: fotoMap[p.ref] || "",
    imagem_frente: frenteMap[p.ref] || "",
    imagem_costas: costasMap[p.ref] || "",
    cores: coresMap[p.ref] || [],
    fichas_por_colecao: fichasPorColecaoMap[p.ref] || {},
  }));
}

// ══ MAPA DE ENTREGAS ══
export async function fetchMapaEntregas() {
  const [prods, fichas, tecidos, varCompras, laudosPedidos] = await Promise.all([
    selectAll((de, ate) => sb().from("produtos").select("*").range(de, ate), "fetchMapaEntregas/produtos"),
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("id, produto_ref, imagem_url, imagem_modelo, imagem_frente, imagem_costas").range(de, ate), "fetchMapaEntregas/fichas"),
    selectAll((de, ate) => sb().from("tecidos").select("nome, composicao, imagem").range(de, ate), "fetchMapaEntregas/tecidos"),
    selectAll((de, ate) => sb().from("produto_variante_compras").select("*").range(de, ate), "fetchMapaEntregas/varCompras"),
    selectAll((de, ate) => sb().from("ficha_laudo_pp_pedidos").select("ficha_id, numero_pedido, status").order("id").range(de, ate), "fetchMapaEntregas/laudosPedidos"),
  ]);

  const imgMap: Record<string, string> = {};
  const fotoMap: Record<string, string> = {};
  const frenteMap: Record<string, string> = {};
  const costasMap: Record<string, string> = {};
  const fichaRefMap: Record<number, string> = {};
  fichas.forEach((f: any) => {
    if (f.imagem_url) imgMap[f.produto_ref] = f.imagem_url;
    if (f.imagem_modelo) fotoMap[f.produto_ref] = f.imagem_modelo;
    if (f.imagem_frente) frenteMap[f.produto_ref] = f.imagem_frente;
    if (f.imagem_costas) costasMap[f.produto_ref] = f.imagem_costas;
    fichaRefMap[f.id] = f.produto_ref;
  });

  // Laudos de pré-produção por referência — casados com "Ped. X" do mapa por
  // número idêntico (os dois são texto livre, sem vínculo estrutural entre si).
  const laudosPorRef: Record<string, { numero_pedido: string; status: string }[]> = {};
  laudosPedidos.forEach((l: any) => {
    if (!l.numero_pedido) return;
    const ref = fichaRefMap[l.ficha_id];
    if (!ref) return;
    (laudosPorRef[ref] ||= []).push({ numero_pedido: l.numero_pedido, status: l.status || "" });
  });

  const tecidoCompMap: Record<string, string> = {};
  const tecidoImgMap: Record<string, string> = {};
  tecidos.forEach((t: any) => {
    if (t.composicao) tecidoCompMap[t.nome] = t.composicao;
    if (t.imagem) tecidoImgMap[t.nome] = t.imagem;
  });

  const prodMap: Record<number, any> = {};
  prods.forEach((p: any) => { prodMap[p.id] = p; });

  const entryMap: Record<string, any> = {};

  varCompras.forEach((vc: any) => {
    const prod = prodMap[vc.produto_id];
    if (!prod) return;
    const base = {
      ref: prod.ref, desc: prod.descricao || "", status: prod.status || "",
      tecido: prod.tecido || "", composicao: prod.composicao || tecidoCompMap[prod.tecido] || "",
      tecido_imagem: tecidoImgMap[prod.tecido] || "",
      forn_tecido: prod.forn_tecido || "", fornecedor: prod.fornecedor || "",
      colecao: prod.colecao || "", grupo: prod.grupo || "", subgrupo: prod.subgrupo || "",
      operacao: prod.operacao || "", categoria: prod.categoria || "",
      subcategoria: prod.subcategoria || "", tipo: prod.tipo || "",
      linha: prod.linha || "", drop: prod.drop_num || "", estilista: prod.estilista || "",
      imagem_url: imgMap[prod.ref] || "", imagem_modelo: fotoMap[prod.ref] || "", imagem_frente: frenteMap[prod.ref] || "", imagem_costas: costasMap[prod.ref] || "",
      laudosPP: laudosPorRef[prod.ref] || [],
    };
    if (vc.data_entrega1 && (vc.qtd_compra1 || 0) > 0) {
      const key = `${prod.ref}|${vc.data_entrega1}|1`;
      if (!entryMap[key]) entryMap[key] = { ...base, data_entrega: vc.data_entrega1, compra_num: 1, variantes: [] };
      if (vc.cor) entryMap[key].variantes.push({ cor: vc.cor, qtd: vc.qtd_compra1 || 0, pedido: vc.pedido1 || "" });
    }
    if (vc.data_entrega2 && (vc.qtd_compra2 || 0) > 0) {
      const key = `${prod.ref}|${vc.data_entrega2}|2`;
      if (!entryMap[key]) entryMap[key] = { ...base, data_entrega: vc.data_entrega2, compra_num: 2, variantes: [] };
      if (vc.cor) entryMap[key].variantes.push({ cor: vc.cor, qtd: vc.qtd_compra2 || 0, pedido: vc.pedido2 || "" });
    }
  });

  return Object.values(entryMap).sort((a: any, b: any) =>
    a.data_entrega.localeCompare(b.data_entrega) || a.ref.localeCompare(b.ref)
  );
}

// ══ ALERTAS DE ALTERAÇÃO EM FICHA/SKU LIBERADO ══
// Popup bloqueante para os outros usuários quando um SKU já em MOSTRUÁRIO
// LIBERADO / PRODUÇÃO LIBERADA / REPILOTANDO PRODUÇÃO tem campo/cor/tecido/
// aviamento alterado. Persistido: fica pendente por usuário até ele dar
// "ciente" (tabela alerta_ciente), mesmo que estivesse offline na hora.
export type NovoAlerta = {
  produtoRef: string;
  categoria: "CAMPO" | "STATUS" | "COR" | "TECIDO" | "AVIAMENTO";
  campo: string;
  valorAnterior: string;
  valorNovo: string;
  statusProduto: string;
  alteradoPorNome: string;
  alteradoPorUserId: string;
  grupoId?: string;
};

// Marca que junta as alterações de uma mesma edição: a tela mostra um aviso
// só para o grupo inteiro, em vez de um popup por campo alterado.
export function novoGrupoAlerta(): string {
  try { return crypto.randomUUID(); }
  catch { return `g${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
}

function linhaAlerta(a: NovoAlerta) {
  return {
    produto_ref: a.produtoRef,
    categoria: a.categoria,
    campo: a.campo,
    valor_anterior: a.valorAnterior,
    valor_novo: a.valorNovo,
    status_produto: a.statusProduto,
    alterado_por_nome: a.alteradoPorNome,
    alterado_por_user_id: a.alteradoPorUserId,
    grupo_id: a.grupoId ?? null,
  };
}

export async function criarAlerta(a: NovoAlerta) {
  const { error } = await sb().from("alertas").insert(linhaAlerta(a));
  if (error) console.error("criarAlerta:", error);
}

// Insere a leva toda de uma vez: além de uma ida só ao servidor, as linhas
// chegam juntas no realtime, então o aviso já aparece completo do outro lado
// em vez de crescer na tela de quem está recebendo.
export async function criarAlertas(lista: NovoAlerta[]) {
  if (!lista.length) return;
  const { error } = await sb().from("alertas").insert(lista.map(linhaAlerta));
  if (error) console.error("criarAlertas:", error);
}

export async function fetchAlertasPendentes(userId: string): Promise<any[]> {
  const acks = await selectAll((de, ate) => sb().from("alerta_ciente").select("alerta_id").eq("user_id", userId).range(de, ate), "fetchAlertasPendentes/ciente");
  const ackedIds = acks.map((a: any) => a.alerta_id);

  return await selectAll((de, ate) => {
    let q = sb().from("alertas").select("*").neq("alterado_por_user_id", userId).order("created_at", { ascending: true });
    if (ackedIds.length) q = q.not("id", "in", `(${ackedIds.join(",")})`);
    return q.range(de, ate);
  }, "fetchAlertasPendentes");
}

export async function marcarAlertaCiente(alertaId: number, userId: string) {
  const { error } = await sb().from("alerta_ciente").insert({ alerta_id: alertaId, user_id: userId });
  if (error) console.error("marcarAlertaCiente:", error);
}

// Dá ciência em vários de uma vez — o grupo inteiro de uma edição, ou a fila
// toda pelo "ciente de todos". upsert porque o mesmo alerta pode já constar
// (duas abas abertas, por exemplo) e a chave é (alerta_id, user_id).
export async function marcarAlertasCiente(alertaIds: number[], userId: string) {
  if (!alertaIds.length) return;
  const linhas = alertaIds.map(id => ({ alerta_id: id, user_id: userId }));
  const { error } = await sb().from("alerta_ciente").upsert(linhas, { onConflict: "alerta_id,user_id", ignoreDuplicates: true });
  if (error) console.error("marcarAlertasCiente:", error);
}

// ══ ENVIOS PARA FORNECEDOR ══
// Um envio é um pacote (coleção + estágio + fornecedor) com N arquivos. O
// token é a credencial do link público em /envio/<token> — quem tem o
// endereço abre sem login, como um link de pasta compartilhada.
export type Envio = {
  id: number; token: string; colecao: string; estagio: string; fornecedor: string;
  observacao: string; ativo: boolean; criado_por_nome: string; created_at: string;
  arquivos?: EnvioArquivo[];
};
export type EnvioArquivo = { id: number; envio_id: number; nome: string; url: string; tamanho: number; refs: string[] };

// 32 caracteres aleatórios: o link não pode ser adivinhável, é o que separa
// "compartilhado com o fornecedor" de "público na internet".
export function novoTokenEnvio(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(36).padStart(2, "0")).join("").slice(0, 32);
}

export async function criarEnvio(e: { colecao: string; estagio: string; fornecedor: string; observacao?: string; criadoPorNome: string; criadoPorUserId?: string | null }): Promise<Envio | null> {
  const { data, error } = await sb().from("envios").insert({
    token: novoTokenEnvio(),
    colecao: e.colecao, estagio: e.estagio, fornecedor: e.fornecedor,
    observacao: e.observacao || "",
    criado_por_nome: e.criadoPorNome,
    criado_por_user_id: e.criadoPorUserId || null,
  }).select().single();
  if (error) { console.error("criarEnvio:", error); return null; }
  return data as Envio;
}

export async function addEnvioArquivos(envioId: number, arquivos: { nome: string; url: string; tamanho: number; refs: string[] }[]) {
  if (!arquivos.length) return null;
  const { error } = await sb().from("envio_arquivos").insert(arquivos.map(a => ({ envio_id: envioId, ...a })));
  if (error) { console.error("addEnvioArquivos:", error); return error.message; }
  return null;
}

export async function fetchEnvios(): Promise<Envio[]> {
  const { data: envios, error } = await sb().from("envios").select("*").order("created_at", { ascending: false });
  if (error) { console.error("fetchEnvios:", error); return []; }
  const ids = (envios || []).map((e: any) => e.id);
  if (!ids.length) return [];
  const { data: arqs } = await sb().from("envio_arquivos").select("*").in("envio_id", ids).order("nome");
  const porEnvio: Record<number, any[]> = {};
  for (const a of arqs || []) (porEnvio[a.envio_id] = porEnvio[a.envio_id] || []).push(a);
  return (envios || []).map((e: any) => ({ ...e, arquivos: porEnvio[e.id] || [] }));
}

export async function setEnvioAtivo(id: number, ativo: boolean) {
  const { error } = await sb().from("envios").update({ ativo }).eq("id", id);
  if (error) console.error("setEnvioAtivo:", error);
}

// Apaga o pacote inteiro. Os arquivos saem por cascata no banco; o Storage é
// limpo por quem chama (precisa do deleteImage, que é client-side).
export async function removeEnvio(id: number) {
  const { error } = await sb().from("envios").delete().eq("id", id);
  if (error) console.error("removeEnvio:", error);
}

// ══ REGRAS AUTOMÁTICAS DO CONTROLE DE FLUXO ══
// Os dois status do fluxo andavam a mão, repetindo o que já tinha sido
// decidido em Desenvolvimento. Aqui eles acompanham sozinhos.
export const FLUXO_MOSTRUARIO_LIBERADO = "MOSTRUÁRIO LIBERADO";
export const FLUXO_AGUARDANDO_MOSTRUARIO = "AGUARDANDO MOSTRUÁRIO";

export async function upsertControleFluxoCampos(produto_ref: string, patch: Record<string, string | null>): Promise<string | null> {
  const { error } = await sb()
    .from("controle_fluxo")
    .upsert({ produto_ref, ...patch, updated_at: new Date().toISOString() }, { onConflict: "produto_ref" });
  if (error) { console.error("upsertControleFluxoCampos:", error); return error.message || "Erro ao salvar"; }
  return null;
}

/**
 * Liberou o SKU para mostruário em Desenvolvimento → o fluxo acompanha:
 *   1. Status Mostruário vira "MOSTRUÁRIO LIBERADO"
 *   2. Status Produção vira "AGUARDANDO MOSTRUÁRIO"
 *
 * A regra 2 só preenche quando o campo está VAZIO. Sobrescrever levaria um SKU
 * que já está em "PRODUÇÃO LIBERADA" de volta para "AGUARDANDO MOSTRUÁRIO" —
 * o automático andaria para trás, apagando trabalho feito.
 *
 * Devolve os campos que realmente mudaram, para a tela atualizar sem recarregar.
 */
export async function aplicarMostruarioLiberadoNoFluxo(produtoRef: string): Promise<Record<string, string>> {
  const { data } = await sb().from("controle_fluxo")
    .select("status_mostruario, status_producao").eq("produto_ref", produtoRef).maybeSingle();

  const patch: Record<string, string> = {};
  if (data?.status_mostruario !== FLUXO_MOSTRUARIO_LIBERADO) patch.status_mostruario = FLUXO_MOSTRUARIO_LIBERADO;
  if (!data?.status_producao) patch.status_producao = FLUXO_AGUARDANDO_MOSTRUARIO;

  if (!Object.keys(patch).length) return {};
  const err = await upsertControleFluxoCampos(produtoRef, patch);
  return err ? {} : patch;
}

// ══ KANBAN DE FLUXO ══
// Regras e gravação em lib/fluxo.ts (compartilhadas com a rotina diária).
export async function fetchFluxoKanban(): Promise<{
  erro: string | null;
  estados: Record<string, FluxoEstado>;
  eventos: FluxoEvento[];
  provaInfos: Record<string, any[]>;
  // Status do laudo de pré-produção (LIBERADA, REPROVADA…) por ref.
  statusPre: Record<string, string>;
}> {
  // Sonda as colunas novas: sem a migration 037 o quadro avisa em vez de
  // abrir tudo em "Desenvolvimento" e gravar em coluna que não existe.
  const sonda = await sb().from("controle_fluxo").select("etapa").limit(1);
  if (sonda.error) return { erro: sonda.error.message, estados: {}, eventos: [], provaInfos: {}, statusPre: {} };
  const [cf, ev, fichas] = await Promise.all([
    selectAll((de, ate) => sb().from("controle_fluxo").select("produto_ref, etapa, ciclo, etapa_desde, fluxo_meta, data_desenvolvimento, status_pre_producao").range(de, ate), "fetchFluxoKanban/controle"),
    selectAll((de, ate) => sb().from("fluxo_eventos").select("produto_ref, etapa, ciclo, data, por, auto, obs, created_at").order("created_at").range(de, ate), "fetchFluxoKanban/eventos"),
    selectAll((de, ate) => sb().from("fichas_tecnicas").select("produto_ref, prova_info").not("prova_info", "is", null).range(de, ate), "fetchFluxoKanban/fichas"),
  ]);
  const estados: Record<string, FluxoEstado> = {};
  const statusPre: Record<string, string> = {};
  cf.forEach((r: any) => {
    const ref = String(r.produto_ref).trim();
    estados[ref] = { ref, etapa: r.etapa || 1, ciclo: r.ciclo || 1, desde: r.etapa_desde || (r.etapa ? null : r.data_desenvolvimento) || null, meta: r.fluxo_meta || {} };
    if (r.status_pre_producao) statusPre[ref] = String(r.status_pre_producao);
  });
  const provaInfos: Record<string, any[]> = {};
  fichas.forEach((f: any) => { const ref = String(f.produto_ref).trim(); (provaInfos[ref] ||= []).push(f.prova_info); });
  return { erro: null, estados, eventos: ev as FluxoEvento[], provaInfos, statusPre };
}

export async function moverFluxo(ref: string, m: Movimento): Promise<string | null> {
  const err = await gravarMovimento(sb(), ref, m);
  if (err && err !== "ja-movido") console.error("moverFluxo:", err);
  return err;
}

// Avança refs que estão exatamente na etapa `de` (ex.: explosão de produção
// exportada leva quem está em "Pedido emitido" para "Explosão de aviamentos").
export async function avancarFluxoDaEtapa(refs: string[], de: number, para: number, obs: string, por: string): Promise<number> {
  if (!refs.length) return 0;
  const { data, error } = await sb().from("controle_fluxo").select("produto_ref, ciclo, fluxo_meta").in("produto_ref", refs).eq("etapa", de);
  if (error || !data) return 0;
  const hoje = hojeISO();
  let n = 0;
  for (const r of data as any[]) {
    const err = await gravarMovimento(sb(), r.produto_ref, { de, para, ciclo: r.ciclo || 1, data: hoje, por, auto: true, obs, meta: r.fluxo_meta || {} });
    if (!err) n++;
  }
  return n;
}

export async function salvarFluxoMeta(ref: string, etapa: number, meta: FluxoMeta): Promise<void> {
  const { error } = await sb().from("controle_fluxo").update({ fluxo_meta: meta }).eq("produto_ref", ref).eq("etapa", etapa);
  if (error) console.error("salvarFluxoMeta:", error);
}

// Previsão (piloto / mostruário) ou entrega da pré-produção alterada depois que
// o card já está na etapa — o fornecedor costuma passar a data depois. Atualiza
// o card, espelha no Controle de Fluxo e registra no histórico.
export async function atualizarPrevisaoFluxo(ref: string, etapa: number, ciclo: number, meta: FluxoMeta, campos: Record<string, string | null>, obs: string, por: string): Promise<string | null> {
  const { data, error } = await sb().from("controle_fluxo").update({ fluxo_meta: meta, ...campos, updated_at: new Date().toISOString() }).eq("produto_ref", ref).eq("etapa", etapa).select("produto_ref");
  if (error) { console.error("atualizarPrevisaoFluxo:", error); return error.message; }
  if (!data?.length) return "O card mudou de etapa. Recarregue a página.";
  const ev = await sb().from("fluxo_eventos").insert({ produto_ref: ref, etapa, ciclo, data: hojeISO(), por, auto: false, obs });
  if (ev.error) console.error("atualizarPrevisaoFluxo/evento:", ev.error);
  return null;
}

// E-mail "PRÉ PRODUÇÃO RECEBIDA" (o servidor decide destinatários e evita
// repetir). Não bloqueia a tela nem avisa erro: e-mail é complemento.
export function avisarPreRecebida(laudoId: number | null | undefined) {
  if (!laudoId) return;
  fetch("/api/avisos-pre/recebida", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ laudoId }) })
    .then(r => r.json()).then(j => { if (!j?.enviado) console.info("aviso pré recebida:", j?.motivo); }).catch(() => {});
}
