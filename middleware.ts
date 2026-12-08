import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  MARKETING_ALIASES,
  MARKETING_ROUTES,
  normalizeMarketingPath,
} from "@/lib/marketing-routes";

const PUBLIC_PATH_PREFIXES = [
  "/auth/",
  "/login",
  "/signup",
  "/api/",
  "/f/",
  "/share/",
  "/_next/",
  "/assets/",
  "/favicon.ico",
  "/img/",
  "/icons/",
  "/public/",
];

const WORKSPACE_UUID_PREFIX =
  /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;
const WORKSPACE_ROUTE =
  /^\/[^/]+\/(dashboards|docs|goals|home|inbox|pulse|timesheets|whiteboards|setting|l|o|f|chat|meetings|syncup|sprints|forms|automations|templates|clips|ai|mindmaps|people|sheets|planner|teams|more|labs|apps|upgrade|posts|skills|artifacts|replies|assigned|all-tasks|my-tasks|trash|import)(\/|$)/i;
const TASK_ROUTE = /^\/t(\/|$)/i;
const LEGACY_PROTECTED_ROUTE = /^\/(home|settings?|lists?|tasks?)(\/|$)/i;

function isPublicBackendPath(pathname: string) {
  return (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/auth/callback" ||
    pathname === "/auth/confirm" ||
    pathname === "/auth/logout" ||
    PUBLIC_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

function isMarketingExcludedPath(pathname: string) {
  return (
    isPublicBackendPath(pathname) ||
    WORKSPACE_UUID_PREFIX.test(pathname) ||
    TASK_ROUTE.test(pathname)
  );
}

function isProtectedPath(pathname: string) {
  return (
    WORKSPACE_ROUTE.test(pathname) ||
    TASK_ROUTE.test(pathname) ||
    LEGACY_PROTECTED_ROUTE.test(pathname)
  );
}

function safeNextDestination(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\\]/.test(value)) return null;
  return value;
}

function resolveOriginBase(request: NextRequest) {
  const host =
    request.headers.get("host") || request.headers.get("x-forwarded-host");
  const proto =
    request.headers.get("x-forwarded-proto") ||
    request.nextUrl.protocol.replace(/:$/, "") ||
    "http";
  return host ? `${proto}://${host}` : request.nextUrl.origin;
}

function sameOriginRedirect(
  request: NextRequest,
  destination: string,
  sourceCookies: ReturnType<NextResponse["cookies"]["getAll"]>,
  status = 307
) {
  const base = resolveOriginBase(request);
  const response = NextResponse.redirect(new URL(destination, base), status);
  sourceCookies.forEach((c) => response.cookies.set(c));
  return response;
}

function rewriteWithCookies(
  request: NextRequest,
  targetPath: string,
  sourceCookies: ReturnType<NextResponse["cookies"]["getAll"]>
) {
  const url = request.nextUrl.clone();
  url.pathname = targetPath;
  const response = NextResponse.rewrite(url);
  sourceCookies.forEach((c) => response.cookies.set(c));
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Token-authenticated REST API, static assets, logout, and error route bypass cookie refresh.
  if (
    pathname.startsWith("/api/v1/") ||
    pathname.startsWith("/api/marketing-render") ||
    pathname.startsWith("/assets/") ||
    pathname === "/auth/error" ||
    pathname === "/auth/logout"
  ) {
    return NextResponse.next();
  }

  const isRscRequest =
    request.headers.get("rsc") === "1" ||
    request.headers.get("next-router-prefetch") === "1" ||
    request.nextUrl.searchParams.has("_rsc");

  // Handle non-root marketing aliases & sub-pages BEFORE App Router matching
  // (guarantees zero collision with app/(dashboard)/[id]).
  if (!isRscRequest && pathname !== "/" && !isMarketingExcludedPath(pathname)) {
    const normalized = normalizeMarketingPath(pathname);
    const aliasTarget = MARKETING_ALIASES.get(normalized);
    if (aliasTarget) {
      return sameOriginRedirect(request, aliasTarget, [], 302);
    }
    if (MARKETING_ROUTES.has(normalized)) {
      return rewriteWithCookies(request, `/api/marketing-render${normalized}`, []);
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    if (pathname === "/" && !isRscRequest) {
      return rewriteWithCookies(request, "/api/marketing-render", []);
    }
    if (isProtectedPath(pathname)) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  // getUser validates the token with Supabase Auth and refreshes it when needed.
  let { data, error } = await supabase.auth.getUser();
  if (
    !data.user &&
    error &&
    (error.name === "AuthRetryableFetchError" ||
      (typeof error.status === "number" && error.status >= 500))
  ) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const retried = await supabase.auth.getUser();
    data = retried.data;
    error = retried.error;
  }
  const user = data.user;

  // Root "/":
  // - Unauthenticated OR explicit ?marketing=1 -> serve marketing homepage directly (HTTP 200).
  // - Authenticated (without ?marketing=1) -> pass through to app/page.tsx for relative workspace redirect.
  if (pathname === "/" && !isRscRequest) {
    const forceMarketing = request.nextUrl.searchParams.get("marketing") === "1";
    if (!user || forceMarketing) {
      return rewriteWithCookies(
        request,
        "/api/marketing-render",
        supabaseResponse.cookies.getAll()
      );
    }
    return supabaseResponse;
  }

  // Redirect already-authenticated users away from /login and /signup on document navigations.
  if (user && !isRscRequest && (pathname === "/login" || pathname === "/signup")) {
    const next = safeNextDestination(request.nextUrl.searchParams.get("next"));
    if (next && next !== "/login" && next !== "/signup") {
      return sameOriginRedirect(request, next, supabaseResponse.cookies.getAll());
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("active_workspace_id")
      .eq("id", user.id)
      .maybeSingle();

    let workspaceId = profile?.active_workspace_id as string | null | undefined;
    if (!workspaceId) {
      const { data: membership } = await supabase
        .from("workspace_members")
        .select("workspace_id")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();
      workspaceId = membership?.workspace_id as string | null | undefined;
    }

    if (workspaceId) {
      return sameOriginRedirect(
        request,
        `/${workspaceId}/home`,
        supabaseResponse.cookies.getAll()
      );
    }
  }

  if (pathname === "/" || isPublicBackendPath(pathname)) {
    return supabaseResponse;
  }

  if (isProtectedPath(pathname) && !user) {
    const next = safeNextDestination(`${pathname}${request.nextUrl.search}`);
    const dest = next ? `/login?next=${encodeURIComponent(next)}` : "/login";
    return sameOriginRedirect(request, dest, supabaseResponse.cookies.getAll());
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|assets/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
