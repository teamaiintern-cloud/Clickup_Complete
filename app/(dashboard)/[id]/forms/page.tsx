"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Copy,
  ExternalLink,
  GitBranch,
  GripVertical,
  Palette,
  Plus,
  Trash2,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import {
  createForm,
  listForms,
  type FormConditionRule,
  type FormFieldDef,
  type FormFieldType,
} from "@/lib/supabase/suite";
import { createClient } from "@/lib/supabase/client";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

type CustomFieldOption = {
  id: string;
  name: string;
  fieldType: string;
};

function SortableFieldRow({
  field,
  index,
  customFields,
  onChange,
  onRemove,
  canRemove,
}: {
  field: FormFieldDef;
  index: number;
  customFields: CustomFieldOption[];
  onChange: (patch: Partial<FormFieldDef>) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: field.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid="form-builder-field"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-cu-border bg-cu-page p-2 text-xs"
    >
      <button
        type="button"
        aria-label="Reorder field"
        className="cursor-grab text-cu-text-muted hover:text-cu-text"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <input
        className="h-7 min-w-[140px] flex-1 rounded border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        value={field.label}
        onChange={(e) => onChange({ label: e.target.value })}
        placeholder="Field label"
        aria-label={index === 0 ? "Field label" : `Field label ${index + 1}`}
      />
      <select
        aria-label={`Field type ${index + 1}`}
        value={field.type}
        onChange={(e) => onChange({ type: e.target.value as FormFieldType })}
        className="h-7 rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
      >
        <option value="text">Text</option>
        <option value="textarea">Long text</option>
        <option value="number">Number</option>
        <option value="select">Dropdown</option>
        <option value="date">Date</option>
        <option value="checkbox">Checkbox</option>
        <option value="priority">Priority</option>
      </select>
      {field.type === "select" ? (
        <input
          className="h-7 w-40 rounded border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
          value={(field.options ?? []).join(", ")}
          onChange={(e) =>
            onChange({
              options: e.target.value
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            })
          }
          placeholder="Option A, Option B"
          aria-label={`Field options ${index + 1}`}
        />
      ) : null}
      <select
        aria-label={`Map custom field ${index + 1}`}
        value={field.customFieldId ?? ""}
        onChange={(e) => onChange({ customFieldId: e.target.value || null })}
        className="h-7 max-w-[160px] rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
      >
        <option value="">No custom field</option>
        {customFields.map((cf) => (
          <option key={cf.id} value={cf.id}>
            CF: {cf.name}
          </option>
        ))}
      </select>
      <label className="inline-flex items-center gap-1 text-[11px] text-cu-text-secondary">
        <input
          type="checkbox"
          checked={Boolean(field.required)}
          onChange={(e) => onChange({ required: e.target.checked })}
        />
        Req
      </label>
      {canRemove ? (
        <button
          type="button"
          aria-label={`Remove ${field.label}`}
          onClick={onRemove}
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border text-cu-text-muted hover:text-red-600"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export default function FormsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [listId, setListId] = useState("");
  const [defaultPriority, setDefaultPriority] = useState("");
  const [accentColor, setAccentColor] = useState("#5F55EE");
  const [submitLabel, setSubmitLabel] = useState("Submit");
  const [successMessage, setSuccessMessage] = useState("Task created.");
  const [fields, setFields] = useState<FormFieldDef[]>(() => [
    { id: crypto.randomUUID(), label: "Request", type: "text", required: true },
  ]);
  const [rules, setRules] = useState<FormConditionRule[]>([]);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const forms = useQuery({
    queryKey: ["forms", workspaceId],
    queryFn: () => listForms(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const customFieldsQuery = useQuery({
    queryKey: ["workspaceCustomFields", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: cfError } = await supabase
        .from("custom_field_definitions")
        .select("id, name, field_type")
        .eq("workspace_id", workspaceId)
        .order("name");
      if (cfError) throw new Error(cfError.message);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.name),
        fieldType: String(row.field_type),
      }));
    },
    enabled: Boolean(workspaceId),
  });

  const hierarchy = useWorkspaceHierarchy(workspaceId);
  const lists = (hierarchy.data?.lists ?? [])
    .filter((list) => !list.archivedAt)
    .map((list) => [list.id, list.name] as const);

  const handleFieldDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setFields((current) => {
      const oldIndex = current.findIndex((f) => f.id === String(active.id));
      const newIndex = current.findIndex((f) => f.id === String(over.id));
      if (oldIndex < 0 || newIndex < 0) return current;
      return arrayMove(current, oldIndex, newIndex);
    });
  };

  const addField = () => {
    setFields((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: `Field ${prev.length + 1}`,
        type: "text",
        required: false,
      },
    ]);
  };

  const addRule = () => {
    if (fields.length < 2) return;
    setRules((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        sourceFieldId: fields[0].id,
        operator: "equals",
        value: "",
        targetFieldId: fields[fields.length - 1].id,
      },
    ]);
  };

  return (
    <HubFrame
      title="Forms"
      subtitle="Build branded multi-field intake forms with conditional logic and custom-field mapping."
      error={error || (forms.error instanceof Error ? forms.error.message : "")}
    >
      {lists.length === 0 ? (
        <div className="mb-4 rounded-lg border border-amber-300/60 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          No active lists exist in this workspace yet. Create a Space and List first from{" "}
          <Link href={`/${workspaceId}/home`} className="font-semibold underline">
            Workspace Home
          </Link>{" "}
          to publish a form.
        </div>
      ) : null}

      <form
        data-testid="form-builder"
        className="mb-6 space-y-4 rounded-xl border border-cu-border bg-cu-surface p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          void createForm({
            workspaceId,
            listId,
            title,
            description,
            defaultPriority,
            branding: {
              accentColor,
              submitLabel: submitLabel.trim() || "Submit",
              successMessage: successMessage.trim() || "Task created.",
            },
            fields: fields.map((f) => ({
              ...f,
              label: f.label.trim() || "Field",
            })),
            rules,
          })
            .then(() => {
              setTitle("");
              setDescription("");
              setFields([{ id: crypto.randomUUID(), label: "Request", type: "text", required: true }]);
              setRules([]);
              return queryClient.invalidateQueries({ queryKey: ["forms", workspaceId] });
            })
            .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the form."));
        }}
      >
        <div className="grid gap-2 md:grid-cols-3">
          <input
            className={fieldClass}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Form title"
            aria-label="Form title"
          />
          <select
            className={fieldClass}
            value={listId}
            onChange={(event) => setListId(event.target.value)}
            aria-label="List"
            required
          >
            <option value="">Choose destination list</option>
            {lists.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            className={fieldClass}
            value={defaultPriority}
            onChange={(event) => setDefaultPriority(event.target.value)}
            aria-label="Default priority"
          >
            <option value="">Default priority (none)</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </div>

        <input
          className={`${fieldClass} w-full`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Form description shown to submitters (optional)"
          aria-label="Form description"
        />

        {/* Drag-and-drop fields */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cu-text">Form fields ({fields.length})</span>
            <button
              type="button"
              data-testid="form-add-field"
              onClick={addField}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text-secondary hover:bg-cu-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Add field
            </button>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleFieldDragEnd}>
            <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-1.5">
                {fields.map((field, index) => (
                  <SortableFieldRow
                    key={field.id}
                    field={field}
                    index={index}
                    customFields={customFieldsQuery.data ?? []}
                    canRemove={fields.length > 1}
                    onChange={(patch) =>
                      setFields((prev) =>
                        prev.map((item) => (item.id === field.id ? { ...item, ...patch } : item))
                      )
                    }
                    onRemove={() => {
                      setFields((prev) => prev.filter((item) => item.id !== field.id));
                      setRules((prev) =>
                        prev.filter((r) => r.sourceFieldId !== field.id && r.targetFieldId !== field.id)
                      );
                    }}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        {/* Conditional logic rules */}
        <div className="space-y-2 border-t border-cu-border pt-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cu-text">
              <GitBranch className="h-3.5 w-3.5 text-cu-accent-text" />
              Conditional visibility rules ({rules.length})
            </span>
            <button
              type="button"
              data-testid="form-add-rule"
              disabled={fields.length < 2}
              onClick={addRule}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Add rule
            </button>
          </div>
          {rules.map((rule, idx) => (
            <div
              key={rule.id}
              data-testid="form-builder-rule"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page p-2 text-xs"
            >
              <span className="text-cu-text-muted">Show</span>
              <select
                aria-label={`Rule target ${idx + 1}`}
                value={rule.targetFieldId}
                onChange={(e) =>
                  setRules((prev) =>
                    prev.map((r) => (r.id === rule.id ? { ...r, targetFieldId: e.target.value } : r))
                  )
                }
                className="h-7 rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
              >
                {fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label || "Field"}
                  </option>
                ))}
              </select>
              <span className="text-cu-text-muted">when</span>
              <select
                aria-label={`Rule source ${idx + 1}`}
                value={rule.sourceFieldId}
                onChange={(e) =>
                  setRules((prev) =>
                    prev.map((r) => (r.id === rule.id ? { ...r, sourceFieldId: e.target.value } : r))
                  )
                }
                className="h-7 rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
              >
                {fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label || "Field"}
                  </option>
                ))}
              </select>
              <select
                aria-label={`Rule operator ${idx + 1}`}
                value={rule.operator}
                onChange={(e) =>
                  setRules((prev) =>
                    prev.map((r) =>
                      r.id === rule.id
                        ? { ...r, operator: e.target.value as FormConditionRule["operator"] }
                        : r
                    )
                  )
                }
                className="h-7 rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
              >
                <option value="equals">equals</option>
                <option value="not_equals">not equals</option>
                <option value="contains">contains</option>
                <option value="is_checked">is checked</option>
              </select>
              {rule.operator !== "is_checked" ? (
                <input
                  aria-label={`Rule value ${idx + 1}`}
                  value={rule.value}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r) => (r.id === rule.id ? { ...r, value: e.target.value } : r))
                    )
                  }
                  placeholder="Match value"
                  className="h-7 w-32 rounded border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                />
              ) : null}
              <button
                type="button"
                aria-label="Remove rule"
                onClick={() => setRules((prev) => prev.filter((r) => r.id !== rule.id))}
                className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border text-cu-text-muted hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Branding */}
        <div className="flex flex-wrap items-center gap-3 border-t border-cu-border pt-3 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-cu-text">
            <Palette className="h-3.5 w-3.5 text-cu-accent-text" />
            Branding
          </span>
          <label className="inline-flex items-center gap-1.5 text-cu-text-secondary">
            Accent
            <input
              type="color"
              aria-label="Brand accent color"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border border-cu-border bg-transparent"
            />
          </label>
          <input
            className="h-7 w-36 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
            value={submitLabel}
            onChange={(e) => setSubmitLabel(e.target.value)}
            placeholder="Submit label"
            aria-label="Submit button label"
          />
          <input
            className="h-7 min-w-[180px] flex-1 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
            value={successMessage}
            onChange={(e) => setSuccessMessage(e.target.value)}
            placeholder="Confirmation message"
            aria-label="Success message"
          />
          <PrimaryButton type="submit">Publish form</PrimaryButton>
        </div>
      </form>

      {(forms.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No forms"
          body="Publish a form once a list exists."
          label="Refresh"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ["forms", workspaceId] })}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {(forms.data ?? []).map((form) => (
            <li
              key={form.id}
              data-testid="form-card"
              className="rounded-lg border border-cu-border bg-cu-surface p-3.5 text-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-cu-text">{form.title}</p>
                  {form.description ? (
                    <p className="mt-0.5 line-clamp-1 text-xs text-cu-text-muted">{form.description}</p>
                  ) : null}
                </div>
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-cu-border"
                  style={{ backgroundColor: form.branding.accentColor || "#5F55EE" }}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-cu-text-muted">
                <span>{form.fields.length} fields</span>
                <span>·</span>
                <span>{form.rules.length} rules</span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-cu-border pt-2">
                <a
                  className="inline-flex items-center gap-1 truncate text-xs font-medium text-cu-accent-text hover:underline"
                  href={`/f/${form.publicToken}`}
                >
                  /f/{form.publicToken}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const full = `${window.location.origin}/f/${form.publicToken}`;
                    void navigator.clipboard?.writeText(full);
                    setCopiedId(form.id);
                    setTimeout(() => setCopiedId(""), 1500);
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                >
                  <Copy className="h-3 w-3" />
                  {copiedId === form.id ? "Copied" : "Copy link"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </HubFrame>
  );
}
