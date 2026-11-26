# Implementation Plan — Instagram Comment History

## Design decisions

**Migration numbers**
- C8 Control: `171_client_post_comments.sql` — next available after 170.
- CRM mirror: `173_client_post_comments.sql` — CRM already has 171 (chatbot_flows) and 172 (chatbot_flows_rpc), so the next available slot is 173. The task brief said 171 for CRM, but that number is taken; 173 is the correct number to avoid a collision.

**`client_post_comments` is Banco A only**
The table references `client_channel_contacts` and `meta_connections`, both of which exist only in Banco A (the shared agency/C8 Control database). It does NOT go into any Banco B (per-client) database, so `bank_b_full_schema.sql` and `provision-client-db/index.ts` do NOT need to be updated.

**Collapsible component**
`src/components/ui/collapsible.tsx` already exports `Collapsible`, `CollapsibleTrigger`, and `CollapsibleContent` from `@radix-ui/react-collapsible`. Use these — no new dependency needed.

**RPC `get_contact_comments`**
Returns rows from `client_post_comments` for a given `contact_id` + `client_id`, ordered by `commented_at DESC`, limit 50. Same SECURITY DEFINER + GRANT pattern as migrations 169–170.

**TypeScript strictness**
`tsconfig.app.json` has `strict: false`, `noImplicitAny: false`. No strict-mode gotchas. Use explicit types for the new interface but don't worry about implicit any fallbacks.

---

## Plan

- [ ] 1. Create Banco A migration `171_client_post_comments.sql` in C8 Control.

      Creates table `client_post_comments` (Banco A only) and RPC `get_contact_comments`.

      **Table DDL:**
      ```sql
      CREATE TABLE IF NOT EXISTS public.client_post_comments (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        client_id        UUID        NOT NULL,
        contact_id       UUID        REFERENCES public.client_channel_contacts(id) ON DELETE SET NULL,
        meta_connection_id UUID      REFERENCES public.meta_connections(id) ON DELETE SET NULL,
        channel          TEXT        NOT NULL CHECK (channel IN ('instagram', 'facebook')),
        external_comment_id TEXT     NOT NULL,
        post_id          TEXT        NOT NULL,
        post_url         TEXT,
        comment_text     TEXT,
        sender_id        TEXT,
        sender_username  TEXT,
        commented_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        metadata         JSONB       NOT NULL DEFAULT '{}',
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_client_post_comments_external
        ON public.client_post_comments (client_id, external_comment_id);
      CREATE INDEX IF NOT EXISTS idx_client_post_comments_contact
        ON public.client_post_comments (contact_id, commented_at DESC);
      CREATE INDEX IF NOT EXISTS idx_client_post_comments_client_created
        ON public.client_post_comments (client_id, commented_at DESC);
      ```

      **RPC DDL:**
      ```sql
      CREATE OR REPLACE FUNCTION public.get_contact_comments(
        p_contact_id UUID,
        p_client_id  UUID,
        p_limit      INT DEFAULT 50,
        p_offset     INT DEFAULT 0
      )
      RETURNS SETOF public.client_post_comments
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
      BEGIN
        RETURN QUERY
          SELECT * FROM public.client_post_comments
          WHERE contact_id = p_contact_id
            AND client_id  = p_client_id
          ORDER BY commented_at DESC
          LIMIT p_limit OFFSET p_offset;
      END; $$;
      GRANT EXECUTE ON FUNCTION public.get_contact_comments(UUID, UUID, INT, INT)
        TO authenticated, anon, service_role;
      ```

      **Version marker:**
      ```sql
      INSERT INTO public.schema_migrations (version)
      VALUES ('171_client_post_comments')
      ON CONFLICT (version) DO NOTHING;
      ```

      **Full file structure** follows migration 170 style: header comment block, DDL, RPC, GRANT, version marker.

      Files: `c:\automacoes\C8 Control\migrations\171_client_post_comments.sql`

      Verify: File exists and contains no syntax errors — open in an editor or run a `psql --dry-run`-equivalent review. The build step (TypeScript) is unaffected by this file; no compile step needed.

---

- [ ] 2. Mirror the migration to CRM as `173_client_post_comments.sql`.

      Copy the same SQL verbatim to the CRM repo. CRM 171 and 172 are taken (chatbot_flows), so this must be numbered 173. The content is identical to step 1.

      Files: `c:\automacoes\CRM\migrations\173_client_post_comments.sql`

      Verify: File exists and matches `c:\automacoes\C8 Control\migrations\171_client_post_comments.sql` in content (different only in the header comment referencing the CRM numbering, if desired).

---

