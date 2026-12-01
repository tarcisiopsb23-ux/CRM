# Review — Reestruturação do menu sidebar e Audiência Demográfica (passe 2)

Escopo: commit `d1e9f81` ("fix(sidebar): address review findings F1/F2/F3"), verificado contra os três blockers do passe anterior.

Arquivos lidos: `PublicDashboardSidebar.tsx`, `App.tsx`, `PerformancePage.tsx`, `PerformanceOrganicoPage.tsx`, `src/hooks/useOrganicInsights.ts`, `src/components/performance/DemographicsSection.tsx`.

---

## Verificação dos blockers anteriores

### F1 — "Dashboard" fora de qualquer grupo ✅ Resolvido
- `RESULTADOS_NAV` agora contém apenas 3 itens: Performance Anúncios → Performance Orgânico → Atendimento.
- Um `SidebarGroup` standalone (sem accordion, sem rótulo) renderiza o item Dashboard imediatamente antes do `AccordionGroup "Resultados"`. O `isActive("")` para `/${slug}` está correto.

### F2 — Item "Contatos" (mensagens/contatos) sem rota ✅ Resolvido
- O diff remove `{ title: "Contatos", url: "mensagens/contatos" }` de `MENSAGENS_NAV`. O array atual tem apenas Caixa de Entrada, Histórico e Templates WhatsApp, todos com rotas registradas em `App.tsx`.

### F3 — PerformanceOrganicoPage sem dados do banco ✅ Resolvido
- `src/hooks/useOrganicInsights.ts` criado: consulta `organic_insights` (Banco A) via `supabase.from("organic_insights")` + React Query, retorna `daily`, `totals` e `hasData`.
- `src/components/performance/DemographicsSection.tsx` criado como componente compartilhado; reutiliza `useCampaignDemographics` — não há código demográfico duplicado inline em nenhuma das duas páginas.
- `PerformanceOrganicoPage` importa e consume `useOrganicInsights` e `DemographicsSection`. As métricas, o gráfico de evolução diária e os indicadores de negócio exibem valores reais (ou "—" quando vazio). A seção de Audiência Demográfica ao final é o componente compartilhado, gateada por `demographics_enabled`. O card "Top Publicações" permanece como placeholder "Em breve" — aceitável porque métricas por publicação ainda não existem na tabela `organic_insights`.

---

## Demais critérios

- Ordem do grupo Resultados: Performance Anúncios → Performance Orgânico → Atendimento — correto.
- Nenhuma rota existente removida (`App.tsx` preserva todas as rotas anteriores; rota `performance-organico` registrada).
- Nenhuma lógica de dados de páginas existentes alterada.
- Padrão visual e de código seguido: `useOrganicInsights` segue o mesmo padrão de `useHubPerformance`/`useCampaignDemographics`; layout da página replica o de `PerformancePage`.
- `DemographicsSection` é declarado em um único arquivo e importado em ambas as páginas — sem duplicação.

---

## Veredicto

**APPROVED** — todos os três blockers do passe anterior foram corrigidos. Nenhum novo blocker identificado.
