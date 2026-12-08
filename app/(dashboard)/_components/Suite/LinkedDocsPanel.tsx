"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { findTaskLocation } from "@/lib/supabase/data";
import { getDoc } from "@/lib/supabase/docs";
import { listLinkedDocs } from "@/lib/supabase/suite";

export function LinkedDocsPanel() {
  const params = useParams();
  const taskId = String(params.taskId ?? "");
  const location = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const links = useQuery({
    queryKey: ["linkedDocs", taskId],
    queryFn: () => listLinkedDocs(taskId),
    enabled: Boolean(taskId),
  });
  const docs = useQuery({
    queryKey: ["linkedDocTitles", (links.data ?? []).map((link) => link.docId).join(",")],
    queryFn: async () => {
      const rows = await Promise.all((links.data ?? []).map(async (link) => {
        const doc = await getDoc(link.docId);
        return { id: link.docId, title: doc?.title ?? "Doc" };
      }));
      return rows;
    },
    enabled: Boolean(links.data?.length),
  });

  return (
    <div className="border-b border-gray-200 px-3 py-2 text-xs">
      <p className="font-medium text-gray-700">Linked docs</p>
      {links.error ? <p className="text-red-600">{links.error.message}</p> : null}
      {(docs.data ?? []).length === 0 ? (
        <p className="text-gray-500">No docs linked yet.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {(docs.data ?? []).map((doc) => (
            <li key={doc.id}>
              <Link
                href={location.data?.workspaceId ? `/${location.data.workspaceId}/docs/${doc.id}` : "#"}
                className="text-violet-700"
              >
                {doc.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
