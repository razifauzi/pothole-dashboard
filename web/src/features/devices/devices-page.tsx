import type { Device, DeviceWithKey } from "@pothole/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/api/client";
import { listDevices, rotateDeviceKey, updateDevice } from "@/api/endpoints";
import { queryKeys } from "@/api/query-keys";
import { formatAge } from "@/lib/format";
import { DeviceKeyDialog, RegisterDeviceDialog } from "./device-dialogs";

function DeviceStatus({ device }: { device: Device }) {
  if (!device.active) return <Badge variant="secondary">Disabled</Badge>;
  return device.online ? (
    <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300">Online</Badge>
  ) : (
    <Badge variant="outline" className="border-red-300 text-red-700 dark:border-red-900 dark:text-red-300">Offline</Badge>
  );
}

export function DevicesPage() {
  const queryClient = useQueryClient();
  const devices = useQuery({ queryKey: queryKeys.devices, queryFn: listDevices });
  const [registerOpen, setRegisterOpen] = useState(false);
  const [issued, setIssued] = useState<DeviceWithKey | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.devices });

  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => updateDevice(id, { active }),
    onSuccess: (d) => {
      toast.success(`${d.name} ${d.active ? "enabled" : "disabled"}`);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const rotate = useMutation({
    mutationFn: (id: string) => rotateDeviceKey(id),
    onSuccess: (result) => {
      setIssued(result);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function confirmRotate(device: Device) {
    if (window.confirm(`Rotate the key for ${device.name}? The old key stops working immediately.`)) rotate.mutate(device.id);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Devices</h1>
          <p className="text-sm text-muted-foreground">A device is offline after 30 minutes without a report or heartbeat.</p>
        </div>
        <Button onClick={() => setRegisterOpen(true)}>
          <PlusIcon />
          Register device
        </Button>
      </div>
      {devices.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(devices.error)}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>Firmware</TableHead>
                <TableHead className="text-right">Battery</TableHead>
                <TableHead className="text-right">Reports (24 h)</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(devices.data ?? []).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.name}</TableCell>
                  <TableCell><DeviceStatus device={d} /></TableCell>
                  <TableCell>{d.lastSeenAt ? formatAge(d.lastSeenAt) : "Never"}</TableCell>
                  <TableCell>{d.firmwareVersion ?? "—"}</TableCell>
                  <TableCell className={d.batteryPct !== null && d.batteryPct < 20 ? "text-right text-red-600" : "text-right"}>
                    {d.batteryPct === null ? "—" : `${d.batteryPct}%`}
                  </TableCell>
                  <TableCell className="text-right">{d.reports24h}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" disabled={rotate.isPending} onClick={() => confirmRotate(d)}>Rotate key</Button>
                    <Button size="sm" variant={d.active ? "destructive" : "secondary"} disabled={setActive.isPending} onClick={() => setActive.mutate({ id: d.id, active: !d.active })}>
                      {d.active ? "Disable" : "Enable"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <RegisterDeviceDialog
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onRegistered={(result) => {
          setRegisterOpen(false);
          setIssued(result);
          refresh();
        }}
      />
      <DeviceKeyDialog result={issued} onClose={() => setIssued(null)} />
    </div>
  );
}
