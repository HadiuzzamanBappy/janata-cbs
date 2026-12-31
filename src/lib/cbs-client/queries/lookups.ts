import { queryOptions } from "@tanstack/react-query";
import { clientConfig } from "@/lib/core-config";
import { logger } from "@/lib/core-logger";
import {
  type BranchDirectoryItem,
  parseBranchDirectory,
  readCoreRecordIds,
  readCoreRecords,
} from "@/lib/data-parsers";
import {
  type ControlCommand,
  type CoreRecord,
  isRecordMissing,
  isReplyDone,
  type MenuAction,
  type MenuCatalogActionItem,
  type MenuType,
} from "@/lib/data-schemas";
import { CbsControlTable } from "@/types";
import { createModelPayloads } from "../payloads/base-model";
import {
  branchPayloads,
  controlPayloads,
  formConfigPayloads,
  menuPayloads,
} from "../payloads/system-directories";
import { sendCbsRequest } from "../transport/proxy-client";
import { SCHEMA_ROOT_KEYS } from "./schemas";

/**
 * A lookup reads one page of `clientConfig.lookupPageSize` rows (the factories' `list()` default).
 * A full page may mean the list was cut off, so it is logged.
 */
function warnIfCutOff<T>(rows: T[], table: string): T[] {
  if (rows.length >= clientConfig.lookupPageSize) {
    logger
      .withContext("CBS_LOOKUPS")
      .warn(`${table} lookup returned a full page of ${rows.length} rows; the list may be cut off`);
  }
  return rows;
}

/**
 * Tier: Master Reference Directories & Form Dropdown Lookups (`BRANCH`, `SC.LOOKUP`, etc.).
 */
export const lookupQueries = {
  branchList: () =>
    queryOptions<BranchDirectoryItem[]>({
      queryKey: ["app", "branches"] as const,
      staleTime: 10 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(branchPayloads.list(), { silent: true });
        if (!isReplyDone(res)) {
          throw new Error(res.message || "Failed to load branch directory");
        }

        const records = warnIfCutOff(parseBranchDirectory(res.data), "BRANCH");
        if (records.length === 0) {
          throw new Error("No branch records found from core banking service");
        }
        return records;
      },
    }),

  /** One page of the referenced model's rows (`GET` + `L`); a failed or empty list yields no options. */
  modelLookup: (controlName: CbsControlTable | string) => {
    const cleanModel = (controlName || "").trim().toUpperCase();
    return queryOptions<CoreRecord[]>({
      queryKey: ["cbs", "model-lookup", cleanModel] as const,
      enabled: Boolean(cleanModel),
      staleTime: 2 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(createModelPayloads(cleanModel).list(), {
          silent: true,
        });
        if (!isReplyDone(res)) {
          throw new Error(res.message || `Failed to load ${cleanModel} lookup`);
        }
        return warnIfCutOff(readCoreRecords(res.data), cleanModel);
      },
    });
  },

  /**
   * The IDs of a model's live forms, its base form first (`GET` + `L` on FORM.SCHEMA). The core
   * matches the text anywhere in an ID (`USER` also finds `USERS` and `USER.MGT,AMEND`), so only
   * IDs whose part before the comma is the model are kept.
   */
  modelFormIds: (modelId: string) => {
    const cleanModel = modelId.trim().toUpperCase();
    return queryOptions<string[]>({
      queryKey: [...SCHEMA_ROOT_KEYS.formConfig, "ids", cleanModel] as const,
      enabled: Boolean(cleanModel),
      staleTime: 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(
          formConfigPayloads.searchIds({ idQuery: cleanModel }),
          { silent: true },
        );
        if (isRecordMissing(res)) return [];
        if (!isReplyDone(res)) {
          throw new Error(res.message || `Failed to list the forms of ${cleanModel}`);
        }
        return warnIfCutOff(readCoreRecordIds(res.data), CbsControlTable.FORM_CONFIG)
          .map((id) => id.trim().toUpperCase())
          .filter((id) => id.split(",")[0].trim() === cleanModel)
          .sort();
      },
    });
  },

  menuList: () =>
    queryOptions<MenuCatalogActionItem[]>({
      queryKey: ["cbs", "menu-designer", "catalog"] as const,
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(menuPayloads.list(), { silent: true });
        if (!isReplyDone(res)) {
          throw new Error(res.message || "Failed to load MENU catalog");
        }
        return warnIfCutOff(readCoreRecords(res.data), CbsControlTable.MENU).map(
          ({ recordId, record }) => ({
            id: recordId,
            label: String(record.label || recordId),
            command: String(record.command || ""),
            menuType: (record.menuType ? String(record.menuType) : "FORM") as MenuType,
            menuAction: (record.menuAction ? String(record.menuAction) : "SCREEN") as MenuAction,
          }),
        );
      },
    }),

  controlList: () =>
    queryOptions<ControlCommand[]>({
      queryKey: ["cbs", "controls", "list"] as const,
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(controlPayloads.list(), { silent: true });
        if (!isReplyDone(res)) {
          return [];
        }
        return warnIfCutOff(readCoreRecords(res.data), "CONTROL").map(({ recordId, record }) => {
          const id = recordId.trim().toUpperCase();
          const command = String(record.command || id)
            .trim()
            .toUpperCase();
          const rawAliases = Array.isArray(record.aliases) ? record.aliases : [];
          const aliases = rawAliases.map((a) => String(a).trim().toUpperCase()).filter(Boolean);

          if (id !== command && !aliases.includes(id)) {
            aliases.push(id);
          }

          return {
            command,
            title: String(record.title || command),
            aliases,
            controlAction: (record.controlAction
              ? String(record.controlAction)
              : "SCREEN") as ControlCommand["controlAction"],
            controlType: (record.controlType
              ? String(record.controlType)
              : "FORM") as ControlCommand["controlType"],
          };
        });
      },
    }),
};
