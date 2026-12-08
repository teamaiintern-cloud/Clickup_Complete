"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type AccentName =
  | "black"
  | "purple"
  | "blue"
  | "pink"
  | "violet"
  | "indigo"
  | "orange"
  | "teal"
  | "bronze"
  | "mint";

export const ACCENT_OPTIONS: Array<{
  id: AccentName;
  label: string;
  swatch: string;
  legacyColor: string;
}> = [
  { id: "black", label: "Black", swatch: "#1f2024", legacyColor: "gray-900" },
  { id: "purple", label: "Purple", swatch: "#7b68ee", legacyColor: "purple-500" },
  { id: "blue", label: "Blue", swatch: "#1090e0", legacyColor: "blue-500" },
  { id: "pink", label: "Pink", swatch: "#e93d82", legacyColor: "pink-500" },
  { id: "violet", label: "Violet", swatch: "#9b51e0", legacyColor: "sky-500" },
  { id: "indigo", label: "Indigo", swatch: "#5f55ee", legacyColor: "indigo-500" },
  { id: "orange", label: "Orange", swatch: "#e8741a", legacyColor: "orange-500" },
  { id: "teal", label: "Teal", swatch: "#0d9488", legacyColor: "teal-500" },
  { id: "bronze", label: "Bronze", swatch: "#a16207", legacyColor: "amber-700" },
  { id: "mint", label: "Mint", swatch: "#10b981", legacyColor: "emerald-600" },
];

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedMode: "light" | "dark";
  accent: AccentName;
  highContrast: boolean;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentName) => void;
  setHighContrast: (highContrast: boolean) => void;
  toggleMode: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_MODE = "cu_theme_mode";
const STORAGE_ACCENT = "cu_theme_accent";
const STORAGE_CONTRAST = "cu_theme_contrast";

function resolveSystemMode(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("light");
  const [resolvedMode, setResolvedMode] = useState<"light" | "dark">("light");
  const [accent, setAccentState] = useState<AccentName>("indigo");
  const [highContrast, setHighContrastState] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const savedMode = localStorage.getItem(STORAGE_MODE);
    const savedAccent = localStorage.getItem(STORAGE_ACCENT);
    const savedContrast = localStorage.getItem(STORAGE_CONTRAST);

    if (savedMode === "dark" || savedMode === "light" || savedMode === "system") {
      setModeState(savedMode);
    }
    if (savedAccent && ACCENT_OPTIONS.some((option) => option.id === savedAccent)) {
      setAccentState(savedAccent as AccentName);
    }
    if (savedContrast === "high") {
      setHighContrastState(true);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const apply = () => {
      const effective: "light" | "dark" = mode === "system" ? resolveSystemMode() : mode;
      setResolvedMode(effective);
      const root = document.documentElement;
      if (effective === "dark") {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
      root.setAttribute("data-accent", accent);
      if (highContrast) {
        root.setAttribute("data-contrast", "high");
      } else {
        root.removeAttribute("data-contrast");
      }
      localStorage.setItem(STORAGE_MODE, mode);
      localStorage.setItem(STORAGE_ACCENT, accent);
      localStorage.setItem(STORAGE_CONTRAST, highContrast ? "high" : "normal");
    };
    apply();
    if (mode === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [mode, accent, highContrast, hydrated]);

  const setMode = (next: ThemeMode) => setModeState(next);
  const setAccent = (next: AccentName) => setAccentState(next);
  const setHighContrast = (next: boolean) => setHighContrastState(next);
  const toggleMode = () =>
    setModeState((current) => (current === "dark" ? "light" : "dark"));

  return (
    <ThemeContext.Provider
      value={{
        mode,
        resolvedMode,
        accent,
        highContrast,
        setMode,
        setAccent,
        setHighContrast,
        toggleMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    return {
      mode: "light" as ThemeMode,
      resolvedMode: "light" as const,
      accent: "indigo" as AccentName,
      highContrast: false,
      setMode: () => {},
      setAccent: () => {},
      setHighContrast: () => {},
      toggleMode: () => {},
    };
  }
  return context;
}
