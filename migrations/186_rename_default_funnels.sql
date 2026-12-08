-- ── Migration 186: Renomear funis padrão + garantir default + "Sem Sucesso" ──
--
-- Idempotente. Renomeia funis padrão com nomes legados ('Pipeline de Vendas',
-- 'Vendas' — cohort da 081 — e 'Pipeline de Vendas Padrão') para
-- 'Funil de Vendas Padrão', garante is_default para clientes com 1 funil e
-- adiciona a etapa "Sem Sucesso" (#ef4444) aos funis padrão que não a têm.
-- ─────────────────────────────────────────────────────────────────────────────

-- Renomear funis padrão com nomes legados
UPDATE public.client_crm_pipelines
SET name = 'Funil de Vendas Padrão'
WHERE is_default = true
  AND name IN ('Pipeline de Vendas', 'Vendas', 'Pipeline de Vendas Padrão');

-- Garantir is_default = true para clientes com apenas 1 funil
UPDATE public.client_crm_pipelines p
SET is_default = true
WHERE is_default = false
  AND (SELECT COUNT(*) FROM public.client_crm_pipelines WHERE client_id = p.client_id) = 1;

-- Adicionar etapa "Sem Sucesso" (#ef4444) a funis padrão que não a têm
INSERT INTO public.client_crm_pipeline_stages (client_id, organization_id, pipeline_id, name, color, "order")
SELECT p.client_id, p.organization_id, p.id,
       'Sem Sucesso', '#ef4444',
       COALESCE((SELECT MAX("order") FROM public.client_crm_pipeline_stages WHERE pipeline_id = p.id), -1) + 1
FROM public.client_crm_pipelines p
WHERE p.is_default = true
  AND NOT EXISTS (
    SELECT 1 FROM public.client_crm_pipeline_stages
    WHERE pipeline_id = p.id AND name = 'Sem Sucesso'
  );

INSERT INTO public.schema_migrations (version)
VALUES ('186_rename_default_funnels')
ON CONFLICT (version) DO NOTHING;
