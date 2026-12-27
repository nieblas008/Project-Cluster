import type { Avatar, OfficeMap, Role, WorkspaceSettings } from "@cluster/shared";
import { useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...options,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...options.headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("offline", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? data?.code ?? "server", res.status);
  return data as T;
}

export type Account = { id: string; name: string; email: string };
export type Entry = {
  workspace: { id: string; slug: string; name: string; map: OfficeMap; settings: WorkspaceSettings };
  me: { id: string; role: Role; name: string; avatar: Avatar; deskId: string | null; autoLock: boolean };
  ticket: string;
};
export type Member = { id: string; name: string; email?: string; role: Role; active: boolean; deskId: string | null };
export type InviteKind = "member" | "guest" | "meeting";
export type InviteInfo = {
  kind: InviteKind;
  workspace: { slug: string; name: string };
  areaId: string | null;
  guests: boolean;
  hosts: { id: string; name: string }[];
};

export const api = {
  config: () => call<{ media: boolean; openSignup: boolean }>("GET", "/config"),
  session: () => call<{ user: Account } | null>("GET", "/auth/get-session").then((s) => s?.user ?? null),
  signIn: (email: string, password: string) => call("POST", "/auth/sign-in/email", { email, password }),
  signUp: (name: string, email: string, password: string, invite?: string) =>
    call("POST", "/auth/sign-up/email", { name, email, password }, invite ? { headers: { "x-invite": invite } } : {}),
  signOut: () => call("POST", "/auth/sign-out", {}),
  workspaces: () => call<{ slug: string; name: string; role: Role }[]>("GET", "/workspaces"),
  createWorkspace: (body: { name: string; layout: string; theme: string; size: string; lang: string }) =>
    call<{ slug: string }>("POST", "/workspaces", body),
  enter: (slug: string, body: { pass?: string; goTo?: string }) => call<Entry>("POST", `/w/${slug}/enter`, body),
  members: (slug: string) => call<Member[]>("GET", `/w/${slug}/members`),
  updateMember: (slug: string, id: string, change: { role?: Role; active?: boolean }) =>
    call("PATCH", `/w/${slug}/members/${encodeURIComponent(id)}`, change),
  updateSettings: (slug: string, change: Partial<WorkspaceSettings>) =>
    call<WorkspaceSettings>("PATCH", `/w/${slug}/settings`, change),
  invite: (slug: string, kind: InviteKind, options: { areaId?: string; fresh?: boolean } = {}) =>
    call<{ token: string; expiresAt: string }>("POST", `/w/${slug}/invites`, { kind, ...options }),
  inviteInfo: (token: string) => call<InviteInfo>("GET", `/invites/${token}`),
  acceptInvite: (token: string) => call<{ slug: string }>("POST", `/invites/${token}/accept`, {}),
  checkin: (token: string, name: string, host: string, signal: AbortSignal) =>
    call<{ slug: string; pass: string; goTo: string }>("POST", `/invites/${token}/checkin`, { name, host }, { signal }),
};

export type Loaded<T> = { state: "loading" } | { state: "error"; code: string } | { state: "ready"; data: T };

/** Loads something when the component appears or when `deps` change. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): [Loaded<T>, () => void] {
  const [result, setResult] = useState<Loaded<T>>({ state: "loading" });
  const [turn, setTurn] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the caller decides when to load again.
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setResult({ state: "ready", data }),
      (error) => current && setResult({ state: "error", code: error instanceof ApiError ? error.code : "server" }),
    );
    return () => {
      current = false;
    };
  }, [...deps, turn]);
  return [result, () => setTurn((n) => n + 1)];
}
