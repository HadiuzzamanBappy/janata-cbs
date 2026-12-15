import { queryOptions } from "@tanstack/react-query";
import { compileFormSpec } from "@/lib/cbs-form-spec";
import {
  extractModelConfigRecord,
  parseFormConfig,
  parseInquiryConfig,
  parseMNU,
} from "@/lib/data-parsers";
import {
  type FormConfigRecord,
  type InquiryConfigRecord,
  isApiNotFound,
  isApiSuccess,
  type MenuItem,
  type ModelConfigRecord,
} from "@/lib/data-schemas";
import { CbsControlTable, type CbsOpenFunction, CbsRecordFunction } from "@/types";
import { inquiryConfigPayloads } from "../payloads/inquiry";
import { menuTreePayloads } from "../payloads/menu-tree";
import { formConfigPayloads, modelConfigPayloads } from "../payloads/system-directories";
import { sendCbsRequest } from "../transport/proxy-client";

export const SCHEMA_ROOT_KEYS = {
  formConfig: ["cbs", "form-schema"] as const,
  inquiryConfig: ["cbs", "inquiry-schema"] as const,
} as const;

/**
 * The core answered that the model does not exist (an empty success, or RECORD_NOT_FOUND / 404).
 * Any other failure is a plain Error, so a designer never mistakes an outage for a new model.
 */
export class ModelConfigNotFoundError extends Error {}

/** A model's record ID: the base model of a command (`USER.MGT,V1` and `USER.MGT$X` → `USER.MGT`). */
function modelConfigRecordId(modelId: string): string {
  return modelId.split("$")[0].split(",")[0].trim().toUpperCase();
}

/** Query key of one model's record, shared by forms and designers, for invalidation. */
export function modelConfigRecordKey(modelId: string) {
  return ["cbs", "model-config", "record", modelConfigRecordId(modelId)] as const;
}

/**
 * The CONFIG.FORM record of a command: `ACCOUNT` and `ACCOUNT,` read "ACCOUNT"; `ACCOUNT,1.0.0`
 * reads that version. Its model is the part before the comma.
 */
function formConfigRecordId(command: string): string {
  const [app = "", version = ""] = (command || "")
    .trim()
    .toUpperCase()
    .split(",")
    .map((part) => part.trim());
  return version ? `${app},${version}` : app;
}

/**
 * Builds an operational form from its model and its layout (`parseFormConfig`, then
 * `compileFormSpec`). A layout the parser had to repair never runs: a dropped field could take
 * wrong input, so only the designer opens it, to repair and save it.
 */
export function buildOperationalForm(
  command: string,
  modelRecord: ModelConfigRecord,
  formRecord: Record<string, unknown>,
): FormConfigRecord {
  const formId = formConfigRecordId(command);
  const parsed = parseFormConfig(modelRecord, formRecord);
  if (!parsed.success) {
    throw new Error(`Form "${formId}": ${parsed.error}`);
  }
  const { model, form, repairs } = parsed.data;
  if (!form || repairs.length > 0) {
    throw new Error(
      `Form "${formId}" in CONFIG.FORM could not be read. Open it in Form Design (FC) to repair it.`,
    );
  }
  if (!form.frmElements.sections.length) {
    throw new Error(
      `Form "${formId}" in CONFIG.FORM has no sections. Add them in Form Design (FC).`,
    );
  }
  return compileFormSpec(model, form);
}

/**
 * Tier: Screen Blueprints & Metadata Schemas (Sidebar Navigation, Forms, Inquiries, Metamodels).
 */
export const schemaQueries = {
  menuTreeActive: () =>
    queryOptions<MenuItem[]>({
      queryKey: ["app", "sidebar", "menu-tree"] as const,
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(menuTreePayloads.get(), { silent: true });
        if (!isApiSuccess(res)) {
          throw new Error(res.message || "Failed to load navigation menu tree");
        }
        if (!res.data) return [];
        const parsed = parseMNU(res.data);
        if (!parsed.success) {
          throw new Error(parsed.error || "Failed to parse navigation menu tree");
        }
        return parsed.data;
      },
    }),

  /**
   * A MODEL.DEFINITION record, fetched and cached once for forms and designers: `GET` + `S`, or
   * the function Model Config opens it with (the core returns the copy for it). Each function is
   * its own cache entry under `modelConfigRecordKey`.
   */
  modelConfigRecord: (modelId: string, recordFunction: CbsOpenFunction = CbsRecordFunction.SEE) => {
    const cleanId = modelConfigRecordId(modelId);
    return queryOptions<ModelConfigRecord>({
      queryKey: [...modelConfigRecordKey(cleanId), recordFunction] as const,
      enabled: Boolean(cleanId),
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(
          modelConfigPayloads.get(cleanId, { recordFunction }),
          { silent: true },
        );
        const record = isApiSuccess(res) ? extractModelConfigRecord(res.data) : null;
        if (!record) {
          const message =
            res.message || `Failed to load ${CbsControlTable.MODEL_DEFINITION} for "${cleanId}"`;
          const notFound = isApiSuccess(res) || isApiNotFound(res);
          throw notFound ? new ModelConfigNotFoundError(message) : new Error(message);
        }
        // Not schema-validated on purpose: designers must be able to open invalid records to fix them.
        return record as ModelConfigRecord;
      },
    });
  },

  /**
   * An operational form's layout: its CONFIG.FORM record (`GET` + `S`). No record means no form:
   * nothing is built from the model alone. `useFormSchema` reads the model beside it and builds
   * the form with `buildOperationalForm`.
   */
  formConfigSchema: (command: string) => {
    const formId = formConfigRecordId(command);
    return queryOptions<Record<string, unknown>>({
      queryKey: [...SCHEMA_ROOT_KEYS.formConfig, formId] as const,
      enabled: Boolean(formId),
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<Record<string, unknown>>(formConfigPayloads.get(formId), {
          silent: true,
        });
        if (isApiNotFound(res)) {
          throw new Error(`No form "${formId}" in CONFIG.FORM. Create it in Form Design (FC).`);
        }
        if (!isApiSuccess(res) || !res.data) {
          throw new Error(res.message || `Failed to load form "${formId}" from CONFIG.FORM`);
        }
        return res.data;
      },
    });
  },

  inquiryConfigSchema: (command: string) => {
    const cleanCmd = command.trim().toUpperCase();
    return queryOptions<InquiryConfigRecord>({
      queryKey: [...SCHEMA_ROOT_KEYS.inquiryConfig, cleanCmd] as const,
      enabled: Boolean(cleanCmd),
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(inquiryConfigPayloads.get(cleanCmd), {
          silent: true,
        });
        if (!isApiSuccess(res) || !res.data) {
          throw new Error(res.message || `Failed to fetch inquiry schema for "${cleanCmd}"`);
        }
        const parsedRecord = parseInquiryConfig(res.data);
        if (!parsedRecord.success) throw new Error(parsedRecord.error);
        return parsedRecord.data;
      },
    });
  },
};
