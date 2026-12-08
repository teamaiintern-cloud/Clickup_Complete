"use client";

import React, { useState } from "react";
import { Calendar, GanttChartSquare, Kanban, List, Table2 } from "lucide-react";
import ButtonVariant1 from "../../../../components/ButtonVariant1";
import ViewBarNavTop from "./ViewBarNavTop";

interface Props {
  setSubBarNavHeaderActive: React.Dispatch<React.SetStateAction<boolean>>;
  subBarNavHeaderActive: boolean;
  setSubBarNavFilterActive: React.Dispatch<React.SetStateAction<boolean>>;
  activeView?: string;
  onSelectView?: (view: string) => void;
}

const SubBarNavTop = ({
  setSubBarNavHeaderActive,
  subBarNavHeaderActive,
  setSubBarNavFilterActive,
  activeView: controlledActiveView,
  onSelectView,
}: Props) => {
  const [internalActiveView, setInternalActiveView] = useState<string>("list");
  const activeButton = controlledActiveView ?? internalActiveView;

  const selectView = (view: string) => {
    setInternalActiveView(view);
    onSelectView?.(view);
  };

  return (
    <nav
      data-testid="unified-view-bar"
      className="flex min-h-[40px] flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-3 font-sans text-[13px] font-medium text-cu-text-secondary"
    >
      <div className="flex h-10 min-w-0 items-center gap-1 overflow-x-auto capitalize">
        <ButtonVariant1
          testId="view-tab-list"
          onClick={() => selectView("list")}
          isActive={activeButton === "list"}
        >
          <List className="h-3.5 w-3.5" strokeWidth={1.75} />
          List
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-board"
          onClick={() => selectView("board")}
          isActive={activeButton === "board"}
        >
          <Kanban className="h-3.5 w-3.5" strokeWidth={1.75} />
          Board
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-calendar"
          onClick={() => selectView("calendar")}
          isActive={activeButton === "calendar"}
        >
          <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
          Calendar
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-gantt"
          onClick={() => selectView("gantt")}
          isActive={activeButton === "gantt"}
        >
          <GanttChartSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
          Gantt
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-table"
          onClick={() => selectView("table")}
          isActive={activeButton === "table"}
        >
          <Table2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          Table
        </ButtonVariant1>
      </div>
      <ViewBarNavTop
        activeButton={activeButton}
        setSubBarNavHeaderActive={setSubBarNavHeaderActive}
        subBarNavHeaderActive={subBarNavHeaderActive}
        setSubBarNavFilterActive={setSubBarNavFilterActive}
      />
    </nav>
  );
};

export default SubBarNavTop;
