"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import {
  readPublicForm,
  submitPublicForm,
  type FormConditionRule,
  type FormFieldDef,
} from "@/lib/supabase/suite";

function matchesRule(rule: FormConditionRule, values: Record<string, string>) {
  const actual = (values[rule.sourceFieldId] ?? "").trim();
  const target = rule.value.trim();
  if (rule.operator === "is_checked") return actual === "true";
  if (rule.operator === "equals") return actual.toLowerCase() === target.toLowerCase();
  if (rule.operator === "not_equals") return actual.toLowerCase() !== target.toLowerCase();
  if (rule.operator === "contains") return actual.toLowerCase().includes(target.toLowerCase());
  return false;
}

function isFieldVisible(field: FormFieldDef, rules: FormConditionRule[], values: Record<string, string>) {
  const targeting = rules.filter((r) => r.targetFieldId === field.id);
  if (targeting.length === 0) return true;
  return targeting.some((rule) => matchesRule(rule, values));
}

export default function PublicFormPage() {
  const params = useParams();
  const token = typeof params?.token === "string" ? params.token : "";
  const [values, setValues] = useState<Record<string, string>>({});
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const form = useQuery({
    queryKey: ["publicForm", token],
    queryFn: () => readPublicForm(token),
    enabled: Boolean(token),
  });

  const fields: FormFieldDef[] = form.data?.fields?.length
    ? form.data.fields
    : [{ id: "title", label: "Title", type: "text", required: true }];
  const rules = form.data?.rules ?? [];
  const accent = form.data?.branding?.accentColor || "#5F55EE";
  const submitLabel = form.data?.branding?.submitLabel || "Submit";
  const successMessage = form.data?.branding?.successMessage || "Task created.";

  const visibleFields = useMemo(
    () => fields.filter((field) => isFieldVisible(field, rules, values)),
    [fields, rules, values]
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 bg-cu-page p-6 text-cu-text">
      <div className="overflow-hidden rounded-xl border border-cu-border bg-cu-surface shadow-cu-2">
        <div className="h-2 w-full" style={{ backgroundColor: accent }} />
        <div className="space-y-4 p-6">
          <div>
            <h1 className="text-xl font-semibold text-cu-text">{form.data?.title || "Form"}</h1>
            {form.data?.description ? (
              <p className="mt-1 text-xs text-cu-text-muted">{form.data.description}</p>
            ) : null}
          </div>

          {error || (form.error instanceof Error ? form.error.message : "") ? (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {error || (form.error instanceof Error ? form.error.message : "")}
            </p>
          ) : null}

          {done ? (
            <div data-testid="public-form-done" className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          ) : null}

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setError("");
              setSubmitting(true);
              const primaryField = visibleFields[0] ?? fields[0];
              const primaryTitle = (values[primaryField.id] ?? "").trim();
              let priority = form.data?.defaultPriority || "";
              let dueDate: string | null = null;
              const customValues: Record<string, unknown> = {};
              const extraLines: string[] = [];

              for (const field of visibleFields) {
                const raw = (values[field.id] ?? "").trim();
                if (!raw) continue;
                if (field.type === "priority") {
                  priority = raw;
                }
                if (field.type === "date" && !dueDate) {
                  dueDate = new Date(`${raw}T00:00:00Z`).toISOString();
                }
                if (field.customFieldId) {
                  if (field.type === "number") {
                    const num = Number(raw);
                    customValues[field.customFieldId] = Number.isFinite(num) ? num : raw;
                  } else if (field.type === "checkbox") {
                    customValues[field.customFieldId] = raw === "true";
                  } else {
                    customValues[field.customFieldId] = raw;
                  }
                }
                if (field.id !== primaryField.id) {
                  extraLines.push(`${field.label}: ${raw}`);
                }
              }

              const combinedDetails = [...extraLines, details.trim()].filter(Boolean).join("\n\n");
              void submitPublicForm(token, primaryTitle, combinedDetails, {
                priority,
                customValues,
                dueDate,
              })
                .then((id) => {
                  setDone(id);
                  setValues({});
                  setDetails("");
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not submit the form."))
                .finally(() => setSubmitting(false));
            }}
          >
            {visibleFields.map((field) => {
              const value = values[field.id] ?? "";
              const req = field.required ?? field.id === fields[0].id;
              return (
                <label key={field.id} data-testid={`public-field-${field.id}`} className="block text-xs font-medium text-cu-text">
                  <span>
                    {field.label}
                    {req ? <span className="ml-0.5 text-red-500">*</span> : null}
                  </span>
                  {field.type === "textarea" ? (
                    <textarea
                      className="mt-1 min-h-[72px] w-full rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5 text-sm text-cu-text"
                      value={value}
                      required={req}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                    />
                  ) : field.type === "select" ? (
                    <select
                      className="mt-1 h-9 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-sm text-cu-text"
                      value={value}
                      required={req}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                    >
                      <option value="">Select…</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : field.type === "priority" ? (
                    <select
                      className="mt-1 h-9 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-sm text-cu-text"
                      value={value}
                      required={req}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                    >
                      <option value="">Priority…</option>
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="normal">Normal</option>
                      <option value="low">Low</option>
                    </select>
                  ) : field.type === "checkbox" ? (
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={value === "true"}
                        required={req}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [field.id]: e.target.checked ? "true" : "false" }))
                        }
                      />
                      <span className="text-xs font-normal text-cu-text-secondary">Yes</span>
                    </div>
                  ) : (
                    <input
                      type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                      className="mt-1 h-9 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-sm text-cu-text"
                      value={value}
                      required={req}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
                    />
                  )}
                </label>
              );
            })}

            <label className="block text-xs font-medium text-cu-text">
              Details
              <textarea
                className="mt-1 w-full rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5 text-sm text-cu-text"
                value={details}
                onChange={(event) => setDetails(event.target.value)}
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="h-9 rounded-md px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: accent }}
            >
              {submitting ? "Submitting…" : submitLabel}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
