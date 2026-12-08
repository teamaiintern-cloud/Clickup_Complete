"use client";

import ButtonVariant2 from "@/components/ButtonVariant2";
import ButtonVariant3 from "@/components/ButtonVariant3";
import { Icons } from "@/icons/icons";
import React, { useState } from "react";

type Props = {
  spaceName: string;
  subBarNavHeaderActive: boolean;
};

const SubBarNavHeader: React.FC<Props> = ({
  spaceName,
  subBarNavHeaderActive,
}) => {
  const [activeButton, setActiveButton] = useState<string | null>(null);
  return (
    <div
      className={`font-sans flex items-center text-cu-text-secondary bg-cu-page transition-all duration-200 ease-out overflow-hidden ${
        subBarNavHeaderActive
          ? "max-h-[72px] px-4 py-2.5 border-b border-cu-border-subtle"
          : "max-h-0 px-4"
      }`}
    >
      <div className="flex mr-auto items-center gap-1.5 overflow-hidden">
        <h1 className="truncate text-[16px] font-semibold text-cu-text">
          {spaceName}
        </h1>
        <ButtonVariant2
          isActive={activeButton === "dots"}
          onClick={() =>
            setActiveButton((prev) => (prev === "dots" ? "" : "dots"))
          }
        >
          <Icons.DotsIcon className="my-1" />
        </ButtonVariant2>
      </div>
      <ButtonVariant3 doubleButtonLeft={true} className="h-7">
        <span className="text-[12px] font-semibold">Add Task</span>
      </ButtonVariant3>
      <ButtonVariant3
        doubleButtonRight={true}
        onClick={() =>
          setActiveButton((prev) =>
            prev === "addTaskRightButton" ? "" : "addTaskRightButton"
          )
        }
        className="h-7 px-[6px] py-1"
      >
        <Icons.ArrowDownIcon
          className={`text-[14px] relative top-[1px] transition-transform ease-in-out ${
            activeButton === "addTaskRightButton" ? "rotate-180" : ""
          }`}
        />
      </ButtonVariant3>
    </div>
  );
};

export default SubBarNavHeader;
