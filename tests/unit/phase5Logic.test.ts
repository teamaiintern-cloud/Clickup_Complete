import { parseClickUpExport, parseCsvRows } from "@/lib/phase5/clickupImport";
import {
  evaluateAutomationConditionsClient,
  isSafeWebhookUrl,
} from "@/lib/phase5/automationEval";

describe("Phase 5 Clean-Room Logic", () => {
  describe("ClickUp CSV & JSON Importer", () => {
    it("parses quoted CSV rows with embedded commas cleanly", () => {
      const csv = [
        'Task Name,Task Content,Status,Priority,List Name,Due Date',
        '"Ship v5, fast","Handle commas, cleanly",in progress,urgent,Engineering,2026-12-20',
        'QA Verification,Check RLS,complete,low,QA,1797638400000',
      ].join("\n");

      const rows = parseCsvRows(csv);
      expect(rows).toHaveLength(3);

      const preview = parseClickUpExport(csv);
      expect(preview.format).toBe("csv");
      expect(preview.lists).toEqual(["Engineering", "QA"]);
      expect(preview.tasks).toHaveLength(2);
      expect(preview.tasks[0]).toMatchObject({
        taskName: "Ship v5, fast",
        details: "Handle commas, cleanly",
        status: "in_progress",
        priority: "urgent",
        listName: "Engineering",
      });
      expect(preview.tasks[1].status).toBe("completed");
      expect(preview.tasks[1].dueDate).toContain("2026-12");
    });

    it("parses ClickUp JSON export objects", () => {
      const json = JSON.stringify({
        tasks: [
          {
            name: "Migrate sprint board",
            description: "Rollover unfinished points",
            status: { status: "done" },
            priority: { priority: "2" },
            list: { name: "Sprint 14" },
          },
        ],
      });
      const preview = parseClickUpExport(json);
      expect(preview.format).toBe("json");
      expect(preview.lists).toEqual(["Sprint 14"]);
      expect(preview.tasks[0]).toMatchObject({
        taskName: "Migrate sprint board",
        status: "completed",
        priority: "high",
        listName: "Sprint 14",
      });
    });

    it("throws on CSV missing task name header", () => {
      expect(() => parseClickUpExport("ColA,ColB\n1,2")).toThrow(/Task Name/i);
    });
  });

  describe("Automations v2 AND/OR Evaluator & Webhook SSRF Guard", () => {
    it("evaluates AND conditions accurately", () => {
      const cond = {
        combinator: "AND" as const,
        rules: [
          { field: "status" as const, operator: "eq" as const, value: "in_progress" },
          { field: "priority" as const, operator: "neq" as const, value: "low" },
        ],
      };
      expect(evaluateAutomationConditionsClient(cond, { status: "in_progress", priority: "urgent" })).toBe(true);
      expect(evaluateAutomationConditionsClient(cond, { status: "in_progress", priority: "low" })).toBe(false);
    });

    it("evaluates OR and contains conditions accurately", () => {
      const cond = {
        combinator: "OR" as const,
        rules: [
          { field: "priority" as const, operator: "eq" as const, value: "urgent" },
          { field: "task_name" as const, operator: "contains" as const, value: "bug" },
        ],
      };
      expect(evaluateAutomationConditionsClient(cond, { task_name: "Fix login BUG", priority: "normal" })).toBe(true);
      expect(evaluateAutomationConditionsClient(cond, { task_name: "Write docs", priority: "normal" })).toBe(false);
    });

    it("blocks insecure HTTP and private/localhost SSRF webhook targets", () => {
      expect(isSafeWebhookUrl("https://hooks.example.com/clickup").ok).toBe(true);
      expect(isSafeWebhookUrl("http://hooks.example.com/clickup").ok).toBe(false);
      expect(isSafeWebhookUrl("https://127.0.0.1/admin").ok).toBe(false);
      expect(isSafeWebhookUrl("https://localhost:3000/api").ok).toBe(false);
      expect(isSafeWebhookUrl("https://169.254.169.254/latest/meta-data").ok).toBe(false);
      expect(isSafeWebhookUrl("https://10.0.0.1/internal").ok).toBe(false);
    });
  });
});
