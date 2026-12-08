import React, { ReactElement } from "react";

interface IconButtonProps {
  onClick: () => void;
  icon: ReactElement;
  size?: string;
  textIcon?: string;
  buttonClass?: string;
}

const IconButton: React.FC<IconButtonProps> = ({
  onClick,
  icon,
  size = "16px",
  textIcon,
  buttonClass = "h-8 w-8 mx-1",
}) => {
  return (
    <button
      type="button"
      className={`flex justify-center items-center text-cu-topbar-muted hover:text-cu-topbar-text hover:bg-cu-topbar-pill-hover rounded-md transition-colors ${buttonClass}`}
      onClick={onClick}
    >
      {React.cloneElement(icon, { className: `text-[${size}]` })}
      {textIcon && (
        <span className="h-4 w-8 ml-1 text-sm/[16px] text-center font-semibold font-sans">
          {textIcon}
        </span>
      )}
    </button>
  );
};

export default IconButton;
