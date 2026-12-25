import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { staffApi } from "@/lib/staffApi";

interface Inbox {
  unread: number;
  items: { id: number; message: string; link: string | null; readAt: string | null; createdAt: string }[];
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data } = useQuery<Inbox>({
    queryKey: ["/api/staff/notifications"],
    queryFn: () => staffApi("GET", "/api/staff/notifications"),
    refetchInterval: 30_000,
    refetchOnMount: "always",
  });
  const read = useMutation({
    mutationFn: (ids?: number[]) => staffApi("POST", "/api/staff/notifications/read", ids ? { ids } : {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/staff/notifications"] }),
  });
  const unread = data?.unread ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="relative" aria-label={`Notifications, ${unread} unread`}>
          <Bell className="w-4 h-4" />
          {unread > 0 && (
            <span data-testid="unread-count" className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[10px] leading-4">{unread}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between px-4 py-2 border-b">
          <span className="text-sm font-semibold">Notifications</span>
          {unread > 0 && <button className="text-xs underline" onClick={() => read.mutate(undefined)}>Mark all read</button>}
        </div>
        <ul data-testid="notification-list" className="max-h-80 overflow-y-auto">
          {!data?.items.length && <li className="px-4 py-6 text-sm text-gray-500 text-center">Nothing yet.</li>}
          {data?.items.map(item => (
            <li key={item.id}>
              <button
                className={`w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 ${item.readAt ? "text-gray-500" : "font-medium"}`}
                onClick={() => {
                  if (!item.readAt) read.mutate([item.id]);
                  setOpen(false);
                  if (item.link) setLocation(item.link);
                }}>
                <span className="block text-sm">{item.message}</span>
                <span className="block text-xs text-gray-400 font-normal">{new Date(item.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
