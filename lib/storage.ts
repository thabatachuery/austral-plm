import { getSupabase } from "./supabase";
import { PARTE_BYTES } from "./arquivo-partes";

const BUCKET = "fichas-imagens";
const MAX_SIDE = 1200; // px — boa qualidade para PDF, upload ~2x mais rápido
const QUALITY = 0.80;

// Reduz para MAX_SIDE e regrava em JPEG. Foto de celular tem 12–48 MP
// (3–30 MB); sem reduzir, o PDF de um laudo com 6 fotos passou de 160 MB.
function reduzir(fonte: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width  = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(fonte, 0, 0, canvas.width, canvas.height);
  return new Promise(res => canvas.toBlob(res, "image/jpeg", QUALITY));
}

// 1º <img> com blob: (precisa de "blob:" no img-src do CSP, ver middleware.ts);
// se falhar, createImageBitmap, que lê o arquivo direto e não passa pelo CSP.
// Só sobe o original se nenhum dos dois conseguir abrir a foto.
function compressImage(file: File): Promise<Blob> {
  return new Promise((resolve) => {
    const viaBitmap = async () => {
      try {
        if (typeof createImageBitmap !== "function") throw new Error("sem createImageBitmap");
        const bmp = await createImageBitmap(file);
        const blob = await reduzir(bmp, bmp.width, bmp.height);
        bmp.close?.();
        if (blob) return resolve(blob);
      } catch (e) {
        console.warn("compressImage: não deu para reduzir, sobe o original", e);
      }
      resolve(file);
    };
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      URL.revokeObjectURL(url);
      const blob = await reduzir(img, img.naturalWidth, img.naturalHeight);
      if (blob) resolve(blob); else viaBitmap();
    };
    img.onerror = () => { URL.revokeObjectURL(url); viaBitmap(); };
    img.src = url;
  });
}

// O Storage do Supabase recusa chaves com acento ou caractere especial
// ("Invalid key") — ex. um nome de tabela como "CALÇA CÓS ... C/ ELASTANO".
// Normaliza cada segmento do caminho, preservando as barras que separam pastas.
function sanitizePath(path: string): string {
  const semAcento = (s: string) =>
    s.normalize("NFD")
      .split("")
      // descarta as marcas de acento combinantes (U+0300–U+036F)
      .filter(ch => { const c = ch.codePointAt(0) ?? 0; return c < 0x0300 || c > 0x036f; })
      .join("");

  return path
    .split("/")
    .map(seg =>
      semAcento(seg)
        .replace(/[^A-Za-z0-9._-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "")
    )
    .filter(Boolean)
    .join("/");
}

export async function uploadImage(file: File, path: string): Promise<string | null> {
  const supabase = getSupabase();

  const compressed = await compressImage(file);
  const ext = "jpg";
  const filename = `${sanitizePath(path)}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filename, compressed, { upsert: true, contentType: "image/jpeg" });

  if (error) {
    console.error("Upload error:", error);
    return null;
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(filename);
  return data.publicUrl;
}

// Upload sem passar pelo canvas: PDF (e qualquer arquivo que não seja foto)
// tem de subir byte a byte. O uploadImage acima rasteriza tudo em JPEG — um
// PDF sairia de lá com a extensão .jpg e o conteúdo quebrado.
//
// Mantém a extensão e o tipo do original para o navegador abrir direto em vez
// de baixar como binário desconhecido.
export async function uploadArquivo(file: File, path: string): Promise<string | null> {
  const supabase = getSupabase();

  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const filename = `${sanitizePath(path)}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filename, file, { upsert: true, contentType: file.type || "application/octet-stream" });

  if (error) {
    console.error("uploadArquivo:", error);
    return null;
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(filename);
  return data.publicUrl;
}

// Como o uploadArquivo, mas pelo XHR para poder mostrar o progresso (o
// supabase-js não informa). Mesmo endpoint e mesma sessão do usuário logado.
export async function uploadArquivoComProgresso(file: File, path: string, onProgresso?: (p: number) => void): Promise<string | null> {
  const supabase = getSupabase();
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const filename = `${sanitizePath(path)}/${Date.now()}.${ext}`;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token || anon;
  const ok = await new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/storage/v1/object/${BUCKET}/${filename.split("/").map(encodeURIComponent).join("/")}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", anon);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgresso) onProgresso(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(true);
      console.error("uploadArquivoComProgresso:", xhr.status, xhr.responseText);
      resolve(false);
    };
    xhr.onerror = () => { console.error("uploadArquivoComProgresso: erro de rede"); resolve(false); };
    xhr.send(file);
  });
  if (!ok) return null;
  return supabase.storage.from(BUCKET).getPublicUrl(filename).data.publicUrl;
}

