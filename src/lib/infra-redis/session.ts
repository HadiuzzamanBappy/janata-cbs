import "server-only";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { clientConfig } from "@/lib/core-config";
import { serverConfig } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import type { CurrentUser } from "@/lib/data-schemas";
import {
  dropActiveSessionId,
  dropSession,
  loadActiveSessionId,
  loadSession,
  type SessionData,
  saveActiveSessionId,
  saveSession,
  sessionTtl,
  sessionTtlSeconds,
} from "./session-store";

const sessionLogger = logger.withContext("SESSION");

type SessionPatch = Partial<Omit<SessionData, "createdAt" | "currUser">> & {
  currUser?: Partial<CurrentUser>;
};

const COOKIE_NAME = clientConfig.storage.cookies.sid;

/** Options for the session cookies set below (HTTP-only). */
const COOKIE_OPTS = {
  httpOnly: true,
  secure: !serverConfig.isDev && serverConfig.useHttps,
  sameSite: "lax" as const,
  path: "/",
};

async function currentSessionId(): Promise<string | null> {
  try {
    const store = await cookies();
    return store.get(COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Public Session Lifecycle API                                               */
/* -------------------------------------------------------------------------- */

/**
 * Creates a new session in Redis and sets the HTTP-only opaque cookie.
 */
export async function createSession(
  data: Omit<SessionData, "createdAt" | "lastActiveAt">,
): Promise<string> {
  const store = await cookies();
  const oldId = store.get(COOKIE_NAME)?.value;

  // 1. Single Active Login: Invalidate any prior active session for this user across all devices
  const ttlSeconds = sessionTtlSeconds(data.currUser);
  const existingSessionId = await loadActiveSessionId(data.userId, ttlSeconds);

  if (existingSessionId) {
    sessionLogger.info(
      `Revoking previous active session ${existingSessionId} for user ${data.userId} to enforce single login`,
    );
    await dropSession(existingSessionId);
  }

  // Also clean up old session from current cookie if it differed
  if (oldId && oldId !== existingSessionId) {
    await dropSession(oldId);
  }

  const id = randomUUID();
  const now = Date.now();
  const payload: SessionData = { ...data, createdAt: now, lastActiveAt: now };

  await saveSession(id, payload);

  // 2. Index this session as the user's active session
  await saveActiveSessionId(data.userId, id, ttlSeconds);

  // Session cookie: omit maxAge so the cookie persists for the active browser session.
  // Redis TTL and session.lastActiveAt strictly govern the sliding inactivity window.
  store.set(COOKIE_NAME, id, COOKIE_OPTS);

  if (payload.currUser.initLogin) {
    store.set(clientConfig.storage.cookies.initLogin, "true", COOKIE_OPTS);
  } else {
    store.delete(clientConfig.storage.cookies.initLogin);
  }

  return id;
}

/**
 * Reads the session from Redis (or in-memory fallback) and validates the inactivity window.
 */
export async function getSession(): Promise<SessionData | null> {
  const id = await currentSessionId();
  if (!id) return null;

  const session = await loadSession(id);
  if (!session) return null;
  const ttlSeconds = sessionTtl(session);

  // Single Active Login Check: Ensure this session is still the active session for this user
  const activeSessionId = await loadActiveSessionId(session.userId, ttlSeconds);

  if (activeSessionId && activeSessionId !== id) {
    sessionLogger.warn(
      `Session ${id} superseded: user ${session.userId} has logged in from another browser or device`,
    );
    await dropSession(id);
    return null;
  }

  const maxInactiveMs = ttlSeconds * 1000;
  const now = Date.now();

  if (session.lastActiveAt && now - session.lastActiveAt > maxInactiveMs) {
    const timeoutMin = Math.floor(ttlSeconds / 60);
    sessionLogger.warn(`Session ${id} expired due to inactivity (> ${timeoutMin}m)`);
    await dropSession(id);
    if (activeSessionId === id) await dropActiveSessionId(session.userId);
    return null;
  }

  session.lastActiveAt = now;
  await saveSession(id, session);

  // Refresh user session index TTL alongside active session
  await saveActiveSessionId(session.userId, id, ttlSeconds);

  return session;
}

/**
 * Utility to extract a single property from the current session.
 */
export async function getFromSession<K extends keyof SessionData>(
  key: K,
): Promise<SessionData[K] | null> {
  const session = await getSession();
  return session ? session[key] : null;
}

/**
 * Patches the existing active session while preserving remaining TTL.
 */
async function updateSession(patch: SessionPatch): Promise<SessionData | null> {
  const id = await currentSessionId();
  if (!id) return null;

  const session = await getSession();
  if (!session) return null;

  const next: SessionData = {
    ...session,
    ...patch,
    createdAt: session.createdAt,
    currUser: patch.currUser ? { ...session.currUser, ...patch.currUser } : session.currUser,
  };

  await saveSession(id, next);
  return next;
}

/**
 * Updates the active user's branch code and name in the session (the branch every proxied
 * request is sent with).
 */
export async function updateBranchCodeAndName(
  branchCode: string,
  branchName: string,
): Promise<CurrentUser | null> {
  const session = await getSession();
  if (!session) return null;

  const next = await updateSession({
    currUser: { ...session.currUser, branchCode, branchName },
  });
  return next?.currUser ?? null;
}

/**
 * Destroys active session in Redis and removes all session cookies.
 */
export async function destroySession(): Promise<void> {
  const id = await currentSessionId();
  if (id) {
    const session = await loadSession(id);
    if (session?.userId) {
      const activeSessionId = await loadActiveSessionId(session.userId, sessionTtl(session));
      if (activeSessionId === id) await dropActiveSessionId(session.userId);
    }
    await dropSession(id);
  }

  const store = await cookies();
  store.delete(COOKIE_NAME);
  store.delete(clientConfig.storage.cookies.initLogin);
}
