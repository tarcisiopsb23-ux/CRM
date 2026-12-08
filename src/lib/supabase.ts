import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("ERRO CRÍTICO: Variáveis de ambiente do Supabase não encontradas!", {
    hasUrl: !!supabaseUrl,
    hasKey: !!supabaseKey,
    env: import.meta.env
  });
}

export const supabase = createClient(
  supabaseUrl || "",
  supabaseKey || "",
  {
    auth: {
      persistSession: true,
      storageKey: 'maestr-ia-auth-session',
      storage: window.sessionStorage,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce",
      // Bypassa navigator.locks para evitar erro de lock em React Strict Mode
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lock: async (_name: string, _acquireTimeout: number, fn: () => Promise<any>) => fn(),
    }
  }
);

// Alias para compatibilidade com imports legados do Maestria
// No C8 Control, ambos apontam para o mesmo Banco A
export const supabaseCrm = supabase;

// Alias para compatibilidade com imports de supabase-auth
export const supabaseAuth = supabase;
