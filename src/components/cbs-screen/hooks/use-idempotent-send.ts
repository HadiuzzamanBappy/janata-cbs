"use client";

import * as React from "react";
import { cbs, type SendCbsOptions } from "@/lib/cbs-client";
import { generateIdempotencyKey } from "@/lib/core-utils";
import { type ApiResponse, CBS_API_STATUS, type CbsWirePayload } from "@/lib/data-schemas";
import { isCbsMutationRequest } from "@/types";
import { useCbsAuthLevel } from "../cbs-auth-level";

interface PendingAttempt {
  fingerprint: string;
  key: string;
}

function buildPayloadFingerprint(payload: CbsWirePayload): string {
  return JSON.stringify([
    (payload.requestType || "").trim().toUpperCase(),
    payload.controlName ?? "",
    payload.recordFunction ?? "",
    payload.recordId ?? "",
    payload.data ?? null,
  ]);
}

/**
 * Manages attempt-scoped UUIDv4 idempotency keys for banking mutations at the UI origin.
 * Reuses the exact same UUID across retries after network/5xx failures on unchanged payloads,
 * and rotates/clears the key once a definitive outcome arrives or the payload changes.
 * Every mutation carries the screen's authorization level (`useCbsAuthLevel`), so a zero-auth
 * screen (trailing comma) is honoured by the core without per-screen code.
 */
export function useIdempotentSend() {
  const attemptRef = React.useRef<PendingAttempt | null>(null);
  const authLevel = useCbsAuthLevel();

  const resetAttempt = React.useCallback(() => {
    attemptRef.current = null;
  }, []);

  const sendMutation = React.useCallback(
    async <T = unknown>(
      payload: CbsWirePayload,
      options?: SendCbsOptions<T>,
    ): Promise<ApiResponse<T>> => {
      if (!isCbsMutationRequest(payload.requestType)) {
        return cbs.send<T>(payload, options);
      }

      const fingerprint = buildPayloadFingerprint(payload);
      const idempotencyKey =
        payload.idempotencyKey ||
        (attemptRef.current?.fingerprint === fingerprint
          ? attemptRef.current.key
          : generateIdempotencyKey());

      attemptRef.current = { fingerprint, key: idempotencyKey };

      const res = await cbs.send<T>(
        { ...payload, authLevel: payload.authLevel ?? authLevel, idempotencyKey },
        options,
      );

      // Clear only on a definitive outcome (success or a 4xx FAIL). Keep the key on 5xx, on an ERROR
      // whatever its code (the core may have committed before failing), or on a thrown network
      // error, so the retry reuses it and the core can't post twice.
      const definitive = res.status !== CBS_API_STATUS.ERROR && (res.statusCode ?? 0) < 500;
      if (definitive) {
        attemptRef.current = null;
      }

      return res;
    },
    [authLevel],
  );

  return { sendMutation, resetAttempt };
}
