"use client";
import { useEffect, useMemo, useState } from "react";
import ColecaoPills from "@/components/ui/ColecaoPills";
import { fetchCadastros, fetchEnvios, criarEnvio, addEnvioArquivos, setEnvioAtivo, removeEnvio, type Envio } from "@/lib/db";
import { uploadArquivoEmPartes, deleteImage } from "@/lib/storage";
import { urlsDasPartes } from "@/lib/arquivo-partes";
import LinkArquivo from "./LinkArquivo";
import { useAuth } from "@/lib/auth-context";
import { nomeUsuario } from "@/lib/utils";
import MultiSelect from "@/components/ui/MultiSelect";
import { iconeArquivo } from "@/lib/tipo-arquivo";

const ESTAGIOS = ["DESENVOLVIMENTO", "MOSTRUÁRIO", "PRODUÇÃO"];

// Domínio público do PLM. Sai daqui e não da janela porque o link é entregue a
// terceiros — ver linkDe(). Dá para sobrescrever por NEXT_PUBLIC_SITE_URL sem
// mexer no código, caso o endereço mude.
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://plm.austral.com.br").replace(/\/+$/, "");

// Os PDFs do lote saem como "23090002 - 22-09-2026", então a referência está
// no começo do nome. Ler dali poupa digitação e é o que faz o histórico
// responder por SKU — sem isso, sobraria só "o que foi para tal fornecedor".
// Acima do limite do Storage (50 MB por arquivo) o arquivo sobe em partes — ver
// lib/arquivo-partes.ts. O aviso só prepara para a demora.
const LIMITE_AVISO_MB = 50;

function refsDoNome(nome: string): string[] {
  const m = nome.match(/(\d{8})/g);
  return m ? Array.from(new Set(m)) : [];
}

