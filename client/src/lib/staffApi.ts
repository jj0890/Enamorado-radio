/** fetch for staff screens: sends the session cookie and surfaces the server's own error message. */
export async function staffApi<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, data });
  return data as T;
}

export interface Whoami { id?: number; role: string | null; radioRole?: string | null; user?: string; displayName?: string; isAdmin: boolean }
export const whoamiQuery = {
  queryKey: ["/api/admin/whoami"],
  queryFn: () => staffApi<Whoami>("GET", "/api/admin/whoami"),
  staleTime: 60_000,
};
