import type { User } from "@supabase/supabase-js";
import { createClient } from "./client";
import { isLoggingOut } from "./logoutState";

const USER_CACHE_TTL_MS = 5000;
let cachedUser: { user: User; expiresAt: number } | null = null;
let inFlightUser: Promise<User | null> | null = null;
const activeAuthRequests = new Set<Promise<User | null>>();
let authListenerBound = false;

function ensureAuthCacheListener() {
  if (authListenerBound || typeof window === "undefined") return;
  authListenerBound = true;
  const supabase = createClient();
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedUser = session?.user
      ? { user: session.user, expiresAt: Date.now() + USER_CACHE_TTL_MS }
      : null;
    inFlightUser = null;
  });
}

export function clearCurrentUserCache() {
  cachedUser = null;
  inFlightUser = null;
}

export async function waitForInFlightUser(timeoutMs = 1500): Promise<void> {
  if (activeAuthRequests.size === 0) return;
  await Promise.race([
    Promise.allSettled(Array.from(activeAuthRequests)).then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export type BootstrapResult = {
  profile: Record<string, unknown>;
  memberships: Array<Record<string, unknown>>;
  active_workspace: Record<string, unknown> | null;
  workspace: Record<string, unknown> | null;
  space: Record<string, unknown> | null;
  list: Record<string, unknown> | null;
};

export function friendlyErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "Something went wrong. Please try again.";
}

export async function getCurrentUser(): Promise<User | null> {
  if (typeof window !== "undefined" && isLoggingOut()) {
    return null;
  }
  ensureAuthCacheListener();
  if (typeof window !== "undefined" && cachedUser && Date.now() < cachedUser.expiresAt) {
    return cachedUser.user;
  }
  if (typeof window !== "undefined" && inFlightUser) {
    return inFlightUser;
  }

  const supabase = createClient();
  const pending: Promise<User | null> = (async () => {
    if (typeof window !== "undefined") {
      if (isLoggingOut()) return null;
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session || isLoggingOut()) {
        cachedUser = null;
        return null;
      }
    }

    const { data, error } = await supabase.auth.getUser();
    if (
      !data.user &&
      error &&
      !isLoggingOut() &&
      (error.name === "AuthRetryableFetchError" ||
        (typeof error.status === "number" && error.status >= 500))
    ) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (isLoggingOut()) return null;
      const retried = await supabase.auth.getUser();
      if (retried.data.user && typeof window !== "undefined" && !isLoggingOut()) {
        cachedUser = { user: retried.data.user, expiresAt: Date.now() + USER_CACHE_TTL_MS };
      } else {
        cachedUser = null;
      }
      return retried.data.user ?? null;
    }
    if (error) {
      cachedUser = null;
      if (
        error.name === "AuthSessionMissingError" ||
        error.status === 400 ||
        error.status === 401 ||
        error.status === 403
      ) {
        return null;
      }
      throw new Error(friendlyErrorMessage(error));
    }
    if (data.user && typeof window !== "undefined" && !isLoggingOut()) {
      cachedUser = { user: data.user, expiresAt: Date.now() + USER_CACHE_TTL_MS };
    } else {
      cachedUser = null;
    }
    return data.user ?? null;
  })().finally(() => {
    activeAuthRequests.delete(pending);
    if (inFlightUser === pending) inFlightUser = null;
  });

  if (typeof window !== "undefined") {
    inFlightUser = pending;
    activeAuthRequests.add(pending);
  }
  return pending;
}

export async function getCurrentUserId(): Promise<string | null> {
  const user = await getCurrentUser();
  return user?.id ?? null;
}

export async function requireCurrentUserId(): Promise<string> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("You must be signed in to continue.");
  return userId;
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

/**
 * Calls the narrowly scoped SECURITY DEFINER bootstrap RPC. Identity is
 * derived inside Postgres from auth.uid(); no user id is passed from browser.
 * Pass a server client when calling from a Route Handler or Server Component.
 */
export async function bootstrapCurrentUser(
  client?: RpcClient
): Promise<BootstrapResult> {
  const supabase = client ?? createClient();
  const { data, error } = await supabase.rpc("bootstrap_current_user");
  if (error) throw new Error(friendlyErrorMessage(error));
  if (!data) throw new Error("User initialization did not return a profile.");
  return data as BootstrapResult;
}
