"use client";

import * as React from "react";
import { cbs, type SendCbsOptions } from "@/lib/cbs-client";
import { generateIdempotencyKey } from "@/lib/core-utils";
import type { CbsWirePayload, CoreReply } from "@/lib/data-schemas";
import { CoreOutcome, coreOutcome, isCbsMutationRequest } from "@/types";
import { useCbsAuthLevel } from "../cbs-auth-level";

interface PendingAttempt {
  fingerprint: string;
  key: string;
}

/** What makes two sends the same attempt: the request, not its key or auth level. */
function buildPayloadFingerprint({ context, data }: CbsWirePayload): string {
  return JSON.stringify([
    context.requestType,
    context.controlName ?? "",
    context.recordFunction,
    context.servicePath ?? "",
    data,
  ]);
}

/**
 * Manages attempt-scoped UUIDv4 idempotency keys for banking mutations at the UI origin.
 * Reuses the exact same UUID across retries after network/5xx failures on unchanged payloads,
 * and rotates/clears the key once a definitive outcome arrives or the payload changes.
 * On a zero-auth screen (trailing comma, `useCbsAuthLevel`) every mutation carries `authLevel` 0,
 * without per-screen code. Any other screen sends none: the level is the form's or the model's.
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
    ): Promise<CoreReply<T>> => {
      if (!isCbsMutationRequest(payload.context.requestType)) {
        return cbs.send<T>(payload, options);
      }

      const fingerprint = buildPayloadFingerprint(payload);
      const idempotencyKey =
        payload.context.idempotencyKey ||
        (attemptRef.current?.fingerprint === fingerprint
          ? attemptRef.current.key
          : generateIdempotencyKey());

      attemptRef.current = { fingerprint, key: idempotencyKey };

      const res = await cbs.send<T>(
        {
          ...payload,
          context: {
            ...payload.context,
            ...(authLevel === 0 ? { authLevel } : {}),
            idempotencyKey,
          },
        },
        options,
      );

      // Clear only on a definitive outcome (done or refused). Keep the key on an outage (the core
      // may have committed before failing), while the core is still processing the same key
      // (204), or on a thrown network error, so the retry reuses it and the core can't post twice.
      const outcome = coreOutcome(res.statusCode);
      const definitive = outcome !== CoreOutcome.OUTAGE && outcome !== CoreOutcome.IN_PROGRESS;
      if (definitive) {
        attemptRef.current = null;
      }

      return res;
    },
    [authLevel],
  );

  return { sendMutation, resetAttempt };
}
