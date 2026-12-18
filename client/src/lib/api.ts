import { QueryClient, useMutation, type QueryFunction } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "@/hooks/use-toast";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body !== undefined || method !== "GET" ? { "Content-Type": "application/json" } : undefined,
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Something went wrong. Please try again.");
  return data;
}

const getQuery: QueryFunction = ({ queryKey }) => api("GET", queryKey.join(""));

export const queryClient = new QueryClient({
  defaultOptions: {
    // Live data arrives over the socket (F7), so no polling and no refetch on focus.
    queries: { queryFn: getQuery, staleTime: Infinity, refetchOnWindowFocus: false, retry: 1 },
  },
});

/** A server action. No optimistic updates (F4): the screen changes when the server confirms and pushes. */
export function useAction<V = void>(fn: (v: V) => Promise<unknown>, opts: { success?: string; onDone?: (out: any) => void } = {}) {
  return useMutation({
    mutationFn: fn,
    onSuccess: (out) => {
      if (opts.success) toast({ title: opts.success });
      opts.onDone?.(out);
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });
}

/**
 * One socket per page. The server sends query keys to refetch. On every (re)connect everything is refetched,
 * so a phone that slept or lost Wi-Fi catches up.
 */
export function useLive(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket, stopped = false, retry = 1000, first = true;
    const open = () => {
      ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      ws.onopen = () => { retry = 1000; if (!first) queryClient.invalidateQueries(); first = false; };
      ws.onmessage = (e) => {
        for (const key of JSON.parse(e.data) as string[]) queryClient.invalidateQueries({ queryKey: [key] });
      };
      ws.onclose = () => { if (!stopped) setTimeout(open, (retry = Math.min(retry * 2, 15_000))); };
    };
    open();
    return () => { stopped = true; ws.close(); };
  }, [enabled]);
}

export const orderNo = (n: number) => `#${String(n).padStart(3, "0")}`;
export const tokens = (n: number) => `${n} ${Math.abs(n) === 1 ? "token" : "tokens"}`;
