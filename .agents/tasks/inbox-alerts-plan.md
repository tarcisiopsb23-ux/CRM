# Implementation Plan — Inbox Alerts & Profile

> Written by the planning step. The coding agent follows this verbatim.
> Absolute repo root: `c:\automacoes\C8 Control`

---

## Verified facts (from codebase reading)

| Fact | Confirmed |
|------|-----------|
| `InboxFolder` type defined in `OmnichannelInboxPage.tsx` | ✅ |
| `folderToInboxFilters` currently passes `assignedToMe: true` for `'minhas'` | ✅ — must be removed |
| `LeftColumnProps` currently has `unassignedCount: number` (single field) | ✅ — must be replaced by `folderCounts` |
| `waitingCount` in hook counts `status === 'waiting_human'` (all, not unassigned only) | ✅ — badge query must be explicit |
| `myAgentId` state lives in `OmnichannelInboxPage` | ✅ |
| `PublicDashboardHeader` receives NO props from `PublicDashboardLayout` — it calls `useClientAuth()` itself | ✅ |
| `auth?.user?.full_name`, `auth?.user?.email`, `auth?.user?.avatar_url`, `auth?.user?.id` available | ✅ via `DynamicUser` |
| `auth?.id` = clientId, `auth?.name` = client/company display name | ✅ |
| No Supabase storage usage exists yet in the project | ✅ |
| `import { supabase } from '@/lib/supabase'` is the correct import | ✅ |

---

## Implementation order (dependency-first)

- [ ] 1. **Fix `folderToInboxFilters` + add `filteredConversations` useMemo**  
      **What:** In `OmnichannelInboxPage.tsx`, change `folderToInboxFilters('minhas')` to return `{ status: 'human_active' }` only (remove `assignedToMe: true`). Add a `filteredConversations` useMemo that, when `localFolder === 'minhas'`, filters `conversations` to `assigned_agent_id === myAgentId`. Pass `filteredConversations` to `LeftColumn` instead of `conversations`.  
      **Files:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`  
      **Verify:** Dev server shows no TypeScript errors in the file; opening Minhas Conversas shows only conversations assigned to the current agent.

- [ ] 2. **Replace `unassignedCount` with `folderCounts` in `LeftColumn`**  
      **What:** Change `LeftColumnProps` to accept `folderCounts: Record<InboxFolder, number>` and remove `unassignedCount`. In `LeftColumn`, drive the `orderedFolders` logic from `folderCounts.nao_atribuidas > 0` and show badges on **all** folders where `folderCounts[key] > 0`. Update the call site in `OmnichannelInboxPage` to pass `folderCounts` (initially all zeros while counts load).  
      **Files:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`  
      **Verify:** TypeScript compiles without errors; each folder chip shows a badge when count > 0.

