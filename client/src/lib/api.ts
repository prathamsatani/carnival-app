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
 * so a phone that slept or lost Wi-Fi catches up. `who` names the signed-in person (null: nobody): the server
 * picks a socket's channels when it connects, so a new person gets a new socket.
 */
export function useLive(who: string | null) {
  useEffect(() => {
    if (!who) return;
    let ws: WebSocket, stopped = false, retry = 1000, first = true, timer: ReturnType<typeof setTimeout>;
    const open = () => {
      clearTimeout(timer);
      const s = ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      s.onopen = () => { retry = 1000; if (!first) queryClient.invalidateQueries(); first = false; };
      s.onmessage = (e) => {
        for (const key of JSON.parse(e.data) as string[]) queryClient.invalidateQueries({ queryKey: [key] });
      };
      // Only the current socket reconnects: one replaced on wake closes quietly. Any later socket catches up,
      // even when this one never opened.
      s.onclose = () => {
        first = false;
        if (!stopped && s === ws) timer = setTimeout(open, (retry = Math.min(retry * 2, 15_000)));
      };
    };
    // A phone that slept or a laptop that changed networks can keep a dead socket that still reads as open, and
    // pushes sent meanwhile are lost. On wake start a fresh socket; its onopen refetches what's on screen.
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      first = false;
      const old = ws;
      open();
      old.close();
    };
    open();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      ws.close();
    };
  }, [who]);
}

export const orderNo = (n: number) => `#${String(n).padStart(3, "0")}`;
export const tokens = (n: number) => `${n} ${Math.abs(n) === 1 ? "token" : "tokens"}`;
