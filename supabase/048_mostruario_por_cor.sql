-- =============================================
-- AUSTRAL PLM — Migration 048: Mostruário por cor (pedir x usar antigo)
--
-- Para cada cor (variante = cor do Tec.01) de uma referência, se vamos
-- PEDIR mostruário novo ou USAR o mostruário ANTIGO:
--   acao = 'PEDIR'  → pedir mostruário
--   acao = 'ANTIGO' → usar mostruário antigo
--   acao = NULL     → ainda não definido
--
-- temporada = ''        → referência normal (ficha da coleção)
-- temporada = 'VERÃO 28' → clássico: a decisão vale para a ficha daquela temporada
--
-- O total da referência (Desenvolvimento, ficha e PDF) é calculado na tela:
-- todas ANTIGO = "USAR MOSTRUÁRIO ANTIGO", todas PEDIR = "PEDIR MOSTRUÁRIO",
-- misturado = "COMPRAR MOSTRUÁRIO PARCIAL".
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

CREATE TABLE IF NOT EXISTS produto_mostruario (
  produto_id     BIGINT NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  temporada      TEXT   NOT NULL DEFAULT '',
  cor            TEXT   NOT NULL,
  acao           TEXT   CHECK (acao IN ('PEDIR', 'ANTIGO')),
  atualizado_por TEXT,
  atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (produto_id, temporada, cor)
);
CREATE INDEX IF NOT EXISTS idx_produto_mostruario_produto ON produto_mostruario(produto_id);

-- Mesmo acesso das outras tabelas desde a 038: só quem está logado.
ALTER TABLE produto_mostruario ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated_all" ON produto_mostruario;
CREATE POLICY "authenticated_all" ON produto_mostruario FOR ALL TO authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
