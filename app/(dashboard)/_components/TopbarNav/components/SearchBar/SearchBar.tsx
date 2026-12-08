"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { CuDialog } from "@/components/ui/CuDialog";
import SearchModal from "./components/SearchModal/SearchModal";

export default function SearchBar() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [shortcut, setShortcut] = useState("Ctrl K");

  useEffect(() => {
    if (
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad/i.test(navigator.platform)
    ) {
      setShortcut("⌘ K");
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsModalOpen((prev) => !prev);
      }
    };

    const onCustomOpen = () => setIsModalOpen(true);

    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("cu:open-search", onCustomOpen);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("cu:open-search", onCustomOpen);
    };
  }, []);

  const openModal = () => setIsModalOpen(true);
  const closeModal = () => setIsModalOpen(false);

  return (
    <>
      <div className="flex flex-1 items-center justify-center min-w-0 max-w-md">
        <button
          type="button"
          onClick={openModal}
          aria-label="Search workspace"
          className="hidden sm:flex items-center justify-between w-full h-7 px-2.5 rounded-[7px] bg-cu-topbar-pill hover:bg-cu-topbar-pill-hover border border-cu-topbar-border text-cu-topbar-text transition-colors shadow-cu-1"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Search className="h-3.5 w-3.5 shrink-0 text-cu-topbar-muted" strokeWidth={1.75} />
            <span className="truncate text-[12px] text-cu-topbar-muted">
              Search tasks, lists, spaces...
            </span>
          </span>
          <span className="ml-2 shrink-0 rounded-[4px] border border-cu-topbar-border bg-cu-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-cu-topbar-muted">
            {shortcut}
          </span>
        </button>

        <button
          type="button"
          onClick={openModal}
          aria-label="Search workspace"
          className="flex sm:hidden h-7 w-7 shrink-0 items-center justify-center rounded-md bg-cu-topbar-pill border border-cu-topbar-border hover:bg-cu-topbar-pill-hover text-cu-topbar-text transition-colors"
        >
          <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <CuDialog
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        title="Command Center"
        hideHeader
        align="top"
        contentClassName="max-w-[640px] max-h-[80vh]"
      >
        <SearchModal onClose={closeModal} />
      </CuDialog>
    </>
  );
}
