-- =============================================================================
-- Migration 156: Normaliza status 'autorizada' → 'emitida' em invoices
--
-- Problema: a Edge Function notaas-webhook gravava status='autorizada' mas o
-- frontend só reconhece 'emitida'. Notas autorizadas ficavam invisíveis na UI.
--
-- Esta migration:
--   1. Converte todos os registros com status='autorizada' para 'emitida'
--   2. Converte notas em 'processando' há mais de 24h com notaas_id preenchido
--      para 'emitida' (foram emitidas na Notaas mas o status não foi atualizado)
-- =============================================================================

-- Passo 1: normaliza 'autorizada' → 'emitida'
UPDATE public.invoices
SET    status     = 'emitida',
       updated_at = NOW()
WHERE  status = 'autorizada';

-- Passo 2: notas presas em 'processando' há mais de 24h com notaas_id preenchido
-- já foram processadas pela Notaas; o n8n/webhook falhou em atualizar o status
UPDATE public.invoices
SET    status     = 'emitida',
       updated_at = NOW()
WHERE  status     = 'processando'
  AND  notaas_id  IS NOT NULL
  AND  updated_at < NOW() - INTERVAL '24 hours';

-- Passo 3: notas presas em 'processando' com pdf_url preenchido
-- O n8n atualizou o PDF mas esqueceu de atualizar o status — a nota foi emitida
UPDATE public.invoices
SET    status     = 'emitida',
       emitida_em = COALESCE(emitida_em, updated_at),
       updated_at = NOW()
WHERE  status   = 'processando'
  AND  pdf_url  IS NOT NULL;

INSERT INTO public.schema_migrations (version)
VALUES ('156_fix_invoices_autorizada_status')
ON CONFLICT (version) DO NOTHING;
