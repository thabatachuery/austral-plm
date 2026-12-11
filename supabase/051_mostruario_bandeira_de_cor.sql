-- =============================================
-- AUSTRAL PLM — Migration 051: Mostruário por cor — opção "Usar bandeira de cor"
--
-- Além de PEDIR e ANTIGO, cada cor pode ser marcada como BANDEIRA
-- (usar bandeira de cor, sem mostruário novo). Nada muda nas marcações existentes.
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

ALTER TABLE produto_mostruario DROP CONSTRAINT IF EXISTS produto_mostruario_acao_check;
ALTER TABLE produto_mostruario
  ADD CONSTRAINT produto_mostruario_acao_check CHECK (acao IN ('PEDIR', 'ANTIGO', 'BANDEIRA'));

NOTIFY pgrst, 'reload schema';
