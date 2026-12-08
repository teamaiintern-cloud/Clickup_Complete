"use client";

import React from "react";
import { MotionConfig } from "motion/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { Toaster } from "sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import queryClient from "@/app/lib/react-query";
import { DataProvider } from "@/context/DataProvider/DataProvider";
import { UserProvider } from "@/context/DataProvider/UserDataProvider";
import { WorkspaceFormProvider } from "@/context/FormProviders/WorkspaceFormProvider";
import { TaskFormProvider } from "@/context/FormProviders/TaskFormProvider";
import { UserProfileFormProvider } from "@/context/FormProviders/UserProfileFormProvider";
import { ThemeProvider, useTheme } from "@/context/ThemeProvider/ThemeProvider";
import { AuthGuard } from "@/app/(auth)/_components/AuthGuard";

function ThemedToaster() {
  const { mode } = useTheme();
  return (
    <Toaster
      theme={mode}
      position="bottom-right"
      closeButton
      richColors
      toastOptions={{
        className:
          "!bg-cu-elevated !text-cu-text !border !border-cu-border !shadow-cu-3 !text-xs",
      }}
    />
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={220} skipDelayDuration={120}>
          <QueryClientProvider client={queryClient}>
            <UserProvider>
              <AuthGuard>
                <WorkspaceFormProvider>
                  <TaskFormProvider>
                    <UserProfileFormProvider>
                      <DataProvider>{children}</DataProvider>
                    </UserProfileFormProvider>
                  </TaskFormProvider>
                </WorkspaceFormProvider>
              </AuthGuard>
            </UserProvider>
            <ThemedToaster />
            {process.env.NODE_ENV === "development" ? (
              <ReactQueryDevtools initialIsOpen={false} />
            ) : null}
          </QueryClientProvider>
        </TooltipProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
