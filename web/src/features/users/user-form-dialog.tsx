import type { Role, User, Zone } from "@pothole/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { errorMessage, isApiError } from "@/api/client";
import { createUser, updateUser } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";

/** Create when `user` is null, edit otherwise. Remount with a new `key` to reset the form. */
export function UserFormDialog({ open, onOpenChange, user, zones }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  user: User | null;
  zones: Zone[];
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "CREW");
  const [zoneId, setZoneId] = useState(user?.zoneId ?? "");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () =>
      user
        ? updateUser(user.id, { name: name.trim(), role, zoneId: zoneId || null, ...(password ? { password } : {}) })
        : createUser({ name: name.trim(), email, password, role, zoneId: zoneId || null }),
    onSuccess: (saved) => {
      toast.success(user ? `${saved.name} updated` : `${saved.name} created`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
      onOpenChange(false);
    },
    onError: (error) => {
      setFieldErrors(isApiError(error) ? error.fields : {});
      toast.error(errorMessage(error));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFieldErrors({});
    save.mutate();
  }

  const fieldError = (field: string) =>
    fieldErrors[field] ? <p className="text-xs text-destructive">{fieldErrors[field]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{user ? `Edit ${user.name}` : "New user"}</DialogTitle>
            <DialogDescription>Crew members only see potholes assigned to them and must belong to a zone.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="user-name">Name</Label>
            <Input id="user-name" required value={name} onChange={(e) => setName(e.target.value)} />
            {fieldError("name")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-email">Email</Label>
            <Input id="user-email" type="email" required disabled={user !== null} value={email} onChange={(e) => setEmail(e.target.value)} />
            {fieldError("email")}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="user-role">Role</Label>
              <NativeSelect id="user-role" className="w-full" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <NativeSelectOption value="CREW">Crew</NativeSelectOption>
                <NativeSelectOption value="ADMIN">Admin</NativeSelectOption>
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-zone">Zone</Label>
              <NativeSelect id="user-zone" className="w-full" required={role === "CREW"} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                <NativeSelectOption value="">No zone</NativeSelectOption>
                {zones.map((z) => (
                  <NativeSelectOption key={z.id} value={z.id}>{z.name}</NativeSelectOption>
                ))}
              </NativeSelect>
              {fieldError("zoneId")}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-password">{user ? "New password (leave blank to keep)" : "Password"}</Label>
            <Input
              id="user-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required={user === null}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {fieldError("password")}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{user ? "Save" : "Create"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
