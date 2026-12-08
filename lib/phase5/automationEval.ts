import type { AutomationConditionsV2 } from "@/lib/supabase/phase5";

export type TaskEvalSubject = {
  task_name?: string;
  status?: string;
  priority?: string;
  list_id?: string;
};

export function evaluateAutomationConditionsClient(
  conditions: AutomationConditionsV2,
  task: TaskEvalSubject
): boolean {
  const rules = conditions?.rules ?? [];
  if (rules.length === 0) return true;
  const isOr = conditions.combinator === "OR";

  const checkRule = (rule: AutomationConditionsV2["rules"][number]): boolean => {
    const actual = String(task[rule.field] ?? "").toLowerCase();
    const expected = String(rule.value ?? "").toLowerCase();
    if (rule.operator === "neq") return actual !== expected;
    if (rule.operator === "contains") return actual.includes(expected);
    return actual === expected;
  };

  return isOr ? rules.some(checkRule) : rules.every(checkRule);
}

export function isSafeWebhookUrl(rawUrl: string): { ok: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      return { ok: false, reason: "Only HTTPS webhook URLs are permitted." };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return { ok: false, reason: "Private or local network webhook hosts are blocked." };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Invalid webhook URL." };
  }
}
