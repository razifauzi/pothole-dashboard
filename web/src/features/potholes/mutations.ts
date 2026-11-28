import type { BulkTransitionRequest, TransitionRequest } from "@pothole/shared";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { addNote, bulkTransition, transitionPothole } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { shortId } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/labels";

/** Refresh every pothole list/detail/audit query and the dashboard. */
export function invalidatePotholeData(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.potholes.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
}

export function useTransitionPothole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & TransitionRequest) => transitionPothole(id, body),
    onSuccess: (pothole) => {
      toast.success(`Pothole ${shortId(pothole.id)} is now ${STATUS_LABEL[pothole.status].toLowerCase()}`);
      invalidatePotholeData(queryClient);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useBulkTransition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkTransitionRequest) => bulkTransition(body),
    onSuccess: ({ updated, failed }) => {
      if (updated.length > 0) toast.success(`${updated.length} pothole${updated.length === 1 ? "" : "s"} updated`);
      if (failed.length > 0) toast.warning(`${failed.length} could not be changed`, { description: failed[0]!.message });
      invalidatePotholeData(queryClient);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useAddNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text, photo }: { id: string; text: string; photo?: File }) => addNote(id, { text, photo }),
    onSuccess: () => invalidatePotholeData(queryClient),
    onError: (error) => toast.error(errorMessage(error)),
  });
}
