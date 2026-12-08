-- ── Migration 186: Renomear funis padrão + garantir default + "Sem Sucesso" ──
--
-- Idempotente. Garante is_default para clientes com 1 funil, renomeia funis
-- com nomes legados de seed ('Pipeline de Vendas', 'Vendas' — cohort da 081 —
-- e 'Pipeline de Vendas Padrão'; nomes de seed nunca são escolha do usuário)
-- para 'Funil de Vendas Padrão' e adiciona a etapa "Sem Sucesso" (#ef4444)
-- aos funis padrão que não a têm.
-- Nota: se um funil padrão já estiver no limite de etapas do plano, o insert
-- de "Sem Sucesso" abaixo é ignorado (exceção capturada) e o cliente precisa
-- de tratamento manual.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Garantir is_default = true para clientes com apenas 1 funil
--    (executado ANTES do rename para que funis únicos legados também
--    recebam o novo nome e a etapa "Sem Sucesso")
UPDATE public.client_crm_pipelines p
SET is_default = true
WHERE is_default = false
  AND (SELECT COUNT(*) FROM public.client_crm_pipelines WHERE client_id = p.client_id) = 1;

-- 2. Renomear funis com nomes legados (padrão ou não: nomes de seed nunca
--    são escolha do usuário; a lista fechada protege nomes customizados)
UPDATE public.client_crm_pipelines
SET name = 'Funil de Vendas Padrão',
    updated_at = now()
WHERE name IN ('Pipeline de Vendas', 'Vendas', 'Pipeline de Vendas Padrão');

-- 3. Adicionar etapa "Sem Sucesso" (#ef4444) a funis padrão que não a têm
--    (pre-check do limite efetivo de etapas do plano; clientes no limite
--    são pulados — tratamento manual, vide cabeçalho)
DO $$
BEGIN
  INSERT INTO public.client_crm_pipeline_stages (client_id, organization_id, pipeline_id, name, color, "order")
  SELECT p.client_id, p.organization_id, p.id,
         'Sem Sucesso', '#ef4444',
         COALESCE((SELECT MAX("order") FROM public.client_crm_pipeline_stages WHERE pipeline_id = p.id), -1) + 1
  FROM public.client_crm_pipelines p
  CROSS JOIN LATERAL (
    SELECT COALESCE(eff_max_stages, 12) AS lim
    FROM public.get_crm_effective_limits(p.client_id)
  ) lims
  WHERE p.is_default = true
    AND NOT EXISTS (
      SELECT 1 FROM public.client_crm_pipeline_stages
      WHERE pipeline_id = p.id AND name = 'Sem Sucesso'
    )
    AND (SELECT COUNT(*) FROM public.client_crm_pipeline_stages
         WHERE pipeline_id = p.id) < lims.lim;
EXCEPTION WHEN others THEN
  RAISE NOTICE '186: insert de Sem Sucesso falhou (possivelmente limite de etapas do plano) — tratamento manual necessario';
END
$$;

INSERT INTO public.schema_migrations (version)
VALUES ('186_rename_default_funnels')
ON CONFLICT (version) DO NOTHING;
