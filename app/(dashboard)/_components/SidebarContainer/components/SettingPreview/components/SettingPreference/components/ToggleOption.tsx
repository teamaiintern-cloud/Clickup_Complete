import React from "react";

interface ToggleOptionProps {
  title: string;
  description: string;
  hasTopBorder?: boolean;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
}

const ToggleOption: React.FC<ToggleOptionProps> = ({
  title,
  description,
  hasTopBorder,
  checked = false,
  onChange,
}) => {
  return (
    <label
      className={`flex items-center gap-3 cursor-pointer group ${
        hasTopBorder ? "mt-[14px] pt-[14px] border-t border-cu-border" : ""
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange?.(e.target.checked)}
        className="sr-only peer"
      />
      <div className="relative w-6 h-[14px] bg-cu-border group-hover:opacity-90 peer-focus:outline-none peer-focus:ring-1 peer-focus:ring-cu-accent rounded-full peer peer-checked:after:translate-x-[10px] rtl:peer-checked:after:-translate-x-[10px] peer-checked:after:border-white after:content-[''] after:absolute after:top-[1px] after:start-[1px] after:bg-white after:border-cu-border after:border after:rounded-full after:h-[12px] after:w-[12px] after:transition-all peer-checked:bg-cu-accent" />
      <div className="flex-col">
        <h3 className="font-sans text-sm/snug font-medium text-cu-text">
          {title}
        </h3>
        <p className="font-sans text-xs/6 text-cu-text-muted">{description}</p>
      </div>
    </label>
  );
};

export default ToggleOption;
