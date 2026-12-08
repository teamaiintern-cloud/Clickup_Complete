"use client";

import React from "react";

interface ResizeHandleProps {
  width: number;
  isResizing?: boolean;
  onMouseDown: () => void;
  onDoubleClick?: () => void;
}

const ResizeHandle: React.FC<ResizeHandleProps> = ({
  width,
  isResizing = false,
  onMouseDown,
  onDoubleClick,
}) => {
  return (
    <div
      data-testid="sidebar-resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      title="Drag to resize · Double-click to reset"
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      className="group absolute top-0 z-30 flex h-full w-[7px] -translate-x-1/2 cursor-col-resize items-stretch justify-center"
      style={{ left: `${width}px` }}
    >
      <span
        className={`h-full w-[2px] transition-colors duration-150 ${
          isResizing
            ? "bg-cu-accent"
            : "bg-transparent group-hover:bg-cu-accent/70"
        }`}
      />
    </div>
  );
};

export default ResizeHandle;
