-- =============================================================================
-- Migration: bank_b_add_contract_v2_payments_sync
--
-- NOTA: Esta migration atua no Banco A (CRM principal — schema public do projeto
-- Supabase da agência). A tabela `payments` e a função
-- `confirm_contract_signature` são Banco A, NÃO Banco B.
-- O arquivo bank_b_full_schema.sql NÃO precisa ser atualizado.
--
-- PROBLEMA:
--   Ao assinar um contrato v2 via confirm_contract_signature, as parcelas do
--   cronograma (contract_payment_schedule) têm status atualizado de 'previsto'
--   para 'pendente', mas NUNCA são inseridas na tabela `payments`.
--   Como resultado, os lançamentos não aparecem:
--     - na aba Pagamentos do cliente (ClientsPage.tsx)
--     - no módulo Financeiro > Contas a Receber (FinancialPage.tsx)
--
-- SOLUÇÃO:
--   1. Adiciona coluna contract_v2_id em payments (FK para contracts_v2).
--      Necessário porque payments.contract_id já referencia a tabela `contracts`
--      (contratos legados) e não pode receber UUIDs de contracts_v2.
--   2. Recria confirm_contract_signature com INSERT em payments após ativar
--      os lançamentos.
--   3. Backfill dos contratos v2 já assinados que ainda não têm payments.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Adiciona contract_v2_id em payments
--    (idempotente — ADD COLUMN IF NOT EXISTS)
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS contract_v2_id UUID
    REFERENCES public.contracts_v2(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payments_contract_v2_id
  ON public.payments(contract_v2_id);

COMMENT ON COLUMN public.payments.contract_v2_id IS
  'Referência ao contrato v2 que gerou este lançamento. '
  'Complementar a contract_id (contratos legados). Apenas um dos dois é preenchido.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Recria confirm_contract_signature com INSERT em payments
--    Mantém TODA a lógica existente (four-eyes, role check, audit_log).
--    Adiciona somente o INSERT em payments após o UPDATE do cronograma.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.confirm_contract_signature(
  p_contract_id UUID,
  p_signed_at   DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile   RECORD;
  v_contract  RECORD;
  v_signed_ts TIMESTAMPTZ;
  v_err       TEXT;
BEGIN
  SELECT p.id, p.full_name, p.role, p.organization_id
  INTO   v_profile
  FROM   public.profiles p
  WHERE  p.id = auth.uid();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Usuário não autenticado.');
  END IF;

  SELECT * INTO v_contract
  FROM   public.contracts_v2
  WHERE  id = p_contract_id
  AND    organization_id = v_profile.organization_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contrato não encontrado.');
  END IF;

  IF v_contract.status != 'emitido' THEN
    RETURN jsonb_build_object('success', false, 'error',
      format('Contrato deve estar "emitido" para confirmar assinatura. Status atual: %s', v_contract.status));
  END IF;

  -- Role mínimo: manager
  IF v_profile.role NOT IN ('manager', 'admin', 'owner') THEN
    v_err := 'Somente gestores, administradores e proprietários podem confirmar assinaturas de contratos.';
    INSERT INTO public.contract_audit_log (
      organization_id, contract_id, contract_number,
      user_id, user_name, user_role, action, action_label, metadata
    ) VALUES (
      v_profile.organization_id, p_contract_id, v_contract.contract_number,
      v_profile.id, v_profile.full_name, v_profile.role,
      'tentativa_confirmacao_negada', 'Negado — role insuficiente',
      jsonb_build_object('motivo', v_err)
    );
    RETURN jsonb_build_object('success', false, 'error', v_err);
  END IF;

  -- Quatro olhos: quem emitiu ≠ quem confirma.
  -- ISENÇÃO: role = owner pode confirmar sua própria emissão.
  IF v_contract.emitted_by IS NOT NULL
     AND v_contract.emitted_by = v_profile.id
     AND v_profile.role != 'owner' THEN
    v_err := 'Quatro olhos: o usuário que emitiu o contrato não pode confirmar a assinatura. '
             'Solicite a confirmação a outro gestor, administrador ou proprietário. '
             'Apenas o proprietário (owner) está isento desta regra.';
    INSERT INTO public.contract_audit_log (
      organization_id, contract_id, contract_number,
      user_id, user_name, user_role, action, action_label, metadata
    ) VALUES (
      v_profile.organization_id, p_contract_id, v_contract.contract_number,
      v_profile.id, v_profile.full_name, v_profile.role,
      'tentativa_confirmacao_negada', 'Negado — regra dos quatro olhos',
      jsonb_build_object('motivo', v_err, 'emitted_by', v_contract.emitted_by)
    );
    RETURN jsonb_build_object('success', false, 'error', v_err);
  END IF;

  -- Usa signed_date já registrado, ou p_signed_at, ou agora
  v_signed_ts := COALESCE(
    p_signed_at::TIMESTAMPTZ,
    v_contract.signed_date::TIMESTAMPTZ,
    v_contract.signed_at,
    now()
  );

  -- Confirma → assinado
  UPDATE public.contracts_v2 SET
    status              = 'assinado',
    signed_at           = v_signed_ts,
    signed_confirmed_by = v_profile.id,
    signed_confirmed_at = now()
  WHERE id = p_contract_id;

  -- Ativa lançamentos: previsto → pendente
  UPDATE public.contract_payment_schedule
  SET    status = 'pendente'
  WHERE  contract_id = p_contract_id
  AND    (status = 'previsto' OR status IS NULL);

  -- ── Novo: insere lançamentos na tabela payments ──────────────────────────
  -- contract_id fica NULL porque payments.contract_id referencia a tabela
  -- `contracts` (legada). O vínculo com contracts_v2 fica em contract_v2_id.
  INSERT INTO public.payments (
    organization_id,
    client_id,
    contract_id,
    contract_v2_id,
    description,
    value,
    due_date,
    status,
    metadata
  )
  SELECT
    v_contract.organization_id,
    v_contract.client_id,
    NULL,                              -- contract_id (legado) — não aplicável
    p_contract_id,                     -- contract_v2_id
    COALESCE(NULLIF(cps.period_label, ''), v_contract.title),
    cps.amount,
    cps.due_date,
    'pendente'::payment_status,
    jsonb_build_object(
      'source',                       'contract_v2',
      'contract_payment_schedule_id', cps.id::text,
      'line_type',                    cps.line_type
    )
  FROM public.contract_payment_schedule cps
  WHERE cps.contract_id = p_contract_id
    AND cps.status = 'pendente'
    AND cps.due_date IS NOT NULL
    -- Evita duplicatas: não insere se já existe um payments para este schedule_id
    AND NOT EXISTS (
      SELECT 1 FROM public.payments px
      WHERE px.metadata->>'contract_payment_schedule_id' = cps.id::text
    );
  -- ── Fim novo bloco ────────────────────────────────────────────────────────

  INSERT INTO public.contract_audit_log (
    organization_id, contract_id, contract_number,
    user_id, user_name, user_role, action, action_label, metadata
  ) VALUES (
    v_profile.organization_id, p_contract_id,
    COALESCE(v_contract.signed_contract_number, v_contract.contract_number),
    v_profile.id, v_profile.full_name, v_profile.role,
    'assinatura_confirmada',
    format('Assinatura confirmada por %s — lançamentos ativados', v_profile.full_name),
    jsonb_build_object(
      'signed_at',       v_signed_ts,
      'emitted_by',      v_contract.emitted_by,
      'confirmed_by',    v_profile.id,
      'four_eyes_check', (v_contract.emitted_by IS NOT NULL AND v_contract.emitted_by != v_profile.id),
      'owner_bypass',    (v_profile.role = 'owner' AND v_contract.emitted_by = v_profile.id)
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Assinatura confirmada. Lançamentos ativados.',
    'signed_at', v_signed_ts
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.confirm_contract_signature(UUID, DATE) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Backfill — contratos v2 já assinados sem payments correspondentes
--    Insere apenas parcelas que ainda não existem em payments
--    (verifica via metadata->>'contract_payment_schedule_id').
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.payments (
  organization_id,
  client_id,
  contract_id,
  contract_v2_id,
  description,
  value,
  due_date,
  status,
  paid_at,
  metadata
)
SELECT
  c.organization_id,
  c.client_id,
  NULL,                              -- contract_id (legado) — não aplicável
  c.id,                              -- contract_v2_id
  COALESCE(NULLIF(cps.period_label, ''), c.title),
  cps.amount,
  cps.due_date,
  CASE
    WHEN cps.status = 'pago' THEN 'pago'::payment_status
    ELSE 'pendente'::payment_status
  END,
  -- paid_at: usa due_date como proxy quando já está pago (melhor que NULL)
  CASE
    WHEN cps.status = 'pago' THEN cps.due_date::TIMESTAMPTZ
    ELSE NULL
  END,
  jsonb_build_object(
    'source',                       'contract_v2',
    'contract_payment_schedule_id', cps.id::text,
    'line_type',                    cps.line_type
  )
FROM public.contract_payment_schedule cps
JOIN public.contracts_v2 c ON c.id = cps.contract_id
-- 'ativo' não existe em contracts_v2; somente 'assinado' é o estado pós-assinatura
WHERE c.status = 'assinado'
  AND cps.status IN ('pendente', 'pago')
  AND cps.due_date IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.metadata->>'contract_payment_schedule_id' = cps.id::text
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Versão
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_add_contract_v2_payments_sync_v1')
ON CONFLICT (version) DO NOTHING;
