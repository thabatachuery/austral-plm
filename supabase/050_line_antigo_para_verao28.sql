-- =============================================
-- AUSTRAL PLM — Migration 050: tudo o que foi preenchido de LINE → VERÃO 28
--
-- O LINE existe desde 03/12/2026 e, até a 049, era gravado sem temporada —
-- por isso o OK aparecia em qualquer temporada (ex.: filtrando INVERNO 27).
-- Nesse período só se trabalhou a VERÃO 28, então TODO LINE sem temporada
-- passa a ser da VERÃO 28, mesmo que a referência tenha outras temporadas.
--
-- Ref cuja própria coleção é a VERÃO 28 continua com temporada '' (é assim
-- que o PLM chama a coleção do próprio produto). Se já existir LINE gravado
-- na VERÃO 28 para a mesma ref, cor e linha, o antigo não sobrescreve.
--
-- 2ª parte: mostruário (048) gravado com a coleção do próprio produto escrita
-- por extenso passa para '' (mesma regra), para a tela achar.
--
-- Pode rodar mais de uma vez.
-- =============================================

-- 1) LINE sem temporada → VERÃO 28 (com a grafia usada nas fichas)
WITH v28 AS (
  SELECT coalesce(
    (SELECT f.colecao FROM fichas_tecnicas f
      WHERE upper(translate(trim(f.colecao), 'ÃÁÂÀãáâà', 'AAAAaaaa')) = 'VERAO 28'
      GROUP BY f.colecao ORDER BY count(*) DESC LIMIT 1),
    'VERÃO 28') AS nome
)
UPDATE produto_line pl
SET temporada = (SELECT nome FROM v28)
FROM produtos p
WHERE pl.produto_id = p.id
  AND pl.temporada = ''
  AND upper(translate(trim(coalesce(p.colecao, '')), 'ÃÁÂÀãáâà', 'AAAAaaaa')) <> 'VERAO 28'
  AND NOT EXISTS (
    SELECT 1 FROM produto_line x
    WHERE x.produto_id = pl.produto_id AND x.temporada = (SELECT nome FROM v28) AND x.cor = pl.cor AND x.line = pl.line
  );

-- 2) Mostruário gravado com a coleção do próprio produto → ''
UPDATE produto_mostruario pm
SET temporada = ''
FROM produtos p
WHERE pm.produto_id = p.id
  AND pm.temporada <> ''
  AND upper(translate(trim(pm.temporada), 'ÃÁÂÀãáâà', 'AAAAaaaa')) = upper(translate(trim(coalesce(p.colecao, '')), 'ÃÁÂÀãáâà', 'AAAAaaaa'))
  AND NOT EXISTS (
    SELECT 1 FROM produto_mostruario x WHERE x.produto_id = pm.produto_id AND x.temporada = '' AND x.cor = pm.cor
  );

-- Conferência: quantos LINE ficaram em cada temporada
SELECT temporada, count(*) AS registros FROM produto_line GROUP BY temporada ORDER BY temporada;
