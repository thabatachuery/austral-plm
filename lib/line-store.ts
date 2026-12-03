"use client";
// Um mapa de LINE só para a tela inteira: Desenvolvimento, Variantes e a ficha
// leem e gravam no mesmo lugar, então o que muda numa aba já aparece na outra
// sem recarregar.
import { useEffect, useState } from "react";
import { fetchLines, upsertLine, updateProdutoFields } from "@/lib/db";
import { lineKey, planoMudancaStatus, type LineMap, type LineNum, type LineReg } from "@/lib/line";

let mapa: LineMap = {};
let carregado = false;
let carregando: Promise<void> | null = null;
const ouvintes = new Set<(m: LineMap) => void>();
const avisar = () => ouvintes.forEach(f => f(mapa));

export function carregarLines(forcar = false): Promise<void> {
  if (carregando) return carregando;
  if (carregado && !forcar) return Promise.resolve();
  carregando = fetchLines()
    .then(m => { mapa = m as LineMap; carregado = true; avisar(); })
    .catch(e => { console.error("carregarLines:", e); })
    .finally(() => { carregando = null; });
  return carregando;
}

/** Recarrega só uma referência (ao abrir a ficha, pra pegar o que outro usuário mudou). */
export async function recarregarLinesDoProduto(produtoId: number): Promise<void> {
  const m = await fetchLines(produtoId);
  const n: LineMap = {};
  for (const [k, v] of Object.entries(mapa)) if (v.produto_id !== produtoId) n[k] = v;
  mapa = { ...n, ...(m as LineMap) };
  avisar();
}

export function useLines(): LineMap {
  const [m, setM] = useState<LineMap>(mapa);
  useEffect(() => {
    ouvintes.add(setM);
    setM(mapa);
    carregarLines();
    return () => { ouvintes.delete(setM); };
  }, []);
  return m;
}

export function getMapaLines(): LineMap { return mapa; }

function aplicarLocal(produtoId: number, cor: string, line: LineNum, patch: Partial<LineReg>) {
  const k = lineKey(produtoId, cor, line);
  const base: LineReg = mapa[k] || { produto_id: produtoId, cor: cor || "", line, status: null, data: null, obs: null, obs_ok: false, obs_ok_por: null, obs_ok_em: null, status_anterior: null };
  mapa = { ...mapa, [k]: { ...base, ...patch } };
}

/** Grava um patch qualquer (data, obs, check). Otimista; desfaz se falhar. */
export async function gravarLine(produtoId: number, cor: string, line: LineNum, patch: Partial<LineReg>): Promise<string | null> {
  if (!Object.keys(patch).length) return null;
  const k = lineKey(produtoId, cor, line);
  const antes = mapa[k];
  aplicarLocal(produtoId, cor, line, patch);
  avisar();
  const err = await upsertLine(produtoId, cor, line, patch);
  if (err) {
    const n = { ...mapa };
    if (antes) n[k] = antes; else delete n[k];
    mapa = n;
    avisar();
  }
  return err;
}

/**
 * Muda o status de um LINE: data do dia e, se for o LINE da referência, o
 * Status atual (CANCELADO / volta ao de antes). Devolve o novo Status atual
 * gravado (pra tela atualizar a linha do SKU) ou o erro.
 */
export async function mudarStatusLine(args: { produtoId: number; cor: string; line: LineNum; novo: string; statusProduto: string }): Promise<{ erro: string | null; novoStatusProduto?: string }> {
  const { produtoId, cor, line, novo, statusProduto } = args;
  const plano = planoMudancaStatus({ map: mapa, produtoId, cor, line, novo, statusProduto });
  const err = await gravarLine(produtoId, cor, line, plano.patch);
  if (err) return { erro: err };
  if (plano.patchOutro) await gravarLine(produtoId, "", line === 1 ? 2 : 1, plano.patchOutro);
  if (plano.novoStatusProduto !== undefined && plano.novoStatusProduto !== statusProduto) {
    const e2 = await updateProdutoFields(produtoId, { status: plano.novoStatusProduto });
    if (e2) return { erro: `LINE salvo, mas o Status atual não mudou: ${e2}` };
    return { erro: null, novoStatusProduto: plano.novoStatusProduto };
  }
  return { erro: null };
}
