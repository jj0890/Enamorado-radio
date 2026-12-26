import AdminShell from "@/components/admin/AdminShell";

const PLACES = [
  { what: "Articles, accounts, schedules and everything else in the database",
    how: "Your database provider's point-in-time restore or branches, plus a scheduled dump stored somewhere else." },
  { what: "Uploaded recordings, artwork and photographs",
    how: "Snapshots of the server's upload volume, taken on the same schedule." },
  { what: "Photographs added in the article editor, once cloud storage is set up",
    how: "Versioning on the storage bucket." },
];

export default function AdminBackups({ onLogout }: { onLogout: () => void }) {
  return (
    <AdminShell title="Backups" subtitle="Where your work is protected" onLogout={onLogout}>
      <div className="max-w-2xl space-y-6 text-gray-800">
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900">
          <strong>This app does not back up your data, and cannot restore it.</strong> Backups have to be switched on
          where the data is kept. Until someone has done that and tried a restore, assume there is no backup.
        </p>
        <ul className="space-y-4">
          {PLACES.map(place => (
            <li key={place.what} className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="font-semibold text-gray-900">{place.what}</p>
              <p className="mt-1 text-sm text-gray-600">{place.how}</p>
            </li>
          ))}
        </ul>
        <p className="text-sm text-gray-600">The steps for restoring are in DEPLOYMENT.md, section 9.</p>
      </div>
    </AdminShell>
  );
}