// Para os envios: arquivo acima do limite do Storage sobe em partes (ver
// lib/arquivo-partes.ts) e devolve a URL da parte 0. Se uma parte falha, apaga
// as que já subiram — senão sobra lixo de 45 MB no bucket sem nada apontando.
export async function uploadArquivoEmPartes(file: File, path: string): Promise<string | null> {
  if (file.size <= PARTE_BYTES) return uploadArquivo(file, path);
  const supabase = getSupabase();

  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const base = `${sanitizePath(path)}/${Date.now()}.${ext}`;
  const subidas: string[] = [];
  for (let i = 0, ini = 0; ini < file.size; i++, ini += PARTE_BYTES) {
    const nome = `${base}.part${i}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(nome, file.slice(ini, ini + PARTE_BYTES), { upsert: true, contentType: "application/octet-stream" });
    if (error) {
      console.error("uploadArquivoEmPartes:", error);
      if (subidas.length) await supabase.storage.from(BUCKET).remove(subidas);
      return null;
    }
    subidas.push(nome);
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(`${base}.part0`);
  return data.publicUrl;
}

export async function deleteImage(url: string): Promise<string | null> {
  const supabase = getSupabase();
  const parts = url.split(`${BUCKET}/`);
  if (parts.length < 2) return null;
  const path = parts[1];
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) { console.error("deleteImage:", error); return error.message || "Erro ao remover imagem"; }
  return null;
}

// Remove todos os arquivos de uma "pasta" (prefixo) do bucket — usado ao excluir
// um produto inteiro, para não deixar fotos órfãs acumulando no armazenamento.
export async function deleteImagesByPrefix(prefix: string): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.storage.from(BUCKET).list(prefix);
  if (error) { console.error("deleteImagesByPrefix list:", error); return; }
  if (!data?.length) return;
  const paths = data.map(f => `${prefix}/${f.name}`);
  const { error: rmErr } = await supabase.storage.from(BUCKET).remove(paths);
  if (rmErr) console.error("deleteImagesByPrefix remove:", rmErr);
}

// Duplica todos os arquivos de uma referência (incluindo subpastas, como
// estamparia/arte_x/) para a pasta de outra. Usado ao clonar um produto: o
// clone ganha cópias próprias das imagens, então trocar ou apagar o desenho de
// um não quebra o do outro — nem excluir o original apaga as fotos do clone.
// Devolve o mapa URL antiga → URL nova, só dos arquivos que copiaram.
export async function copyImagesByPrefix(fromRef: string, toRef: string): Promise<Record<string, string>> {
  const supabase = getSupabase();
  const bucket = supabase.storage.from(BUCKET);
  const from = sanitizePath(fromRef), to = sanitizePath(toRef);
  const arquivos: string[] = [];
  const listar = async (pasta: string) => {
    const { data, error } = await bucket.list(pasta, { limit: 1000 });
    if (error) { console.error("copyImagesByPrefix list:", error); return; }
    for (const f of data || []) {
      // Pasta não tem id; arquivo tem.
      if (f.id) arquivos.push(`${pasta}/${f.name}`);
      else await listar(`${pasta}/${f.name}`);
    }
  };
  await listar(from);
  const mapa: Record<string, string> = {};
  await Promise.all(arquivos.map(async (orig) => {
    const destino = to + orig.slice(from.length);
    const { error } = await bucket.copy(orig, destino);
    if (error) { console.error("copyImagesByPrefix copy:", orig, error); return; }
    mapa[bucket.getPublicUrl(orig).data.publicUrl] = bucket.getPublicUrl(destino).data.publicUrl;
  }));
  return mapa;
}

// ══ CALENDÁRIO (espelho da planilha do SharePoint) ══
// A planilha já lida vira um JSON no Storage; todo mundo abre o mesmo arquivo.
// Caminho fixo para a próxima subida substituir a anterior.
const CALENDARIO_PATH = "calendario/planilha-2026.json";

export async function salvarCalendarioPlanilha(dados: unknown): Promise<string | null> {
  const blob = new Blob([JSON.stringify(dados)], { type: "application/json" });
  const { error } = await getSupabase().storage.from(BUCKET).upload(CALENDARIO_PATH, blob, { upsert: true, contentType: "application/json", cacheControl: "0" });
  if (error) { console.error("salvarCalendarioPlanilha:", error); return error.message; }
  return null;
}

export async function carregarCalendarioPlanilha<T = any>(): Promise<T | null> {
  // download() vai pela API (sem o cache da URL pública), então pega sempre a última versão.
  const { data, error } = await getSupabase().storage.from(BUCKET).download(CALENDARIO_PATH);
  if (error || !data) return null;
  try { return JSON.parse(await data.text()) as T; } catch { return null; }
}
