// Newsroom fields that must never reach a public reader.
const INTERNAL_FIELDS = [
  "editorialNotes", "factChecked", "legalCleared", "assignedTo", "dueDate",
  "copyEditedBy", "copyEditedAt", "scheduledAt",
] as const;

export function toPublicProject<T extends Record<string, any>>(project: T): Omit<T, (typeof INTERNAL_FIELDS)[number]> {
  const copy: Record<string, any> = { ...project };
  for (const field of INTERNAL_FIELDS) delete copy[field];
  return copy as Omit<T, (typeof INTERNAL_FIELDS)[number]>;
}
