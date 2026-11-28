import type { DashboardStats } from "@pothole/shared";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { STATUS_LABEL } from "@/lib/labels";

const reportsConfig = { count: { label: "Reports", color: "var(--chart-1)" } } satisfies ChartConfig;
const zoneConfig = { count: { label: "Open potholes", color: "var(--chart-2)" } } satisfies ChartConfig;
const statusConfig = { count: { label: "Potholes", color: "var(--chart-3)" } } satisfies ChartConfig;

export function DashboardCharts({ stats }: { stats: DashboardStats }) {
  const statusData = stats.statusBreakdown.map((s) => ({ status: STATUS_LABEL[s.status], count: s.count }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Reports per day</CardTitle>
          <CardDescription>Device reports received over the last 30 days</CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={reportsConfig} className="h-56 w-full">
            <BarChart data={stats.reportsPerDay}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={16} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Open potholes by zone</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={zoneConfig} className="h-56 w-full">
            <BarChart data={stats.openByZone} layout="vertical" margin={{ left: 8 }}>
              <XAxis type="number" allowDecimals={false} hide />
              <YAxis type="category" dataKey="zoneName" width={110} tickLine={false} axisLine={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Status breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={statusConfig} className="h-56 w-full">
            <BarChart data={statusData}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="status" tickLine={false} axisLine={false} interval={0} angle={-30} textAnchor="end" height={50} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--color-count)" radius={3} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </div>
  );
}
