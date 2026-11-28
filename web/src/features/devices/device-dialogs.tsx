import type { DeviceWithKey } from "@pothole/shared";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/api/client";
import { createDevice } from "@/api/endpoints";

export function RegisterDeviceDialog({ open, onOpenChange, onRegistered }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onRegistered(result: DeviceWithKey): void;
}) {
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => createDevice({ name: name.trim() }),
    onSuccess: (result) => {
      setName("");
      onRegistered(result);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Register device</DialogTitle>
            <DialogDescription>Give the ESP Mosaico unit a name you will recognise, such as the vehicle plate.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="device-name">Name</Label>
            <Input id="device-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={create.isPending || !name.trim()}>Register</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows a freshly issued device key. It cannot be retrieved again after closing. */
export function DeviceKeyDialog({ result, onClose }: { result: DeviceWithKey | null; onClose(): void }) {
  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.apiKey);
      toast.success("Key copied");
    } catch {
      toast.error("Copy failed. Select the key and copy it manually.");
    }
  }

  return (
    <Dialog open={result !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Device key for {result?.device.name}</DialogTitle>
          <DialogDescription>Flash this key into the device as the X-Device-Key header value.</DialogDescription>
        </DialogHeader>
        <code className="block break-all rounded-md bg-muted p-3 font-mono text-sm">{result?.apiKey}</code>
        <Alert>
          <AlertDescription>This key is shown only once. Store it now; you can rotate it later if it is lost.</AlertDescription>
        </Alert>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>Copy key</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
