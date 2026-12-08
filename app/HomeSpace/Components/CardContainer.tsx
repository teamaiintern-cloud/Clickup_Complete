import { Icons } from "@/icons/icons";
import React from "react";

interface CardContainerProps {
  title: string;
  NumberIcons: number;
  children: React.ReactNode;
  height: string;
}

export default function CardContainer({
  title,
  NumberIcons,
  children,
  height,
}: CardContainerProps) {
  return (
    <div
      style={{ minHeight: height }}
      className="flex flex-col border border-cu-border bg-cu-page rounded-xl hover:border-cu-border-strong shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden group transition-colors"
    >
      <div className="flex items-center justify-between py-2.5 px-4 border-b border-cu-border/70 font-sans font-semibold text-sm text-cu-text">
        <div className="flex items-center gap-2">
          <span>{title}</span>
        </div>
        <div className="hidden gap-1 group-hover:flex">
          {NumberIcons === 3 && (
            <button type="button" aria-label="Card settings" className="flex justify-center items-center w-6 h-6 rounded-md hover:bg-cu-hover text-cu-text-muted hover:text-cu-text">
              <Icons.SettingsIcon className="text-[13px]" />
            </button>
          )}
          <button type="button" aria-label="Expand card" className="flex justify-center items-center w-6 h-6 rounded-md hover:bg-cu-hover text-cu-text-muted hover:text-cu-text">
            <Icons.FullScreen className="text-[13px]" />
          </button>
          <button type="button" aria-label="Card options" className="flex justify-center items-center w-6 h-6 rounded-md hover:bg-cu-hover text-cu-text-muted hover:text-cu-text">
            <Icons.ThreeDotsIcon className="text-[13px]" />
          </button>
        </div>
      </div>
      <div className="w-full flex-1">{children}</div>
    </div>
  );
}
