"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { bootstrapCurrentUser, getCurrentUser } from "@/lib/supabase/auth";
import { clearLoggingOut, isLoggingOut } from "@/lib/supabase/logoutState";
import { LoadingScreen } from "@/components/LoadingScreen";

const WORKSPACE_ROUTE = /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;
const TASK_ROUTE = /^\/t(\/|$)/i;
const initializedUsers = new Set<string>();

function isPublicRoute(path: string) {
  return (
    path === "/" ||
    path === "/login" ||
    path.startsWith("/signup") ||
    path.startsWith("/auth/") ||
    path.startsWith("/f/") ||
    path.startsWith("/share/")
  );
}

export const AuthGuard = ({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    const ensureBootstrap = (userId: string) => {
      if (initializedUsers.has(userId)) return;
      initializedUsers.add(userId);
      bootstrapCurrentUser().catch((error) => {
        initializedUsers.delete(userId);
        console.error("User initialization failed:", error);
      });
    };

    const handleUser = (userId: string | null) => {
      if (!active) return;
      const currentPath = pathRef.current;
      const publicRoute = isPublicRoute(currentPath);

      if (!userId) {
        if (isLoggingOut()) {
          // Logout flow is intentionally navigating to "/" (main marketing website).
          setIsAuthorized(false);
          setIsLoading(false);
          return;
        }
        if (!publicRoute) {
          setIsAuthorized(false);
          const search = typeof window !== "undefined" ? window.location.search : "";
          const next = `${currentPath}${search}`;
          router.replace(`/login?next=${encodeURIComponent(next)}`);
          setIsLoading(false);
          return;
        }
        setIsAuthorized(true);
        setIsLoading(false);
        return;
      }

      clearLoggingOut();

      if (WORKSPACE_ROUTE.test(currentPath) || TASK_ROUTE.test(currentPath)) {
        ensureBootstrap(userId);
      }
      setIsAuthorized(true);
      setIsLoading(false);
    };

    getCurrentUser()
      .then((user) => handleUser(user?.id ?? null))
      .catch(() => handleUser(null));

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      handleUser(session?.user?.id ?? null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [router]);

  const canRenderChildren = isAuthorized || isPublicRoute(pathname);

  return (
    <div className="relative w-full min-h-screen">
      <LoadingScreen isLoading={isLoading} />
      {canRenderChildren ? (
        <div className={`w-full min-h-screen ${isLoading ? "invisible" : "visible"}`}>
          {children}
        </div>
      ) : null}
    </div>
  );
};
