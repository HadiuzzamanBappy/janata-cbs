/**
 * What a detached popup window receives from outside its own code: its URL (`/screen/[id]?…`) and
 * the tab it hands back to the main shell. Both are trust boundaries, so both are parsed here.
 */

import { z } from "zod";
import {
  CBS_INQUIRY_STEP,
  CBS_OPEN_FUNCTIONS,
  CBS_RECORD_ORIGIN,
  CBS_SCREEN_COMPONENTS,
  CBS_SCREEN_MODES,
} from "@/types";
import { inquiryTabStateSchema } from "./inquiry-config-schema";

/** An optional URL value: anything invalid (tampered or stale) becomes `undefined`, alone. */
const urlValue = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/**
 * Detached popup URL (`/screen/[id]?…`), a trust boundary: the opener writes these values, but a
 * user can edit them. Each field is validated on its own so one bad value falls back to its
 * default without discarding the rest.
 */
export const popupSearchParamsSchema = z.object({
  tabId: urlValue(z.string().min(1)),
  mode: urlValue(z.enum(CBS_SCREEN_MODES)),
  recordId: urlValue(z.string()),
  /** The function the record is opened with (`GET` + it); `S` when absent */
  fn: urlValue(z.enum(CBS_OPEN_FUNCTIONS)),
  /** Where the record came from; a `new` record was never saved, so its draft is not re-read */
  origin: urlValue(z.enum(CBS_RECORD_ORIGIN)),
  title: urlValue(z.string().min(1)),
  component: urlValue(z.enum(CBS_SCREEN_COMPONENTS)),
  step: urlValue(z.enum(CBS_INQUIRY_STEP)),
  page: urlValue(z.coerce.number().int().positive()),
});

/**
 * Tab a detached popup hands back to the main shell (`CBS_SCREEN_MESSAGE.DOCK_TAB`), a trust
 * boundary: it arrives over BroadcastChannel / postMessage and is rejected whole if malformed.
 * `componentName` is a generic host or a bespoke command key, so any non-empty string.
 */
export const dockTabPayloadSchema = z.object({
  screenId: z.string().min(1),
  title: z.string().min(1),
  componentName: z.string().min(1),
  screenMode: z.enum(CBS_SCREEN_MODES).optional(),
  recordOrigin: z.enum(CBS_RECORD_ORIGIN).nullable().optional(),
  openFunction: z.enum(CBS_OPEN_FUNCTIONS).nullable().optional(),
  searchRecordId: z.string().optional(),
  formData: z.record(z.string(), z.unknown()).optional(),
  baseline: z.record(z.string(), z.unknown()).optional(),
  isDirty: z.boolean().optional(),
  inquiryState: inquiryTabStateSchema.optional(),
});

/** Dynamic route segment of `/screen/[id]`: the URL-encoded screen command. */
export const popupRouteParamsSchema = z.object({ id: z.string().min(1) });
