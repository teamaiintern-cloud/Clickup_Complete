"use client";
import React, { useEffect, useState } from "react";
import ItemModal from "./components/ItemModal";
import type { ModalTabName } from "../type";
import { Icons } from "@/icons/icons";
import Modal from "../components/Modal";

const ItemBar: React.FC = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [defaultTab, setDefaultTab] = useState<ModalTabName>("Task");
  const openModal = () => {
    setDefaultTab("Task");
    setIsModalOpen(true);
  };
  const closeModal = () => setIsModalOpen(false);

  useEffect(() => {
    const open = (event: Event) => {
      const tab = (event as CustomEvent<ModalTabName>).detail;
      if (
        tab === "Task" ||
        tab === "Doc" ||
        tab === "List" ||
        tab === "Reminder" ||
        tab === "Chat" ||
        tab === "Whiteboard" ||
        tab === "Dashboard" ||
        tab === "Goal"
      ) {
        setDefaultTab(tab);
      }
      setIsModalOpen(true);
    };
    window.addEventListener("cu:quick-create", open);
    return () => window.removeEventListener("cu:quick-create", open);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        aria-label="Quick create"
        className="flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-cu-accent hover:bg-cu-accent-hover text-white text-xs font-semibold transition-colors shrink-0"
      >
        <Icons.PlusCircleIcon className="text-[14px]" />
        <span className="hidden sm:inline">New</span>
      </button>
      <Modal
        isModalOpen={isModalOpen}
        closeModal={closeModal}
        width="620px"
        height="fit-content"
        sClassName="mt-10 sm:mt-20"
      >
        <ItemModal onClose={closeModal} defaultTab={defaultTab} />
      </Modal>
    </>
  );
};

export default ItemBar;