- [ ] 3. **Add `folderCounts` useEffect with 5 parallel COUNT queries**  
      **What:** Add `const [folderCounts, setFolderCounts] = useState<Record<InboxFolder, number>>(...)` (zero-initialized for all 6 keys). Add a `useEffect` that, when `auth?.id` and `myAgentId` are both truthy, fires 5 `supabase.from('client_channel_conversations').select('id', { count: 'exact', head: true })` queries in parallel (via `Promise.all`), one per folder below, then calls `setFolderCounts`:

      | Folder | Query conditions |
      |--------|-----------------|
      | `minhas` | `.eq('client_id', clientId).eq('status', 'human_active').eq('assigned_agent_id', myAgentId)` |
      | `nao_atribuidas` | `.eq('client_id', clientId).eq('status', 'waiting_human').is('assigned_agent_id', null)` |
      | `urgentes` | `.eq('client_id', clientId).in('channel_type', ['instagram_comment','facebook_comment']).not('status', 'in', '("resolved","closed")')` |
      | `bot_ativo` | `.eq('client_id', clientId).eq('bot_active', true).not('status', 'in', '("resolved","closed")')` |
      | `inbox_geral` | `.eq('client_id', clientId).not('status', 'in', '("resolved","closed")')` |
      | `finalizadas` | (omit — no badge for finalizadas) |

      Use `data?.count ?? 0` from each result.  
      **Files:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`  
      **Verify:** Badge numbers appear on folder chips and reflect actual DB data.

- [ ] 4. **Create `src/hooks/useNotificationAlerts.ts`**  
      **What:** New file. Export two interfaces and the hook:

      ```ts
      export interface NotificationAlert {
        id: string;          // message id
        conversationId: string;
        contactName: string | null;
        preview: string;
        timestamp: string;   // ISO
        read: boolean;
      }

      export interface AppAlert {
        id: string;
        title: string;
        message: string;
        timestamp: string;
        read: boolean;
      }

      interface UseNotificationAlertsOptions {
        conversationIds: string[];
        clientId: string | null;
      }

      export function useNotificationAlerts(opts: UseNotificationAlertsOptions): {
        alerts: NotificationAlert[];
        unreadAlerts: number;
        clearAlerts: () => void;
        markAllRead: () => void;
        soundEnabled: boolean;
        setSoundEnabled: (v: boolean) => void;
      }
      ```

      Implementation details:
      - `soundEnabled` initializes from `localStorage.getItem('notification_sound_enabled') !== 'false'` (default true).
      - `setSoundEnabled` writes to `localStorage.setItem('notification_sound_enabled', String(v))`.
      - `useEffect` subscribes to Supabase Realtime `postgres_changes INSERT` on `client_channel_messages` with filter `conversation_id=in.(${conversationIds.join(',')})`. Guard: if `conversationIds.length === 0` skip. Re-subscribe when `JSON.stringify(conversationIds)` changes.
      - On INSERT payload: only act when `payload.new.direction === 'inbound'`. Build a `NotificationAlert` from the payload, prepend to `alerts` state (keep max 50), increment `unreadAlerts`.
      - Play sound via `AudioContext`: create oscillator at 440 Hz, duration 200ms, only when `soundEnabled`.
      - Channel name: `notification-alerts-${clientId ?? 'anon'}`.
      - `clearAlerts`: sets `alerts = []`, `unreadAlerts = 0`.
      - `markAllRead`: marks all `alerts` with `read: true`, sets `unreadAlerts = 0`.
      - Return cleanup: `supabase.removeChannel(channel)`.  
      **Files:** `src/hooks/useNotificationAlerts.ts`  
      **Verify:** `npx tsc --noEmit -p tsconfig.app.json` passes for this file.

- [ ] 5. **Add message alert icon + general alerts icon to `PublicDashboardHeader`**  
      **What:** In `PublicDashboardHeader.tsx`:

      1. Add local state to fetch agent's active conversation IDs:
         ```ts
         const [myAgentId, setMyAgentId] = useState<string | null>(null);
         const [agentConvIds, setAgentConvIds] = useState<string[]>([]);
         ```
         Add `useEffect` that runs when `auth?.user?.id && auth?.id` are truthy: calls `supabase.rpc('ensure_client_agent', { ... })` using the same pattern as `OmnichannelInboxPage` to get `myAgentId`, then queries `client_channel_conversations` with `.eq('assigned_agent_id', myAgentId).eq('status', 'human_active').eq('client_id', auth.id).select('id')` to build `agentConvIds`.

      2. Call `useNotificationAlerts({ conversationIds: agentConvIds, clientId: auth?.id ?? null })`.

      3. Import `Bell`, `Popover`, `PopoverContent`, `PopoverTrigger` (from `@/components/ui/popover`). Add `useEffect`, `useState` imports if missing.

      4. Before the profile `DropdownMenu`, add:
         ```tsx
         {/* Message alerts */}
         <Popover>
           <PopoverTrigger asChild>
             <button className="relative h-9 w-9 flex items-center justify-center rounded-full border border-border bg-secondary/40 hover:bg-secondary transition-colors">
               <Bell className="h-4 w-4 text-muted-foreground" />
               {unreadAlerts > 0 && (
                 <span className="absolute -top-0.5 -right-0.5 h-4 min-w-[16px] px-0.5 rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center">
                   {unreadAlerts > 9 ? "9+" : unreadAlerts}
                 </span>
               )}
             </button>
           </PopoverTrigger>
           <PopoverContent align="end" className="w-80 p-0">
             <div className="flex items-center justify-between px-3 py-2 border-b border-border">
               <span className="text-xs font-semibold">Alertas de mensagens</span>
               <button onClick={clearAlerts} className="text-[10px] text-muted-foreground hover:text-foreground">Limpar</button>
             </div>
             <div className="max-h-72 overflow-y-auto divide-y divide-border">
               {alerts.slice(0, 10).map(a => (
                 <div key={a.id} className="px-3 py-2 space-y-0.5">
                   <p className="text-xs font-medium truncate">{a.contactName ?? 'Contato desconhecido'}</p>
                   <p className="text-[11px] text-muted-foreground truncate">{a.preview}</p>
                   <p className="text-[10px] text-muted-foreground/60">{/* format timestamp */}</p>
                 </div>
               ))}
               {alerts.length === 0 && (
                 <p className="px-3 py-4 text-xs text-muted-foreground text-center">Nenhuma mensagem nova</p>
               )}
             </div>
           </PopoverContent>
         </Popover>

         {/* General app alerts — prepared for future use */}
         <button className="relative h-9 w-9 flex items-center justify-center rounded-full border border-border bg-secondary/40 hover:bg-secondary transition-colors" title="Alertas da aplicação">
           <Bell className="h-4 w-4 text-muted-foreground" />
         </button>
         ```

      **Files:** `src/pages/public-dashboard/PublicDashboardHeader.tsx`  
      **Verify:** `npx tsc --noEmit -p tsconfig.app.json` passes; two alert icons appear in the header; bell badge shows red count on new inbound messages.

- [ ] 6. **Add `ProfileDialog` and expand profile menu**  
      **What:** In `PublicDashboardHeader.tsx`, add a `ProfileDialog` component (in the same file):

      ```tsx
      function ProfileDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
        const { auth } = useClientAuth();
        const userId = auth?.user?.id ?? null;
        const clientId = auth?.id ?? null;

        const [displayName, setDisplayName] = useState(auth?.user?.full_name ?? auth?.name ?? "");
        const [avatarUrl, setAvatarUrl] = useState<string | null>(
          auth?.user?.avatar_url ??
          (userId ? localStorage.getItem(`user_avatar_url_${userId}`) : null)
        );
        const [soundEnabled, setSoundEnabledLocal] = useState(
          localStorage.getItem('notification_sound_enabled') !== 'false'
        );
        const [saving, setSaving] = useState(false);
        const fileRef = useRef<HTMLInputElement>(null);

        const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (!file || !userId || !clientId) return;
          try {
            const path = `client-avatars/${clientId}/${userId}`;
            const { data, error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
            if (error) throw error;
            const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(data.path);
            setAvatarUrl(publicUrl);
            if (userId) localStorage.setItem(`user_avatar_url_${userId}`, publicUrl);
          } catch {
            // fallback: store blob URL in localStorage only
            const url = URL.createObjectURL(file);
            setAvatarUrl(url);
            if (userId) localStorage.setItem(`user_avatar_url_${userId}`, url);
          }
        };

        const handleSave = async () => {
          if (!userId) return;
          setSaving(true);
          try {
            // Try client_users first, then crm_users, then localStorage only
            const { error: e1 } = await supabase
              .from('client_users')
              .update({ full_name: displayName })
              .eq('id', userId);
            if (e1) {
              const { error: e2 } = await supabase
                .from('crm_users')
                .update({ full_name: displayName })
                .eq('id', userId);
              if (e2) {
                localStorage.setItem(`user_display_name_${userId}`, displayName);
              }
            }
            localStorage.setItem('notification_sound_enabled', String(soundEnabled));
            toast.success('Perfil atualizado');
            onOpenChange(false);
          } finally {
            setSaving(false);
          }
        };

        // ... render: avatar preview, file input, name input, sound toggle, save button
      }
      ```

      In the avatar button at the top bar, prefer `avatarUrl` from state/localStorage over initials:
      ```tsx
      {avatarPreview ? (
        <img src={avatarPreview} className="h-9 w-9 rounded-full object-cover" alt="Avatar" />
      ) : (
        <span>{auth?.user?.full_name?.charAt(0)?.toUpperCase() ?? auth?.name?.charAt(0)?.toUpperCase() ?? "?"}</span>
      )}
      ```

      Add `avatarPreview` local state to the header that reads `localStorage.getItem('user_avatar_url_${auth?.user?.id}')` on mount.

      In the DropdownMenu, replace the existing profile `DropdownMenuItem` section with:
      ```tsx
      <DropdownMenuItem className="gap-2 cursor-pointer py-3" onClick={() => setShowProfileDialog(true)}>
        <User className="h-4 w-4 text-primary shrink-0" />
        <span className="text-sm font-medium">Editar Perfil</span>
      </DropdownMenuItem>
      ```

      Add `showProfileDialog` state and `<ProfileDialog open={showProfileDialog} onOpenChange={setShowProfileDialog} />`.  
      **Files:** `src/pages/public-dashboard/PublicDashboardHeader.tsx`  
      **Verify:** "Editar Perfil" appears in profile dropdown; dialog opens with name field pre-filled; sound toggle persists to localStorage.

- [ ] 7. **TypeScript check — fix all errors in modified files**  
      **What:** Run `npx tsc --noEmit -p tsconfig.app.json 2>&1` from the repo root. Fix every error in the files modified in steps 1–6. The pre-existing error in `ClauseEditor.tsx` may be ignored.  
      **Files:** Any of the modified files that have TS errors.  
      **Verify:** `npx tsc --noEmit -p tsconfig.app.json` output contains no errors except the known `ClauseEditor.tsx` one.

---

## Assumptions & flags for the implementer

1. **`client_users` table may not exist in Bank A** — `crm_users` is the user table in Bank A. The save logic in `ProfileDialog` tries `client_users` first and falls back to `crm_users`. If neither works (RLS blocks), it stores in localStorage only. This is intentional graceful degradation.

2. **Supabase `avatars` bucket** — The bucket is assumed to exist and be public. If the upload fails (bucket not found), the fallback stores a blob URL in localStorage. No migration is needed in Banco B for this feature.

3. **Realtime `in` filter** — Supabase Realtime's `in` filter syntax for `postgres_changes` is `conversation_id=in.(id1,id2)`. If `conversationIds` changes, the previous channel must be removed and a new one created (the `useEffect` cleanup handles this).

4. **`folderToInboxFilters` signature** — The function currently accepts `(folder, userId)` but the `userId` parameter is not used for `'minhas'` after this fix (filtering moves to `filteredConversations` useMemo). Remove the `userId` parameter from the function signature to avoid unused-variable TS warnings.

5. **`Popover` component** — The project uses `@/components/ui/popover`. Verify the file exists at `src/components/ui/popover.tsx` before importing. If missing, it uses `@radix-ui/react-popover` which is likely installed via shadcn/ui.

6. **`useRef` in `ProfileDialog`** — `ProfileDialog` needs `useRef` imported. `PublicDashboardHeader.tsx` currently only imports `useState` from React — add `useRef` and `useEffect` to the import.
