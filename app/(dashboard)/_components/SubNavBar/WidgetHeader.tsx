import React from "react";

type Props = {
  children: React.ReactNode;
  className?: string;
};

const WidgetHeader = ({ children, className = "" }: Props) => {
  return (
    <div
      className={`min-h-[40px] px-3 py-1.5 flex flex-wrap items-center gap-2 bg-cu-page border-cu-border border-b text-cu-text font-sans text-[13px] shrink-0 overflow-x-hidden ${className}`}
    >
      {children}
    </div>
  );
};

export default WidgetHeader;
