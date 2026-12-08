"use client";
// Um mapa de mostruário só para a tela inteira: ficha, Desenvolvimento e
// Variantes leem e gravam no mesmo lugar — marcou numa, aparece na outra sem
// recarregar (ida e volta).
import { useEffect, useState } from "react";
import { fetchMostruarios, upsertMostruarios } from "@/lib/db";
import { mostKey, type MostAcao, type MostMap, type MostReg } from "@/lib/mostruario";

let mapa: MostMap = {};
let carregado = false;
let carregando: Promise<void> | null = null;
const ouvintes = new Set<(m: MostMap) => void>();
const avisar = () => ouvintes.forEach(f => f(mapa));

export function carregarMostruarios(forcar = false): Promise<void> {
  if (carregando) return carregando;
  if (carregado && !forcar) return Promise.resolve();
  carregando = fetchMostruarios()
    .then(m => { mapa = m as MostMap; carregado = true; avisar(); })
    .catch(e => { console.error("carregarMostruarios:", e); })
    .finally(() => { carregando = null; });
  return carregando;
}

/** Recarrega só uma referência (ao abrir a ficha, pra pegar o que outro usuário mudou). */
export async function recarregarMostDoProduto(produtoId: number): Promise<void> {
  const m = await fetchMostruarios(produtoId).catch(() => null);
  if (!m) return;
  const n: MostMap = {};
  for (const [k, v] of Object.entries(mapa)) if (v.produto_id !== produtoId) n[k] = v;
  mapa = { ...n, ...(m as MostMap) };
  avisar();
}

export function useMostruarios(): MostMap {
  const [m, setM] = useState<MostMap>(mapa);
  useEffect(() => {
    ouvintes.add(setM);
    setM(mapa);
    carregarMostruarios();
    return () => { ouvintes.delete(setM); };
  }, []);
  return m;
}

export function getMapaMostruarios(): MostMap { return mapa; }

/**
 * Grava a decisão de uma ou várias cores (acao null = limpar). Otimista;
 * desfaz se falhar. Devolve o erro ou null.
 */
export async function gravarMostruario(itens: { produtoId: number; temporada: string | null | undefined; cor: string }[], acao: MostAcao | null, quem: string): Promise<string | null> {
  const validos = itens.filter(i => i.cor && i.cor !== "—");
  if (!validos.length) return null;
  const antes: MostMap = {};
  const novo: MostMap = { ...mapa };
  const regs = validos.map(i => {
    const k = mostKey(i.produtoId, i.temporada, i.cor);
    if (mapa[k]) antes[k] = mapa[k];
    const reg: MostReg = { produto_id: i.produtoId, temporada: i.temporada || "", cor: i.cor, acao, atualizado_por: quem || null, atualizado_em: new Date().toISOString() };
    novo[k] = reg;
    return { produto_id: reg.produto_id, temporada: reg.temporada, cor: reg.cor, acao: reg.acao, atualizado_por: reg.atualizado_por };
  });
  mapa = novo;
  avisar();
  const err = await upsertMostruarios(regs);
  if (err) {
    const n = { ...mapa };
    validos.forEach(i => {
      const k = mostKey(i.produtoId, i.temporada, i.cor);
      if (antes[k]) n[k] = antes[k]; else delete n[k];
    });
    mapa = n;
    avisar();
  }
  return err;
}
