import AdminShell from "@/components/admin/AdminShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStation } from "@/lib/station";

interface AdminSettingsProps { onLogout: () => void; currentUser?: string }

const MODES = {
  off: "Off: nothing is uploaded, scheduled or controlled",
  simulated: "Simulated: a stand-in station, nothing is broadcast",
  test: "Test station",
  live: "Live station",
};

export default function AdminSettings({ onLogout, currentUser = "admin" }: AdminSettingsProps) {
  const station = useStation();
  const row = (label: string, value: string) => (
    <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-gray-50 rounded border border-gray-200">
      <span className="text-sm font-medium">{label}</span>
      <span className="text-sm text-gray-600 break-all">{value}</span>
    </div>
  );

  return (
    <AdminShell title="Settings" subtitle="Configure system settings" breadcrumbs={[{ label: "Settings" }]}
      currentUser={currentUser} userRole="admin" onLogout={onLogout}>
      <div className="max-w-4xl">
        <Card className="bg-white border-gray-200">
          <CardHeader><CardTitle>Station connection</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {station && <>
              {row("Mode", MODES[station.mode])}
              {row("Changes to the station", station.refusal ?? "Allowed")}
              {row("Station address", station.adminUrl ?? "None")}
              {row("Listener stream", station.streamConfigured ? "Configured" : "Not configured")}
            </>}
            <p className="text-sm text-gray-500 pt-2">
              These are set on the server (STATION_MODE and the AZURACAST_ settings; see DEPLOYMENT.md), not here,
              so that a copy of the database can never point another server at the live station.
            </p>
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