function fmtTamanho(bytes: number) {
  if (!bytes) return "";
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function fmtData(iso: string) {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export default function EnviosView() {
  const { user } = useAuth();
  const [cad, setCad] = useState<Record<string, any>>({});
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  // Formulário do novo envio
  const [novoOpen, setNovoOpen] = useState(false);
  const [nColecao, setNColecao] = useState("");
  const [nEstagio, setNEstagio] = useState(ESTAGIOS[0]);
  const [nFornecedor, setNFornecedor] = useState("");
  const [nObs, setNObs] = useState("");
  const [nArquivos, setNArquivos] = useState<File[]>([]);
  const [arrastando, setArrastando] = useState(false);
  // Soma ao que já foi escolhido (arrastar em várias levas), sem repetir o
  // mesmo arquivo. Qualquer tipo passa (PDF, vídeo, JPG, Illustrator,
  // Photoshop, zip...) — só pasta não (o navegador entrega pasta como arquivo
  // vazio e sem tipo).
  const addArquivos = (lista: FileList | null) => {
    const novos = Array.from(lista || []).filter(f => f.size > 0 || f.type !== "");
    setNArquivos(prev => [...prev, ...novos.filter(n => !prev.some(p => p.name === n.name && p.size === n.size))]);
  };
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState(0);

  // Filtros do histórico
  const [fColecao, setFColecao] = useState<string[]>([]);
  const [fEstagio, setFEstagio] = useState<string[]>([]);
  const [fFornecedor, setFFornecedor] = useState<string[]>([]);
  const [busca, setBusca] = useState("");

  useEffect(() => { carregar(); }, []);
  const carregar = async () => {
    setLoading(true);
    const [c, e] = await Promise.all([fetchCadastros(), fetchEnvios()]);
    setCad(c); setEnvios(e); setLoading(false);
  };

  const criar = async () => {
    if (!nColecao || !nFornecedor) { setMsg({ tipo: "erro", texto: "Escolha a coleção e o fornecedor." }); return; }
    if (!nArquivos.length) { setMsg({ tipo: "erro", texto: "Anexe pelo menos um arquivo." }); return; }
    setEnviando(true); setProgresso(0); setMsg(null);

    const envio = await criarEnvio({
      colecao: nColecao, estagio: nEstagio, fornecedor: nFornecedor, observacao: nObs,
      criadoPorNome: user ? nomeUsuario(user) : "", criadoPorUserId: user?.id,
    });
    if (!envio) { setMsg({ tipo: "erro", texto: "Não foi possível criar o envio." }); setEnviando(false); return; }

    // Caminho espelha a organização de pastas que já era usada no OneDrive —
    // quem abrir o Storage direto reconhece a estrutura.
    const base = `envios/${nColecao}/${nEstagio}/${nFornecedor}`;
    const subidos: { nome: string; url: string; tamanho: number; refs: string[] }[] = [];
    const falhas: string[] = [];
    for (const f of nArquivos) {
      const url = await uploadArquivoEmPartes(f, base);
      if (url) subidos.push({ nome: f.name, url, tamanho: f.size, refs: refsDoNome(f.name) });
      else falhas.push(f.name);
      setProgresso(p => p + 1);
    }
    if (subidos.length) await addEnvioArquivos(envio.id, subidos);

    setEnviando(false);
    setNovoOpen(false);
    setNArquivos([]); setNObs("");
    setMsg(falhas.length
      ? { tipo: "erro", texto: `Envio criado, mas ${falhas.length} arquivo(s) falharam: ${falhas.join(", ")}` }
      : { tipo: "ok", texto: `Envio criado com ${subidos.length} arquivo(s). O link já pode ser copiado.` });
    await carregar();
  };

  // O link vai para fora, então não pode depender de por onde a pessoa entrou:
  // quem acessa pelo endereço interno da Vercel copiaria um link "vercel.app"
  // para mandar ao fornecedor. Fixa o domínio próprio, com o endereço da janela
  // como último recurso.
  const linkDe = (e: Envio) => `${SITE_URL || (typeof window !== "undefined" ? window.location.origin : "")}/envio/${e.token}`;
  const copiar = async (e: Envio) => {
    try { await navigator.clipboard.writeText(linkDe(e)); setMsg({ tipo: "ok", texto: "Link copiado." }); }
    catch { setMsg({ tipo: "erro", texto: "Não foi possível copiar — selecione o endereço na tela." }); }
  };

  const excluir = async (e: Envio) => {
    if (!confirm(`Excluir o envio de ${e.fornecedor} (${e.colecao} · ${e.estagio}) e seus ${e.arquivos?.length || 0} arquivo(s)? O histórico é perdido.`)) return;
    for (const a of e.arquivos || []) for (const u of urlsDasPartes(a.url, a.tamanho)) await deleteImage(u);
    await removeEnvio(e.id);
    setMsg({ tipo: "ok", texto: "Envio excluído." });
    await carregar();
  };

  const alternarAtivo = async (e: Envio) => {
    await setEnvioAtivo(e.id, !e.ativo);
    setMsg({ tipo: "ok", texto: e.ativo ? "Link desativado — o fornecedor não abre mais." : "Link reativado." });
    await carregar();
  };

  const filtrados = useMemo(() => {
    const b = busca.trim().toUpperCase();
    return envios.filter(e =>
      (!fColecao.length || fColecao.includes(e.colecao)) &&
      (!fEstagio.length || fEstagio.includes(e.estagio)) &&
      (!fFornecedor.length || fFornecedor.includes(e.fornecedor)) &&
      (!b || e.fornecedor.toUpperCase().includes(b) || e.colecao.toUpperCase().includes(b)
        || (e.arquivos || []).some(a => a.nome.toUpperCase().includes(b) || (a.refs || []).some(r => r.includes(b))))
    );
  }, [envios, fColecao, fEstagio, fFornecedor, busca]);

  const inp = "text-[13px] border border-[var(--separator-opaque)] rounded-lg px-2.5 py-1.5 outline-none focus:border-[var(--system-blue)] bg-[var(--bg-primary)]";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h2 className="text-[20px] font-bold tracking-[-0.02em]">Envios para fornecedor</h2>
        <button onClick={() => setNovoOpen(v => !v)} className="apple-btn-primary ml-auto">{novoOpen ? "Fechar" : "Novo envio"}</button>
      </div>

      {msg && (
        <div className={`text-[13px] rounded-lg px-3 py-2 mb-3 ${msg.tipo === "ok" ? "bg-[rgba(52,199,89,0.12)] text-[#1a7a35]" : "bg-[rgba(255,59,48,0.1)] text-[var(--system-red)]"}`}>{msg.texto}</div>
      )}

      {novoOpen && (
        <div className="apple-card p-4 mb-5">
          <div className="flex gap-2 flex-wrap mb-3">
            <select className={`${inp} min-w-[160px]`} value={nColecao} onChange={e => setNColecao(e.target.value)}>
              <option value="">Coleção…</option>
              {(cad.colecao || []).map((c: string) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className={`${inp} min-w-[160px]`} value={nEstagio} onChange={e => setNEstagio(e.target.value)}>
              {ESTAGIOS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className={`${inp} min-w-[180px]`} value={nFornecedor} onChange={e => setNFornecedor(e.target.value)}>
              <option value="">Fornecedor…</option>
              {(cad.fornecedor || []).map((f: string) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <input className={`${inp} w-full mb-3`} value={nObs} onChange={e => setNObs(e.target.value)} placeholder="Observação para o fornecedor (opcional) — aparece na página do link" />
          <label
            onDragOver={e => { e.preventDefault(); setArrastando(true); }}
            onDragLeave={() => setArrastando(false)}
            onDrop={e => { e.preventDefault(); setArrastando(false); addArquivos(e.dataTransfer.files); }}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 mb-3 cursor-pointer transition-colors text-center ${arrastando ? "border-[var(--system-blue)] bg-blue-50" : "border-[var(--separator-opaque)] hover:border-[var(--system-blue)]"}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--system-blue)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span className="text-[13px] font-medium text-[var(--label-primary)]">Arraste os arquivos aqui ou clique para escolher</span>
            <span className="text-[11px] text-[var(--label-tertiary)]">Qualquer arquivo — PDF, vídeo, JPG, Illustrator, Photoshop, zip... · pode soltar em várias levas</span>
            <input type="file" multiple className="hidden"
              onChange={e => { addArquivos(e.target.files); e.target.value = ""; }} />
          </label>
          {nArquivos.length > 0 && (() => {
            const totalMB = nArquivos.reduce((s, f) => s + f.size, 0) / 1048576;
            const grandes = nArquivos.filter(f => f.size / 1048576 > LIMITE_AVISO_MB);
            return (
              <>
                <p className="text-[12px] text-[var(--label-tertiary)] mb-2">
                  {nArquivos.length} arquivo(s), {totalMB.toFixed(1)} MB
                  <button type="button" onClick={() => setNArquivos([])} className="ml-2 text-[var(--system-blue)] font-medium">limpar</button>
                </p>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {nArquivos.map((f, i) => (
                    <span key={f.name + f.size} className="inline-flex items-center gap-1 bg-[var(--bg-secondary)] border border-[var(--separator)] rounded-lg px-2 py-0.5 text-[12px]">
                      {f.name}
                      <button type="button" onClick={() => setNArquivos(p => p.filter((_, j) => j !== i))} className="text-[var(--label-tertiary)] hover:text-[var(--system-red)]" aria-label={`Remover ${f.name}`}>×</button>
                    </span>
                  ))}
                </div>
                {grandes.length > 0 && (
                  <p className="text-[12px] text-[var(--label-secondary)] bg-[var(--bg-secondary)] border border-[var(--separator)] rounded-lg px-3 py-2 mb-3">
                    {grandes.length} arquivo(s) acima de {LIMITE_AVISO_MB} MB ({grandes.map(f => f.name).join(", ")}) — sobe(m) em partes e
                    o link junta tudo de volta na hora de baixar. O envio pode demorar alguns minutos.
                  </p>
                )}
              </>
            );
          })()}
          <button onClick={criar} disabled={enviando} className="apple-btn-primary disabled:opacity-40">
            {enviando ? `Enviando ${progresso}/${nArquivos.length}...` : "Criar envio"}
          </button>
        </div>
      )}

      <ColecaoPills colecoes={[...(cad.colecao || [])].sort((a: string, b: string) => b.localeCompare(a, "pt-BR", { numeric: true }))} ativas={fColecao} onChange={setFColecao} />
      <div className="flex gap-2 flex-wrap mb-4">
        <div className="min-w-[180px]"><MultiSelect value={fEstagio} options={[...ESTAGIOS]} onChange={setFEstagio} todos="Todos os estágios" /></div>
        <div className="min-w-[200px]"><MultiSelect value={fFornecedor} options={cad.fornecedor || []} onChange={setFFornecedor} todos="Todos os fornecedores" /></div>
        <input className={`${inp} flex-1 min-w-[180px]`} value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por referência, arquivo ou fornecedor..." />
      </div>

      {loading && <p className="text-[13px] text-[var(--label-tertiary)]">Carregando...</p>}
      {!loading && filtrados.length === 0 && <p className="text-[13px] text-[var(--label-tertiary)]">Nenhum envio encontrado.</p>}

      <div className="flex flex-col gap-3">
        {filtrados.map(e => (
          <div key={e.id} className="apple-card p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              {/* Iniciais do fornecedor (tinta + neon, identidade) */}
              <span className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center text-[13px] font-bold shrink-0" style={{ background: "var(--plm-tinta)", color: "var(--plm-neon)" }}>
                {String(e.fornecedor || "?").split(/\s+/).slice(0, 2).map((w: string) => w[0]).join("").toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold leading-tight">{e.fornecedor}</div>
                <div className="text-[12px] text-[var(--label-secondary)]">{fmtData(e.created_at)}{e.criado_por_nome ? ` · ${e.criado_por_nome}` : ""}</div>
              </div>
              <span className="pill" style={{ background: "var(--bg-secondary)", color: "#3A3732", fontWeight: 500 }}>{e.colecao}</span>
              <span className={`pill ${e.estagio === "PRODUÇÃO" ? "pill-green" : e.estagio === "MOSTRUÁRIO" ? "pill-yellow" : "pill-blue"}`}>{e.estagio}</span>
              {!e.ativo && <span className="pill pill-red">link desativado</span>}
              <div className="flex gap-2 items-center ml-auto">
                <button onClick={() => copiar(e)} className="apple-btn-secondary text-[12px]">Copiar link</button>
                <button onClick={() => alternarAtivo(e)} className="apple-btn-secondary text-[12px]">{e.ativo ? "Desativar link" : "Reativar"}</button>
                <button onClick={() => excluir(e)} className="text-[12px] font-medium px-3 py-2 rounded-lg border bg-white" style={{ borderColor: "#F0B3B0", color: "var(--st-canc-tx)" }}>Excluir</button>
              </div>
            </div>

            {e.observacao && <p className="text-[12px] text-[var(--label-secondary)] mb-2">{e.observacao}</p>}

            <div className="flex flex-col gap-1">
              {(e.arquivos || []).map(a => (
                <LinkArquivo key={a.id} url={a.url} tamanho={a.tamanho} nome={a.nome} className="text-[13px] text-[var(--label-primary)] hover:underline">
                  {iconeArquivo(a.nome)} {a.nome} {a.tamanho ? <span className="text-[var(--label-quaternary)]">· {fmtTamanho(a.tamanho)}</span> : null}
                </LinkArquivo>
              ))}
              {!(e.arquivos || []).length && <span className="text-[12px] text-[var(--label-quaternary)]">sem arquivos</span>}
            </div>


          </div>
        ))}
      </div>
    </div>
  );
}
