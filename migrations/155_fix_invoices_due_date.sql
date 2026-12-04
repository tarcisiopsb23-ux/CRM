-- =============================================================================
-- Migration 155: Corrige due_date nulo em invoices
--
-- Problema: invoices criados via "Emitir NFS-e" (emit mutation em useInvoices.ts)
-- não recebiam due_date no INSERT, deixando a coluna NULL.
-- Como o filtro de período usa q.gte("due_date") / q.lte("due_date"), registros
-- com due_date IS NULL são excluídos de qualquer janela de data pelo PostgreSQL
-- (NULL nunca satisfaz >= ou <=), tornando essas notas invisíveis na aba NFS-e.
--
-- Solução (idêntica à lógica da migration 019):
--   1. Preenche due_date a partir do payments vinculado (via payment_id)
--   2. Fallback: primeiro dia da competência para notas sem payment vinculado
-- =============================================================================

-- Passo 1: preenche a partir do payments vinculado
UPDATE invoices i
SET due_date = p.due_date::DATE
FROM payments p
WHERE i.payment_id = p.id
  AND i.due_date IS NULL
  AND p.due_date IS NOT NULL;

-- Passo 2: fallback por competência
UPDATE invoices
SET due_date = TO_DATE(competencia || '-01', 'YYYY-MM-DD')
WHERE due_date IS NULL
  AND competencia IS NOT NULL;
