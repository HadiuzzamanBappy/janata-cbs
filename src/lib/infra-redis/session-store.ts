import "server-only";

import { serverConfig } from "@/lib/core-config/server";
import type { CurrentUser } from "@/lib/data-schemas";
import { cacheDelete, cacheKey, cacheRead, cacheSet } from "./client";

export interface SessionData {
  userId: string;
  token: string;
  currUser: CurrentUser;
  createdAt: number;
  lastActiveAt: number;
}

const DEFAULT_TTL_SECONDS = serverConfig.auth.sessionMaxAgeSeconds;

/**
 * A session's sliding lifetime: the user's idle timeout from the core, else
 * `NEXT_PUBLIC_LOGOUT_TIME`, plus one minute so the browser's own idle logout comes first.
 */
export function sessionTtlSeconds(currUser: CurrentUser): number {
  const minutes = currUser.idleTimeoutMinutes;
  return minutes ? (minutes + 1) * 60 : DEFAULT_TTL_SECONDS;
}

export const sessionTtl = (session: SessionData): number => sessionTtlSeconds(session.currUser);

/* -------------------------------------------------------------------------- */
/* In-Memory Fallback State                                                   */
/* -------------------------------------------------------------------------- */

declare global {
  var __memorySessionStore: Map<string, SessionData> | undefined;
  var __memoryUserSessionStore: Map<string, string> | undefined;
}
if (!globalThis.__memorySessionStore) {
  globalThis.__memorySessionStore = new Map<string, SessionData>();
}
if (!globalThis.__memoryUserSessionStore) {
  globalThis.__memoryUserSessionStore = new Map<string, string>();
}
const memoryStore = globalThis.__memorySessionStore;
const memoryUserSessionStore = globalThis.__memoryUserSessionStore;

const getSessionRedisKey = (id: string): string =>
  cacheKey(serverConfig.redis.cacheKeys.session(id));

const getUserSessionRedisKey = (userId: string): string =>
  cacheKey(serverConfig.redis.cacheKeys.userSession(userId));

/*
 * Storage rule: Redis is the source of truth whenever it is reachable, so a Redis miss means the
 * session is gone (logged out, superseded or expired), even if another copy exists somewhere.
 * Memory holds only what Redis couldn't store (cache disabled, or Redis down), and such an entry
 * moves back to Redis on the first read after recovery.
 */
async function load<T>(
  redisKey: string,
  memory: Map<string, T>,
  id: string,
  ttlOf: (value: T) => number,
): Promise<T | null> {
  const stored = await cacheRead<T>(redisKey);
  if (stored === undefined) return memory.get(id) ?? null; // Redis disabled or unavailable
  if (stored !== null) return stored;

  const pending = memory.get(id); // written while Redis was unavailable
  if (pending === undefined) return null;
  if (await cacheSet(redisKey, pending, ttlOf(pending))) memory.delete(id);
  return pending;
}

async function save<T>(
  redisKey: string,
  memory: Map<string, T>,
  id: string,
  value: T,
  ttlSeconds: number,
) {
  if (await cacheSet(redisKey, value, ttlSeconds)) {
    memory.delete(id);
    return;
  }
  memory.set(id, value);
  pruneExpiredMemorySessions();
}

async function drop<T>(redisKey: string, memory: Map<string, T>, id: string): Promise<void> {
  memory.delete(id);
  await cacheDelete(redisKey);
}

/** Memory sessions are not swept by a Redis TTL, so expired ones (each by its own lifetime) go here. */
function pruneExpiredMemorySessions(): void {
  const now = Date.now();
  for (const [id, session] of memoryStore) {
    if (session.lastActiveAt < now - sessionTtl(session) * 1000) {
      memoryStore.delete(id);
      if (memoryUserSessionStore.get(session.userId) === id) {
        memoryUserSessionStore.delete(session.userId);
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Session records and each user's active-session index                       */
/* -------------------------------------------------------------------------- */

/** The session stored under `id`, or `null` when it is gone. */
export function loadSession(id: string): Promise<SessionData | null> {
  return load(getSessionRedisKey(id), memoryStore, id, sessionTtl);
}

/** Stores the session for its own sliding lifetime. */
export function saveSession(id: string, session: SessionData): Promise<void> {
  return save(getSessionRedisKey(id), memoryStore, id, session, sessionTtl(session));
}

export function dropSession(id: string): Promise<void> {
  return drop(getSessionRedisKey(id), memoryStore, id);
}

/** The user's one active session ID (single active login), kept as long as that session. */
export function loadActiveSessionId(userId: string, ttlSeconds: number): Promise<string | null> {
  return load(getUserSessionRedisKey(userId), memoryUserSessionStore, userId, () => ttlSeconds);
}

export function saveActiveSessionId(userId: string, id: string, ttlSeconds: number): Promise<void> {
  return save(getUserSessionRedisKey(userId), memoryUserSessionStore, userId, id, ttlSeconds);
}

export function dropActiveSessionId(userId: string): Promise<void> {
  return drop(getUserSessionRedisKey(userId), memoryUserSessionStore, userId);
}
