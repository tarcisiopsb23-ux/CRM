# Implementation Plan — BotConfigPage refactor (Maestr.IA → replicate C8 Control ChatbotAgentePage)

Refactor `c:\automacoes\CRM\src\pages\maestria\BotConfigPage.tsx` so each channel is a
fully independent configuration (no "Geral" tab, no "override"/inheritance), mirroring the
structure of `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotAgentePage.tsx`.

Repo: `c:\automacoes\CRM`. Stack: Vite + React 18 + TS (path alias `@/* → ./src/*`,
`strictNullChecks: false`, project references `tsconfig.app.json`/`tsconfig.node.json`,
`noEmit`). UI: shadcn/ui (dark theme), lucide-react, sonner, @tanstack/react-query.

---

## Key decisions (grounded in code read during exploration)

1. **`saveChannel` stays a react-query `useMutation`**, not a bare `(channelType, data) => Promise`.
   Rationale: `FlowBuilderPage.tsx` (a second consumer, `c:\automacoes\CRM\src\pages\maestria\FlowBuilderPage.tsx`)
   calls `saveChannel.mutateAsync({ ...(existing ?? {}), channel_type, instructions })` and reads
   `saveChannel.isPending`. The task's "saveChannel(channelType, data)" wording is honored conceptually:
   the mutation's `mutationFn(input: AgencyChannelConfigInput)` upserts one channel, where `input`
   carries `channel_type` + the channel's data. The new BotConfigPage's single Save button calls
   `saveChannel.mutateAsync(...)` once per channel. FlowBuilderPage is left unchanged.
