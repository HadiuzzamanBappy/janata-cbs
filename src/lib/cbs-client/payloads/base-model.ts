import { clientConfig } from "@/lib/core-config";
import type { CbsWirePayload } from "@/lib/data-schemas";
import {
  CbsAssociation,
  type CbsControlTable,
  CbsListMode,
  type CbsOpenFunction,
  CbsRecordFunction,
  CbsRequestType,
  isCbsMutationRequest,
} from "@/types";

export interface ModelOptions {
  servicePath?: string;
  idempotencyKey?: string;
}

/** Opening a record: the function it is opened with (default `S`). */
export interface OpenOptions extends ModelOptions {
  recordFunction?: CbsOpenFunction;
}

/** One page of a list (`GET` + `L`). */
export interface ListOptions extends ModelOptions {
  /** Defaults to `clientConfig.lookupPageSize` */
  perPage?: number;
  /** 1-based; defaults to 1 */
  curPage?: number;
  /** Record IDs starting with this ("" for all) */
  idQuery?: string;
  /** The records waiting for approval instead of the live ones */
  pending?: boolean;
}

/**
 * The requests a screen sends for one table, each named after what the core does and each one
 * pair of `CBS_REQUEST_PAIRS`. Screens build requests only through these methods.
 */
export interface CbsModelPayloadFactory<TData = Record<string, unknown>> {
  readonly controlName: string;
  readonly servicePath?: string;

  /**
   * `GET` + an open function (`S` by default): the record, in the copy the core returns for
   * that function (`I` the copy to edit, locked; `A` the copy to authorize...).
   */
  get: (recordId: string, options?: OpenOptions) => CbsWirePayload;
  /** `GET` + `L`: one page of whole records. */
  list: (options?: ListOptions) => CbsWirePayload;
  /** `GET` + `L`: one page of record IDs only, for the record finder. */
  searchIds: (options?: ListOptions) => CbsWirePayload;
  /** `GET` + `ID`: a new record ID; the core accepts, rejects or replaces a typed candidate. */
  getNewId: (options?: ModelOptions & { recordId?: string }) => CbsWirePayload;
  /** `PUT` + `N`: insert a new record (the whole record). */
  insert: (data: TData, options: ModelOptions & { recordId: string }) => CbsWirePayload;
  /** `PUT` + `U`: update a loaded record (the whole record). */
  update: (data: TData, options: ModelOptions & { recordId: string }) => CbsWirePayload;
  /** `PUT` + `H`: hold the whole draft. */
  hold: (recordId: string, data: TData, options?: ModelOptions) => CbsWirePayload;
  /** `PUT` + `V`: verify, a step before authorize on level 2 or more. */
  verify: (recordId: string, options?: ModelOptions) => CbsWirePayload;
  /** `PUT` + `A`: authorize. */
  authorize: (recordId: string, options?: ModelOptions) => CbsWirePayload;
  /** `DEL` + `D`: delete the record, or discard one's own held draft; the core picks the copy. */
  delete: (recordId: string, options?: ModelOptions) => CbsWirePayload;
  /** `REV` + `R`: reject the pending copy; a live one stays as it is. */
  reverse: (recordId: string, options?: ModelOptions) => CbsWirePayload;
}

/**
 * The requests for one table, each the core's `{ context, data }` minus what the proxy adds from
 * the session (user, branch, channel, time, address). `cbsWirePayloadSchema` trims and upper-cases
 * the IDs once, so nothing here does. An operational form passes its FORM.SCHEMA record as
 * `formName`, sent on its writes, so the proxy sends the core that form's authorization level.
 */
export function createModelPayloads<TData = Record<string, unknown>>(
  controlName: CbsControlTable | string,
  defaultOptions?: ModelOptions & { readonly formName?: string },
): CbsModelPayloadFactory<TData> {
  const servicePath = defaultOptions?.servicePath?.trim() || undefined;
  const formName = defaultOptions?.formName?.trim() || undefined;

  const toPayload = (
    requestType: string,
    recordFunction: CbsRecordFunction,
    data: Record<string, unknown>,
    opts?: ModelOptions,
  ): CbsWirePayload => ({
    context: {
      controlName,
      servicePath: opts?.servicePath?.trim() || servicePath,
      requestType,
      recordFunction,
      ...(formName && isCbsMutationRequest(requestType) ? { formName } : {}),
      idempotencyKey: opts?.idempotencyKey,
    },
    data,
  });

  const listOf = (listMode: CbsListMode, opts?: ListOptions): CbsWirePayload => {
    const payload = toPayload(
      CbsRequestType.GET,
      CbsRecordFunction.LIST,
      {
        queryData: {
          listMode,
          idQuery: opts?.idQuery ?? "",
          perPage: opts?.perPage ?? clientConfig.lookupPageSize,
          curPage: opts?.curPage ?? 1,
        },
      },
      opts,
    );
    if (!opts?.pending) return payload;
    return { ...payload, context: { ...payload.context, association: CbsAssociation.UNA } };
  };

  /** A save or hold: the whole record under its ID */
  const saved = (recordId: string, data: TData) => ({
    recordId,
    record: data as Record<string, unknown>,
  });

  return {
    controlName,
    servicePath,

    get: (id, opts) =>
      toPayload(
        CbsRequestType.GET,
        opts?.recordFunction ?? CbsRecordFunction.SEE,
        { recordId: id },
        opts,
      ),

    list: (opts) => listOf(CbsListMode.RECORDS, opts),

    searchIds: (opts) => listOf(CbsListMode.IDS, opts),

    getNewId: (opts) =>
      toPayload(
        CbsRequestType.GET,
        CbsRecordFunction.NEW_ID,
        { recordId: opts?.recordId ?? "" },
        opts,
      ),

    insert: (data, opts) =>
      toPayload(
        CbsRequestType.PUT,
        CbsRecordFunction.INSERT_ONLY,
        saved(opts.recordId, data),
        opts,
      ),

    update: (data, opts) =>
      toPayload(CbsRequestType.PUT, CbsRecordFunction.UPDATE, saved(opts.recordId, data), opts),

    hold: (id, data, opts) =>
      toPayload(CbsRequestType.PUT, CbsRecordFunction.HOLD, saved(id, data), opts),

    verify: (id, opts) =>
      toPayload(CbsRequestType.PUT, CbsRecordFunction.VERIFY, { recordId: id }, opts),

    authorize: (id, opts) =>
      toPayload(CbsRequestType.PUT, CbsRecordFunction.AUTHORIZE, { recordId: id }, opts),

    delete: (id, opts) =>
      toPayload(CbsRequestType.DEL, CbsRecordFunction.DELETE, { recordId: id }, opts),

    reverse: (id, opts) =>
      toPayload(CbsRequestType.REV, CbsRecordFunction.REVERSE, { recordId: id }, opts),
  };
}
