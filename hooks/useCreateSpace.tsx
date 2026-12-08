import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createSpace } from "@/app/server-actions/space/createSpace";
import { useWorkspaceFormContext } from "@/context/FormProviders/WorkspaceFormProvider";
import useGetCurrentWorkspace from "./useGetCurrentWorkspace";

export const useCreateSpace = () => {
  const queryClient = useQueryClient();
  const { formData } = useWorkspaceFormContext();
  const { workspaceId } = useGetCurrentWorkspace();

  return useMutation({
    mutationFn: async () => {
      if (!workspaceId) throw new Error("Workspace is undefined");
      await createSpace(formData, workspaceId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["spaces"] });
      if (workspaceId) {
        queryClient.invalidateQueries({ queryKey: ["hierarchy", workspaceId] });
      }
    },
    onError: (error: unknown) => {
      console.error("Error creating space:", error);
    },
  });
};