2. **`formality` stays TEXT in the DB** (migration 162 has `formality TEXT`), but the UI uses a
   number 1–5 (matching the reference's 5-step Slider). Coerce on load (`Number(remote.formality) || 3`)
   and on save (`String(cfg.formality)`). No column-type migration — type change is not in the task's
   missing-fields list and would risk existing rows. `strictNullChecks: false` makes the coercion ergonomic.
3. **`SectionCard` uses plain shadcn `<Card>`** (no `card-surface` class). The CRM has no `card-surface`
   utility (grep over `src/**/*.css` found none); the CRM `Card` (`@/components/ui/card`) already
   renders the dark `bg-card` surface. Keep the reference's icon + title + description header layout.
4. **The page does not call `useClientAuth()`**. The hook already resolves `organization_id` internally
   via `useOrganization()` (`c:\automacoes\CRM\src\hooks\useOrganization.ts` → returns
   `profile?.organization_id ?? undefined`). The page uses only the hook's returned `channelConfigs` /
   `saveChannel` / `loading` / `error`, so it needs no direct org id. (No `client_ai_settings` /
   `bot_active` / `bot_mode` concepts here — those are C8 Control tenant concepts, out of scope.)
5. **Banco B sync does NOT apply** (see item 5) — `agency_channel_configs` is not a Banco B table.
6. **No new RPCs** — direct `supabase` client only, per constraints.
7. **`agency_bot_configs` is left untouched** — the new page no longer uses it; nothing is migrated to it.

---

## Reference spec (copied from `ChatbotAgentePage.tsx`)

### The 5 channels (exact)

```
CHANNELS = ["whatsapp", "instagram_dm", "instagram_comment", "facebook_dm", "facebook_comment"]
```

`CHANNEL_LABELS`:
- `whatsapp` → "WhatsApp"
- `instagram_dm` → "Instagram DM"
- `instagram_comment` → "Comentário IG"
- `facebook_dm` → "Facebook DM"
- `facebook_comment` → "Comentário FB"

`CHANNEL_NOTES` (verbatim — used by `buildSystemPromptPreview`):
- `whatsapp` → "Canal: WhatsApp. Seja proativo — antecipe dúvidas e sugira próximos passos."
- `instagram_dm` → "Canal: Instagram Direct. Seja consultivo — qualifique o lead e guie para a conversão."
- `instagram_comment` → "Canal: Comentário Instagram. Seja breve e cordial. Nunca compartilhe dados sensíveis."
- `facebook_dm` → "Canal: Facebook Messenger. Tom amigável e direto."
- `facebook_comment` → "Canal: Comentário Facebook. Seja breve e cordial. Nunca compartilhe dados sensíveis."

### Full per-channel field list (18 fields, exact types from the reference `ChannelConfig`)

```
is_enabled: boolean
agent_name: string
agent_role: string
agent_description: string
tone: string                      // "amigavel" | "profissional" | "descontraido" | "tecnico"
formality: number                 // 1..5 (UI Slider); stored as TEXT in DB
use_emojis: boolean
response_length: string           // "curto" | "medio" | "longo"
objective: string                 // "atendimento" | "qualificacao" | "vendas" | "agendamento" | "suporte" | "personalizado"
instructions: string
behavior_use_knowledge: boolean
behavior_collect_data: boolean
behavior_create_opportunity: boolean
behavior_handoff: boolean
handoff_keywords: string[]
handoff_after_mins: number | ""   // "" disables; stored as INTEGER (null) in DB
respond_outside_hours: boolean
outside_hours_message: string
```

### Per-channel defaults (exact, from reference)

`baseDefault` (applied to every channel first):
```
is_enabled: true
agent_name: "Assistente"
agent_role: "Atendimento ao cliente"
agent_description: ""
tone: "amigavel"
formality: 3
use_emojis: false
response_length: "medio"
objective: "atendimento"
instructions: ""
behavior_use_knowledge: true
behavior_collect_data: true
behavior_create_opportunity: false
behavior_handoff: true
handoff_keywords: []
handoff_after_mins: ""
respond_outside_hours: false
outside_hours_message: ""
```

`dmDefault` (merged onto `baseDefault` for `instagram_dm` and `facebook_dm`):
```
behavior_collect_data: true
behavior_create_opportunity: false
objective: "qualificacao"
```

`commentDefault` (merged onto `baseDefault` for `instagram_comment` and `facebook_comment`):
```
behavior_collect_data: false
behavior_create_opportunity: false
tone: "profissional"
response_length: "curto"
instructions: "Seja reativo — responda apenas o que foi perguntado. Nunca solicite dados pessoais em comentários públicos. Mantenha respostas curtas e cordiais."
```

Resulting per-channel defaults:
- `whatsapp` → `baseDefault` (tone=amigavel, response_length=medio, objective=atendimento, behavior_collect_data=true, behavior_create_opportunity=false)
- `instagram_dm` → `baseDefault` + `dmDefault` (objective=qualificacao)
- `instagram_comment` → `baseDefault` + `commentDefault` (tone=profissional, response_length=curto, behavior_collect_data=false)
- `facebook_dm` → `baseDefault` + `dmDefault` (objective=qualificacao)
- `facebook_comment` → `baseDefault` + `commentDefault` (tone=profissional, response_length=curto, behavior_collect_data=false)

`makeDefaultConfigs()` returns `Record<ChannelType, ChannelConfig>` with the above merges.

### Helpers to copy verbatim from the reference

- `SectionCard({ icon, title, description, children })` — `<Card>` with `CardHeader` containing an
  icon chip (`h-9 w-9 rounded-lg bg-primary/10` + `<Icon className="h-4 w-4 text-primary" />`) and
  `CardTitle` (`text-sm font-semibold`) + optional `CardDescription` (`text-xs mt-0.5`); body in `CardContent`.
- `BehaviorRow({ label, description, checked, onChange })` — `flex items-start justify-between` row,
  left side has label (`text-sm font-medium`) + description (`text-xs text-muted-foreground`), right side
  a `Switch` (`mt-0.5 shrink-0`); `border-b border-border/50 last:border-0`.
- `buildSystemPromptPreview(cfg, channel): string` — copy verbatim (uses `toneLabels`,
  `formalityLabels = ["", "Muito informal", "Informal", "Neutro", "Formal", "Muito formal"]`,
  `lengthLabels`, `objectiveLabels`, and `CHANNEL_NOTES[channel]`).
- `toneLabels`, `lengthLabels`, `objectiveLabels` — copy verbatim.
- Collapsible system-prompt preview: a `<Card>` whose `CardHeader` is a `<button>` toggling
  `previewOpen` (local `useState(false)`), with `ChevronDown`/`ChevronUp`; when open, `CardContent`
  renders `<pre className="whitespace-pre-wrap rounded-md bg-secondary/40 p-4 text-xs ... font-mono ...">`
  with `buildSystemPromptPreview(cfg, channel)`.

---

## Items

- [ ] 1. Create migration `165_agency_channel_configs_add_fields.sql`.
      Add the 3 columns missing from `agency_channel_configs` (migration 162 audit below).
      Idempotent (`ADD COLUMN IF NOT EXISTS`), then record the version in `schema_migrations`.
      File: `c:\automacoes\CRM\migrations\165_agency_channel_configs_add_fields.sql`
      Verify: re-read the file; confirm it contains `ADD COLUMN IF NOT EXISTS behavior_create_opportunity`,
      `respond_outside_hours`, `outside_hours_message`, and the `165_agency_channel_configs_add_fields`
      version insert. (SQL is not executed by the build; apply to a dev Banco A DB manually if available.)
      Exact content:
      ```sql
      -- ============================================================
      -- Migration 165: Add missing fields to agency_channel_configs
      -- Campos para config independente por canal (padrão ChatbotAgentePage).
      -- Idempotente (IF NOT EXISTS). Banco A (tabela da própria agência).
      -- ============================================================

      ALTER TABLE public.agency_channel_configs
        ADD COLUMN IF NOT EXISTS behavior_create_opportunity BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS respond_outside_hours        BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS outside_hours_message       TEXT;

      INSERT INTO public.schema_migrations (version)
      VALUES ('165_agency_channel_configs_add_fields')
      ON CONFLICT (version) DO NOTHING;
      ```

- [ ] 2. Add the 3 new fields to `AgencyChannelConfig` in the hook (additive only — no removals yet).
      This makes the type match the DB after migration 165 and lets the rewritten page's save payload
      type-check. Keep everything else in the hook exactly as-is for now.
      Files: `c:\automacoes\CRM\src\hooks\useMaestriaAgentConfig.ts`
      Changes:
      - In `interface AgencyChannelConfig`, after `behavior_collect_data` add:
        `behavior_create_opportunity: boolean | null;`
      - After `is_enabled` (or near `behavior_handoff`) add:
        `respond_outside_hours: boolean | null;`
        `outside_hours_message: string | null;`
      (`AgencyChannelConfigInput` is `Partial<Omit<AgencyChannelConfig, ...>> & { channel_type }`, so it
      automatically gains the 3 fields — no separate edit needed.)
      Verify: `npx tsc -b` — no errors (BotConfigPage/FlowBuilderPage untouched; addition only).

- [ ] 3. Rewrite `BotConfigPage.tsx` to the independent-per-channel structure (drop Geral + override).
      Model the file on `ChatbotAgentePage.tsx` (single source of truth for layout/helpers/defaults).
      Files: `c:\automacoes\CRM\src\pages\maestria\BotConfigPage.tsx`
      Structure:
      - Imports: `useState`, `useEffect`, `KeyboardEvent` from "react"; `toast` from "sonner";
        lucide icons `Bot, Sparkles, MessageSquare, Target, FileText, CheckSquare, Loader2, Save,
        ChevronDown, ChevronUp, X, Clock, Users`; shadcn `Button, Input, Label, Switch, Textarea,
        Card/CardContent/CardHeader/CardTitle/CardDescription, Select/SelectContent/SelectItem/
        SelectTrigger/SelectValue, Slider, Tabs/TabsList/TabsTrigger/TabsContent` from `@/components/ui/*`;
        `useMaestriaAgentConfig` and `type { ChannelType }` from `@/hooks/useMaestriaAgentConfig`.
        Do NOT import `AgencyBotConfig`, `AgencyBotConfigInput`, or `SettingsSection`. Do NOT use `useClientAuth`.
      - Define locally (copy from the reference): `ChannelConfig` interface (18 fields above), `ChannelType`
        (imported, not redefined), `CHANNELS`, `CHANNEL_LABELS`, `CHANNEL_NOTES`, `baseDefault`,
        `commentDefault`, `dmDefault`, `makeDefaultConfigs()`, `toneLabels`, `formalityLabels`,
        `lengthLabels`, `objectiveLabels`, `SectionCard`, `BehaviorRow`, `buildSystemPromptPreview`,
        and the `ChannelTab` component (the per-channel form).
      - `ChannelTab({ channel, cfg, onChange })`: copy the reference's `ChannelTab` verbatim, including
        the `is_enabled` toggle Card, the `SectionCard`s (Identidade, Personalidade with tone/formality
        Slider 1–5/response_length/use_emojis, Objetivo, Instruções, Comportamentos with 4 `BehaviorRow`s,
        Handoff section shown only when `cfg.behavior_handoff` with keyword chips + `handoff_after_mins`,
        Fora do horário section, and the collapsible "Preview do System Prompt" Card). Keep the reference's
        `addKeyword`/`removeKeyword`/`handleKeywordKeyDown` and the `__inherit__`-free selects (every
        select always has a concrete value — no "herdar do Geral" option anywhere).
      - `BotConfigPage()` (default/named export `BotConfigPage` — keep the exact export name so routing
        is unaffected):
        - `const { channelConfigs, saveChannel, loading } = useMaestriaAgentConfig();`
        - `const [configs, setConfigs] = useState<Record<ChannelType, ChannelConfig>>(makeDefaultConfigs);`
        - `const [activeTab, setActiveTab] = useState<ChannelType>("whatsapp");`
        - `const [loaded, setLoaded] = useState(false);`
        - Load effect: when `channelConfigs` arrives, merge each remote row onto its channel's default:
          ```
          const defaults = makeDefaultConfigs();
          const byType = new Map(channelConfigs.map(c => [c.channel_type, c]));
          setConfigs(prev => {
            const next = { ...prev };
            for (const ch of CHANNELS) {
              const r = byType.get(ch);
              if (!r) continue;
              next[ch] = {
                ...defaults[ch],
                is_enabled:                 r.is_enabled ?? defaults[ch].is_enabled,
                agent_name:                 r.agent_name ?? "",
                agent_role:                 r.agent_role ?? "",
                agent_description:          r.agent_description ?? "",
                tone:                       r.tone ?? defaults[ch].tone,
                formality:                  Number(r.formality) || defaults[ch].formality,  // TEXT -> number
                use_emojis:                 r.use_emojis ?? defaults[ch].use_emojis,
                response_length:            r.response_length ?? defaults[ch].response_length,
                objective:                  r.objective ?? defaults[ch].objective,
                instructions:               r.instructions ?? "",
                behavior_use_knowledge:     r.behavior_use_knowledge ?? defaults[ch].behavior_use_knowledge,
                behavior_collect_data:      r.behavior_collect_data ?? defaults[ch].behavior_collect_data,
                behavior_create_opportunity:r.behavior_create_opportunity ?? defaults[ch].behavior_create_opportunity,
                behavior_handoff:           r.behavior_handoff ?? defaults[ch].behavior_handoff,
                handoff_keywords:           r.handoff_keywords ?? [],
                handoff_after_mins:          r.handoff_after_mins != null ? Number(r.handoff_after_mins) : "",
                respond_outside_hours:      r.respond_outside_hours ?? defaults[ch].respond_outside_hours,
                outside_hours_message:      r.outside_hours_message ?? "",
              };
            }
            return next;
          });
          setLoaded(true);
          ```
          (Guard with `if (loading) return;` / run once data is present; do not clobber local edits on
          every render — merge only when `channelConfigs` first loads, matching the reference's
          `loaded` flag pattern.)
        - `patchChannel(ch, patch)`: `setConfigs(prev => ({ ...prev, [ch]: { ...prev[ch], ...patch } }))`.
        - `handleSave()` (single Save button, saves all 5 channels in parallel via the hook's mutation):
          ```
          const results = await Promise.all(CHANNELS.map(ch =>
            saveChannel.mutateAsync({
              channel_type:                ch,
              is_enabled:                  configs[ch].is_enabled,
              agent_name:                  configs[ch].agent_name,
              agent_role:                  configs[ch].agent_role,
              agent_description:           configs[ch].agent_description || null,
              tone:                        configs[ch].tone,
              formality:                   String(configs[ch].formality),   // number -> TEXT
              use_emojis:                   configs[ch].use_emojis,
              response_length:             configs[ch].response_length,
              objective:                   configs[ch].objective,
              instructions:                configs[ch].instructions || null,
              behavior_use_knowledge:      configs[ch].behavior_use_knowledge,
              behavior_collect_data:       configs[ch].behavior_collect_data,
              behavior_create_opportunity: configs[ch].behavior_create_opportunity,
              behavior_handoff:            configs[ch].behavior_handoff,
              handoff_keywords:            configs[ch].handoff_keywords,
              handoff_after_mins:          configs[ch].handoff_after_mins === "" ? null : Number(configs[ch].handoff_after_mins),
              respond_outside_hours:       configs[ch].respond_outside_hours,
              outside_hours_message:       configs[ch].outside_hours_message || null,
            })
          ));
          const err = results.find(r => r.error)?.error;  // mutateAsync throws on error, so also wrap try/catch
          ```
          Wrap in try/catch: `toast.success("Configurações salvas com sucesso!")` / `toast.error(...)`.
        - Render: a header (`<h2>` "Configurações do Bot" + `<p>` "Configure como seu assistente se
          comporta em cada canal." — no mention of "Geral"/"override"/"herda"); a `<Tabs value={activeTab}
          onValueChange={v => setActiveTab(v as ChannelType)}>` with a 5-column `TabsList`
          (`grid w-full grid-cols-5`) and one `TabsContent` per channel rendering
          `<ChannelTab channel={ch} cfg={configs[ch]} onChange={patch => patchChannel(ch, patch)} />`;
          a footer Save button ("Salvar configurações") bound to `handleSave`, disabled while
          `saveChannel.isPending || !loaded`, with `Loader2`/`Save` icons. No "Geral" tab.
      Verify: `npx tsc -b` — no errors in `BotConfigPage.tsx` (hook still exports `config`/`save` until
      item 4, but the page no longer references them).

- [ ] 4. Simplify `useMaestriaAgentConfig.ts` to the final surface.
      Remove the base-config concepts now that the page no longer uses them. Keep only what both
      consumers (`BotConfigPage`, `FlowBuilderPage`) need.
      Files: `c:\automacoes\CRM\src\hooks\useMaestriaAgentConfig.ts`
      Changes:
      - Delete `interface AgencyBotConfig` and `type AgencyBotConfigInput`.
      - Delete the `configQuery` (`agency_bot_configs` select) and the `save` mutation, and the
        `organizationId`/`config`/`fetchChannelConfig` returns.
      - Keep: `AgentTone`, `AgentResponseLength`, `AgentObjective`, `ChannelType`, `AgencyChannelConfig`
        (with the 3 new fields from item 2), `AgencyChannelConfigInput`.
      - Keep `channelConfigsQuery` exactly:
        ```ts
        const channelConfigsQuery = useQuery<AgencyChannelConfig[]>({
          queryKey: ['agency_channel_configs', organizationId],
          queryFn: async () => {
            const { data, error } = await supabase
              .from('agency_channel_configs')
              .select('*')
              .eq('organization_id', organizationId!);
            if (error) throw error;
            return (data as AgencyChannelConfig[]) ?? [];
          },
          enabled: !!organizationId,
          staleTime: 30_000,
        });
        ```
      - Keep `saveChannel` as a `useMutation` exactly:
        ```ts
        const saveChannel = useMutation({
          mutationFn: async (input: AgencyChannelConfigInput) => {
            if (!organizationId) throw new Error('organization_id obrigatório');
            const { error } = await supabase
              .from('agency_channel_configs')
              .upsert(
                { ...input, organization_id: organizationId },
                { onConflict: 'organization_id,channel_type' }
              );
            if (error) throw error;
          },
          onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['agency_channel_configs', organizationId] });
          },
        });
        ```
      - Return only: `{ channelConfigs, saveChannel, loading, error }` where
        `channelConfigs = channelConfigsQuery.data ?? []`,
        `loading = channelConfigsQuery.isLoading`,
        `error = channelConfigsQuery.error ?? null`.
      Verify: `npx tsc -b` — no errors. Confirms `FlowBuilderPage.tsx` still type-checks (it uses
      `{ channelConfigs, loading: isLoading, saveChannel }` + `saveChannel.mutateAsync`/`.isPending` +
      `type ChannelType`, all still present) and `BotConfigPage.tsx` still type-checks (uses
      `{ channelConfigs, saveChannel, loading }`).

- [ ] 5. Banco B sync — determine and record (no code change).
      Determination: grep `agency_channel_configs` in `c:\automacoes\CRM\migrations\bank_b_full_schema.sql`
      returned **no matches**. Per the `bank-b-schema-sync` rule, `agency_channel_configs` is a Banco A
      (shared agency) table, not a Banco B (per-client) table, so `bank_b_full_schema.sql`, the inline
      `BANK_B_FULL_SCHEMA` in `provision-client-db/index.ts`, and the `schema_migrations` Banco B version
      do NOT need updating for this task. (Migration 165 touches only Banco A.)
      Files: none.
      Verify: none (documented determination; nothing to build).

- [ ] 6. Build + typecheck; confirm zero new TypeScript errors; then commit.
      Files: all touched.
      Verify:
      - Run `npx tsc -b` (project-reference build, `noEmit`) — must complete with no errors referencing
        `src/pages/maestria/BotConfigPage.tsx`, `src/hooks/useMaestriaAgentConfig.ts`, or
        `src/pages/maestria/FlowBuilderPage.tsx`. (If pre-existing errors exist elsewhere, they must not
        increase; "zero new TypeScript errors" = no errors introduced by this refactor in the touched
        files, and the overall error count does not grow.)
      - Run `npm run build` (`vite build`) — must exit 0.
      - Then create a commit (stage only the files actually changed:
        `migrations/165_agency_channel_configs_add_fields.sql`,
        `src/hooks/useMaestriaAgentConfig.ts`, `src/pages/maestria/BotConfigPage.tsx`) with a message like:
        `refactor(maestria): canais independentes no BotConfigPage (sem aba Geral/override)`.
        Do not push.

---

## Migration 162 column audit (agency_channel_configs)

Reference field → present in migration 162 `agency_channel_configs`?

| Field | Present? | Notes |
|---|---|---|
| is_enabled | ✓ | BOOLEAN DEFAULT true |
| agent_name | ✓ | TEXT |
| agent_role | ✓ | TEXT |
| agent_description | ✓ | TEXT (already exists — no migration needed) |
| tone | ✓ | TEXT |
| formality | ✓ | TEXT (UI uses number 1–5; coerce, no type change) |
| use_emojis | ✓ | BOOLEAN |
| response_length | ✓ | TEXT |
| objective | ✓ | TEXT |
| instructions | ✓ | TEXT |
| behavior_use_knowledge | ✓ | BOOLEAN |
| behavior_collect_data | ✓ | BOOLEAN |
| behavior_create_opportunity | ✗ | **add in migration 165** |
| behavior_handoff | ✓ | BOOLEAN |
| handoff_keywords | ✓ | TEXT[] |
| handoff_after_mins | ✓ | INTEGER |
| respond_outside_hours | ✗ | **add in migration 165** |
| outside_hours_message | ✗ | **add in migration 165** |

Conclusion: 3 columns missing → migration 165 (item 1) adds exactly those 3. `agent_description` is
already present. `agency_bot_configs` is intentionally NOT altered (out of scope; new page doesn't use it).

---

## Verification commands summary

- Typecheck: `npx tsc -b`  (alias: `node ./node_modules/typescript/bin/tsc -b`)
- Build: `npm run build`
- "Zero new TypeScript errors" = `npx tsc -b` reports no errors in the three touched files and the
  total error count does not increase vs. the pre-change baseline; `npm run build` exits 0.
