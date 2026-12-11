-- =============================================
-- AUSTRAL PLM — Migration 052: Mostruário marcado nas Variantes com a
-- coleção do próprio produto como temporada
--
-- As Variantes gravavam temporada = coleção do produto (ex.: 'VERÃO 28')
-- quando a ficha tem essa mesma coleção. Desenvolvimento, ficha, PDF e Fluxo
-- leem essa decisão com temporada = '' — por isso aparecia "não definido".
-- Aqui a marcação passa para temporada = ''. Se já existir marcação em '' para
-- a mesma cor, vale a mais recente.
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

-- 1) Já existe a mesma cor em '': fica a mais recente.
UPDATE produto_mostruario v
SET acao = e.acao, atualizado_por = e.atualizado_por, atualizado_em = e.atualizado_em
FROM produto_mostruario e
JOIN produtos p ON p.id = e.produto_id
WHERE e.temporada = p.colecao
  AND v.produto_id = e.produto_id AND v.temporada = '' AND v.cor = e.cor
  AND e.atualizado_em > v.atualizado_em;

DELETE FROM produto_mostruario e
USING produtos p
WHERE p.id = e.produto_id AND e.temporada = p.colecao
  AND EXISTS (SELECT 1 FROM produto_mostruario v WHERE v.produto_id = e.produto_id AND v.temporada = '' AND v.cor = e.cor);

-- 2) O resto só troca a temporada para ''.
UPDATE produto_mostruario e
SET temporada = ''
FROM produtos p
WHERE p.id = e.produto_id AND e.temporada = p.colecao;

NOTIFY pgrst, 'reload schema';
