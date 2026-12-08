-- =============================================
-- AUSTRAL PLM — Migration 049: LINE por temporada
--
-- O LINE (OK / cancelado / obs.) passa a valer para a temporada em que foi
-- preenchido. Referência com mais de uma temporada (clássico, ou ref que
-- ganhou temporada): grava na temporada que estava filtrada na hora.
--   temporada = ''         → ref normal (a coleção do próprio produto), e
--                            também tudo o que foi preenchido antes desta
--                            migration (continua aparecendo até ser
--                            regravado numa temporada)
--   temporada = 'VERÃO 28' → só naquela temporada
--
-- (O mostruário pedir x usar antigo, migration 048, já nasceu assim.)
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

ALTER TABLE produto_line ADD COLUMN IF NOT EXISTS temporada TEXT NOT NULL DEFAULT '';

ALTER TABLE produto_line DROP CONSTRAINT IF EXISTS produto_line_pkey;
ALTER TABLE produto_line ADD PRIMARY KEY (produto_id, temporada, cor, line);

NOTIFY pgrst, 'reload schema';
