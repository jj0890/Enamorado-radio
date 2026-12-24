// The one definition of the editorial workflow, used by the server and every screen.

export const STATUSES = [
  "planning", "in-progress", "in-review", "changes-requested", "copy-edit", "ready", "published", "featured",
] as const;
export type WorkflowStatus = (typeof STATUSES)[number];

export const STATUS_META: Record<WorkflowStatus, { label: string; dot: string; chip: string }> = {
  "planning":          { label: "Planning",          dot: "bg-gray-500",   chip: "bg-gray-100 text-gray-700" },
  "in-progress":       { label: "In Progress",       dot: "bg-blue-500",   chip: "bg-blue-50 text-blue-700" },
  "in-review":         { label: "In Review",         dot: "bg-amber-500",  chip: "bg-amber-50 text-amber-800" },
  "changes-requested": { label: "Changes Requested", dot: "bg-red-500",    chip: "bg-red-50 text-red-700" },
  "copy-edit":         { label: "Copy Edit",         dot: "bg-orange-500", chip: "bg-orange-50 text-orange-700" },
  "ready":             { label: "Ready",             dot: "bg-teal-500",   chip: "bg-teal-50 text-teal-700" },
  "published":         { label: "Published",         dot: "bg-green-500",  chip: "bg-green-50 text-green-700" },
  "featured":          { label: "Featured",          dot: "bg-purple-500", chip: "bg-purple-50 text-purple-700" },
};

export const isStatus = (value: unknown): value is WorkflowStatus => STATUSES.includes(value as WorkflowStatus);
export const isLive = (status: string) => status === "published" || status === "featured";

/** While an article is in one of these, its writer may change it. */
export const writerCanEdit = (status: string) =>
  status === "planning" || status === "in-progress" || status === "changes-requested";

const WRITER_MOVES: Partial<Record<WorkflowStatus, WorkflowStatus[]>> = {
  "planning": ["in-progress", "in-review"],
  "in-progress": ["in-review"],
  "changes-requested": ["in-progress", "in-review"],
  "in-review": ["in-progress"], // take it back before an editor has acted
};

/** Why a move is refused, or null when it is allowed. Ownership is checked separately. */
export function transitionError(role: string, from: string, to: string): string | null {
  if (!isStatus(to)) return "Unknown status";
  if (from === to) return `It is already ${STATUS_META[to].label.toLowerCase()}`;
  if (role === "admin") return null;
  if (role === "editor") {
    return isLive(from) || isLive(to) ? "Only admins can publish, feature or unpublish" : null;
  }
  return WRITER_MOVES[from as WorkflowStatus]?.includes(to) ? null : "Your role can't make that change";
}
