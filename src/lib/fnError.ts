/**
 * Extrai a mensagem de erro do corpo de uma Edge Function a partir
 * de um FunctionsHttpError do supabase-js (error.context = Response).
 */
export async function fnErrorMessage(e: unknown, fallback: string): Promise<string> {
  const err = e as { message?: string; context?: Response } | null;
  if (err?.context) {
    try {
      const body = await err.context.json();
      if (body?.error) return String(body.error);
      if (body?.message) return String(body.message);
    } catch {
      /* corpo não-JSON — cai no message/statusText */
    }
  }
  return err?.message ?? fallback;
}
