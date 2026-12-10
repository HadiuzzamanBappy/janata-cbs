import { queryOptions } from "@tanstack/react-query";
import { clientConfig } from "@/lib/core-config";
import { logger } from "@/lib/core-logger";
import { parseBranchDirectory, unwrapRecordsPayload } from "@/lib/data-parsers";
import {
  type ControlCommand,
  isApiSuccess,
  type MenuAction,
  type MenuCatalogActionItem,
  type MenuType,
} from "@/lib/data-schemas";
import type { CbsControlTable } from "@/types";
import { createModelPayloads } from "../payloads/base-model";
import { branchPayloads, controlPayloads, menuPayloads } from "../payloads/system-directories";
import { sendCbsRequest } from "../transport/proxy-client";

/**
 * A lookup reads one page of `clientConfig.lookupPageSize` rows (the factories' `list()` default).
 * A full page may mean the list was cut off, so it is logged.
 */
function warnIfCutOff<T>(rows: T[], table: string): T[] {
  if (rows.length >= clientConfig.lookupPageSize) {
    logger.warn(
      `${table} lookup returned a full page of ${rows.length} rows; the list may be cut off`,
      undefined,
      "CBS_LOOKUPS",
    );
  }
  return rows;
}

export interface BranchDirectoryItem {
  code: string;
  name: string;
  type: string;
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
        if (!isApiSuccess(res)) {
          throw new Error(res.message || "Failed to load branch directory");
        }

        const records = warnIfCutOff(parseBranchDirectory(res.data), "BRANCH");
        if (records.length === 0) {
          throw new Error("No branch records found from core banking service");
        }

        return records.map(({ code, name, branchType }) => {
          const isCentral =
            code === clientConfig.centralBranch ||
            code.replace(/\D/g, "") === clientConfig.centralBranch.replace(/\D/g, "");
          return { code, name, type: isCentral ? "Head Office" : branchType || "General" };
        });
      },
    }),

  /** One page of the referenced model's rows (`GET` + `L`); a failed or empty list yields no options. */
  modelLookup: (controlName: CbsControlTable | string) => {
    const cleanModel = (controlName || "").trim().toUpperCase();
    return queryOptions<unknown[]>({
      queryKey: ["cbs", "model-lookup", cleanModel] as const,
      enabled: Boolean(cleanModel),
      staleTime: 2 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(createModelPayloads(cleanModel).list(), {
          silent: true,
        });
        if (!isApiSuccess(res)) {
          throw new Error(res.message || `Failed to load ${cleanModel} lookup`);
        }
        return warnIfCutOff(unwrapRecordsPayload(res.data), cleanModel);
      },
    });
  },

  menuList: () =>
    queryOptions<MenuCatalogActionItem[]>({
      queryKey: ["cbs", "menu-designer", "catalog"] as const,
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(menuPayloads.list(), { silent: true });
        if (!isApiSuccess(res)) {
          throw new Error(res.message || "Failed to load MENU catalog");
        }
        if (!res.data) return [];

        const rawList = warnIfCutOff(unwrapRecordsPayload(res.data), "MENU");
        return (rawList as Record<string, unknown>[])
          .filter((r) => Boolean(r.recordId || r.id))
          .map((r) => ({
            id: String(r.recordId || r.id),
            label: String(r.label || r.recordId || r.id),
            command: String(r.command || ""),
            menuType: (r.menuType ? String(r.menuType) : "FORM") as MenuType,
            menuAction: (r.menuAction ? String(r.menuAction) : "SCREEN") as MenuAction,
          }));
      },
    }),

  controlList: () =>
    queryOptions<ControlCommand[]>({
      queryKey: ["cbs", "controls", "list"] as const,
      staleTime: 5 * 60 * 1000,
      queryFn: async () => {
        const res = await sendCbsRequest<unknown>(controlPayloads.list(), { silent: true });
        if (!isApiSuccess(res)) {
          return [];
        }
        if (!res.data) return [];

        const rawList = warnIfCutOff(unwrapRecordsPayload(res.data), "CONTROL");
        return (rawList as Record<string, unknown>[])
          .filter((r) => Boolean(r.command || r.controlName || r.recordId || r.id))
          .map((r) => {
            const canonicalCommand = String(r.controlName || r.command || r.recordId || r.id)
              .trim()
              .toUpperCase();
            const recordId = String(r.recordId || r.id || "")
              .trim()
              .toUpperCase();
            const rawAliases = Array.isArray(r.aliases) ? r.aliases : [];
            const aliases = rawAliases.map((a) => String(a).trim().toUpperCase()).filter(Boolean);

            if (recordId && recordId !== canonicalCommand && !aliases.includes(recordId)) {
              aliases.push(recordId);
            }

            return {
              command: canonicalCommand,
              title: String(r.title || r.description || canonicalCommand),
              aliases,
              controlAction: (r.controlAction
                ? String(r.controlAction)
                : "SCREEN") as ControlCommand["controlAction"],
              controlType: (r.controlType
                ? String(r.controlType)
                : "FORM") as ControlCommand["controlType"],
            };
          });
      },
    }),
};
