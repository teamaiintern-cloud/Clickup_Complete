import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase admin client powered by SUPABASE_SECRET_KEY.
 * Never import this module from client components.
 * Returns null gracefully when SUPABASE_SECRET_KEY is not configured.
 */
export function createAdminSupabase(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error("createAdminSupabase must only be called on the server.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secretKey) {
    return null;
  }
  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
