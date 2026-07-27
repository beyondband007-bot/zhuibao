import "server-only";

import { randomBytes } from "crypto";

interface ImportSession {
  expiresAt: number;
}

const SESSION_TTL_MS = 10 * 60 * 1000;

type GlobalWithImportSessions = typeof globalThis & {
  __clipforgeBrowserImportSessions?: Map<string, ImportSession>;
};

function sessions(): Map<string, ImportSession> {
  const target = globalThis as GlobalWithImportSessions;
  if (!target.__clipforgeBrowserImportSessions) {
    target.__clipforgeBrowserImportSessions = new Map();
  }
  return target.__clipforgeBrowserImportSessions;
}

function pruneExpired(now = Date.now()): void {
  for (const [token, session] of sessions()) {
    if (session.expiresAt <= now) sessions().delete(token);
  }
}

export function issueBrowserImportToken(): { token: string; expiresAt: string } {
  const now = Date.now();
  pruneExpired(now);
  const token = randomBytes(24).toString("base64url");
  const expiresAt = now + SESSION_TTL_MS;
  sessions().set(token, { expiresAt });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function consumeBrowserImportToken(token: string): boolean {
  const now = Date.now();
  pruneExpired(now);
  const session = sessions().get(token);
  if (!session || session.expiresAt <= now) return false;
  sessions().delete(token);
  return true;
}
