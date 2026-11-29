import type { CbsWirePayload } from "@/lib/data-schemas";
import { CbsControlTable, CbsRequestType } from "@/types";
import { createModelPayloads } from "./base-model";

/* -------------------------------------------------------------------------- */
/* Dedicated Model Config (MODEL.CONFIG) Payload Builders                     */
/* -------------------------------------------------------------------------- */

// Inherit primitive operations (list, searchIds, getNewId, hold, delete, reverse)
const baseModelConfigPayloads = createModelPayloads(CbsControlTable.MODEL_CONFIG);

type BaseModelConfigPayloads = typeof baseModelConfigPayloads;

/**
 * Dedicated payload builder for MODEL.CONFIG: the core reads, saves and authorizes model
 * definitions only under their own verbs (GMC, SMC, AMC), never the generic GET, PUT and AUT.
 * Each one is the base payload under the model verb, so the record ID, record function and
 * service are handled exactly as for every other control.
 */
export const modelConfigPayloads = {
  ...baseModelConfigPayloads,

  /**
   * Get Model Configuration ('GMC'). The record function picks the copy (`S` the live one;
   * `I`, `A`, `H`... the pending one that function acts on).
   */
  get: (...args: Parameters<BaseModelConfigPayloads["get"]>): CbsWirePayload => ({
    ...baseModelConfigPayloads.get(...args),
    requestType: CbsRequestType.GMC,
  }),

  /** Save Model Configuration ('SMC'). */
  save: (...args: Parameters<BaseModelConfigPayloads["save"]>): CbsWirePayload => ({
    ...baseModelConfigPayloads.save(...args),
    requestType: CbsRequestType.SMC,
  }),

  /** Authorize Model Configuration ('AMC'). */
  authorize: (...args: Parameters<BaseModelConfigPayloads["authorize"]>): CbsWirePayload => ({
    ...baseModelConfigPayloads.authorize(...args),
    requestType: CbsRequestType.AMC,
  }),
};