- [ ] 3. Add the `ContactComment` interface and state/loader to `ContactSheet` in `OmnichannelInboxPage.tsx`.

      **New interface** (add near the existing `OmniContact`, `OmniIdentity` interfaces around line 365):
      ```typescript
      interface ContactComment {
        id: string;
        channel: string;
        post_id: string;
        post_url: string | null;
        comment_text: string | null;
        sender_username: string | null;
        commented_at: string;
        external_comment_id: string;
      }
      ```

      **New state variables** inside `ContactSheet` function (add after the existing `igMeta` state around line 395):
      ```typescript
      const [comments, setComments]               = useState<ContactComment[]>([]);
      const [commentsLoading, setCommentsLoading] = useState(false);
      const [commentsOpen, setCommentsOpen]       = useState(false);
      ```

      **New loader** `loadComments` using the `get_contact_comments` RPC (add after the `loadContact` callback):
      ```typescript
      const loadComments = useCallback(async () => {
        if (!contactId || !clientId) return;
        setCommentsLoading(true);
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data, error } = await (supabase.rpc as any)('get_contact_comments', {
            p_contact_id: contactId,
            p_client_id:  clientId,
            p_limit:      50,
            p_offset:     0,
          });
          if (error) throw error;
          setComments((data ?? []) as ContactComment[]);
        } catch (err) {
          console.error('[ContactSheet] loadComments error:', err);
        } finally {
          setCommentsLoading(false);
        }
      }, [contactId, clientId]);
      ```

      **Trigger loader** when `commentsOpen` changes to `true` — add inside the existing `useEffect` that calls `loadContact()` on `open`:
      ```typescript
      // Reset comments when sheet closes
      useEffect(() => {
        if (!open) {
          setComments([]);
          setCommentsOpen(false);
        }
      }, [open]);
      ```
      And trigger load on open:
      ```typescript
      useEffect(() => {
        if (commentsOpen) loadComments();
      }, [commentsOpen, loadComments]);
      ```

      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`

      Verify: `cd "c:\automacoes\C8 Control" && npx tsc --noEmit` — zero new type errors.

---

- [ ] 4. Add the new imports needed for the Collapsible section and MessageSquare icon.

      At the top of `OmnichannelInboxPage.tsx`, add to the existing lucide-react import:
      - `MessageSquare` (for the comments section header icon)
      - `ChevronDown` (for the collapsible trigger indicator)

      Add a new shadcn/ui import block for the collapsible:
      ```typescript
      import {
        Collapsible,
        CollapsibleTrigger,
        CollapsibleContent,
      } from "@/components/ui/collapsible";
      ```

      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`

      Verify: `npx tsc --noEmit` — no missing module errors.

---

- [ ] 5. Add the "Comentários" collapsible section JSX to `ContactSheet`.

      Insert a new `<section>` as the last section inside the `<div className="flex-1 overflow-y-auto p-4 space-y-6">` block in `ContactSheet`, after Seção 5 (Unificar cadastros), before the closing `</div>`:

      ```tsx
      {/* ── Seção 6: Comentários ─────────────────────────────────── */}
      <section className="space-y-2">
        <Collapsible open={commentsOpen} onOpenChange={(v) => setCommentsOpen(v)}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" />
                Comentários
              </span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform duration-200",
                  commentsOpen ? "rotate-180" : ""
                )}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2 space-y-2">
            {commentsLoading ? (
              <div className="flex justify-center py-4">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              </div>
            ) : comments.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                Nenhum comentário registrado
              </p>
            ) : (
              comments.map((c) => (
                <div
                  key={c.id}
                  className="rounded-md border border-border bg-muted/30 px-3 py-2 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium text-foreground truncate">
                      @{c.sender_username ?? "desconhecido"}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {formatMsgTimestamp(c.commented_at)}
                    </span>
                  </div>
                  {c.comment_text && (
                    <p className="text-xs text-foreground break-words">{c.comment_text}</p>
                  )}
                  {c.post_url && (
                    <a
                      href={c.post_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] text-primary hover:opacity-80 transition-opacity"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Ver publicação
                    </a>
                  )}
                  <ChannelBadge channel={c.channel} small />
                </div>
              ))
            )}
          </CollapsibleContent>
        </Collapsible>
      </section>
      ```

      Note: `ExternalLink` is already imported in the file. `formatMsgTimestamp` and `ChannelBadge` are already defined in scope. No new helpers needed.

      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`

      Verify: `cd "c:\automacoes\C8 Control" && npx tsc --noEmit` — zero errors. Then open the app and verify the ContactSheet renders the collapsible "Comentários" section at the bottom without breaking existing sections.

---

## Summary of files to create / modify

| Action | File |
|--------|------|
| CREATE | `c:\automacoes\C8 Control\migrations\171_client_post_comments.sql` |
| CREATE | `c:\automacoes\CRM\migrations\173_client_post_comments.sql` |
| MODIFY | `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx` |

## Files NOT touched (bank_b rule compliance)

`client_post_comments` is a Banco A table (references `client_channel_contacts` and `meta_connections`, both Banco A). No changes needed to:
- `c:\automacoes\CRM\migrations\bank_b_full_schema.sql`
- `supabase/functions/provision-client-db/index.ts`

## TypeScript gotchas

- `supabase.rpc` is called with `(supabase.rpc as any)(...)` to avoid generated-types mismatch — consistent with existing pattern in the file (see `merge_omni_contacts` call at line ~598).
- `strict: false` in tsconfig means no need to guard every nullable access, but be explicit on the `ContactComment` interface to keep the JSX readable.
- The `Collapsible` open/close is controlled state (`open={commentsOpen} onOpenChange={...}`), which is the correct Radix pattern when you also need to trigger a data load on open.
