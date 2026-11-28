import type { User } from "@pothole/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/api/client";
import { listUsers, listZones, updateUser } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { UserFormDialog } from "./user-form-dialog";

export function UsersPage() {
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: queryKeys.users, queryFn: listUsers });
  const zones = useQuery({ queryKey: queryKeys.zones, queryFn: listZones });
  const [editing, setEditing] = useState<User | "new" | null>(null);

  const toggleActive = useMutation({
    mutationFn: (u: User) => updateUser(u.id, { active: !u.active }),
    onSuccess: (u) => {
      toast.success(`${u.name} ${u.active ? "reactivated" : "deactivated"}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const zoneName = (id: string | null) => zones.data?.find((z) => z.id === id)?.name ?? "—";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Users</h1>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon />
          New user
        </Button>
      </div>
      {users.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(users.error)}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Zone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(users.data ?? []).map((u) => (
                <TableRow key={u.id} className={u.active ? undefined : "text-muted-foreground"}>
                  <TableCell className="font-medium">{u.name}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>{u.role === "ADMIN" ? "Admin" : "Crew"}</TableCell>
                  <TableCell>{zoneName(u.zoneId)}</TableCell>
                  <TableCell>{u.active ? <Badge variant="outline">Active</Badge> : <Badge variant="secondary">Deactivated</Badge>}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => setEditing(u)}>Edit</Button>
                    <Button size="sm" variant={u.active ? "destructive" : "secondary"} disabled={toggleActive.isPending} onClick={() => toggleActive.mutate(u)}>
                      {u.active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <UserFormDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        user={editing === "new" ? null : editing}
        zones={zones.data ?? []}
      />
    </div>
  );
}
