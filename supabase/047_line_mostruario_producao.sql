-- =============================================
-- AUSTRAL PLM — Migration 047: LINE 1 (mostruário) e LINE 2 (produção)
--
-- Resultado da apresentação de Line, por referência e por cor:
--   cor = ''      → a referência inteira (colunas do Desenvolvimento)
--   cor = 'PRETO' → só aquela cor (colunas das Variantes)
--   line = 1      → LINE 1, mostruário
--   line = 2      → LINE 2, produção
--
-- status: OK / CANCELADO / STAND BY / PENDENTE APRESENTAR
-- data:   preenchida sozinha quando o status muda (dá pra corrigir à mão)
-- obs:    texto interno — aparece na ficha (tela), nunca no PDF
-- obs_ok: "corrigido na ficha", com quem marcou e quando
-- status_anterior: Status atual da referência antes do LINE cancelar,
--   pra voltar a ele se o LINE deixar de ser CANCELADO.
--
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- =============================================

CREATE TABLE IF NOT EXISTS produto_line (
  produto_id      BIGINT   NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  cor             TEXT     NOT NULL DEFAULT '',
  line            SMALLINT NOT NULL CHECK (line IN (1, 2)),
  status          TEXT,
  data            DATE,
  obs             TEXT,
  obs_ok          BOOLEAN  NOT NULL DEFAULT FALSE,
  obs_ok_por      TEXT,
  obs_ok_em       TIMESTAMPTZ,
  status_anterior TEXT,
  atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (produto_id, cor, line)
);
CREATE INDEX IF NOT EXISTS idx_produto_line_produto ON produto_line(produto_id);

-- Mesmo acesso das outras tabelas desde a 038: só quem está logado.
ALTER TABLE produto_line ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated_all" ON produto_line;
CREATE POLICY "authenticated_all" ON produto_line FOR ALL TO authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
