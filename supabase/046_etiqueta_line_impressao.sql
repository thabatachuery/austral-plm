-- =============================================
-- AUSTRAL PLM — Migration 046: controle de impressão da Etiqueta Line
--
-- Quando a etiqueta de uma ref foi impressa e com qual conteúdo (ref,
-- descrição, tecido, cores e os preços). Se o conteúdo mudar depois da
-- impressão (ex.: entrou o custo final), a etiqueta volta a ficar pendente
-- como "alterada desde a impressão".
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

ALTER TABLE produtos ADD COLUMN IF NOT EXISTS etiqueta_impressa_em TIMESTAMPTZ;
ALTER TABLE produtos ADD COLUMN IF NOT EXISTS etiqueta_impressa_conteudo TEXT;

NOTIFY pgrst, 'reload schema';
