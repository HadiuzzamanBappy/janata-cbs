"use client";

import type { z } from "zod";
import { type CbsScreenValidationError, mapZodIssuesToTabs } from "@/lib/cbs-screen";

export type MenuDesignerValidationError = CbsScreenValidationError<"general" | "canvas">;

export function mapMdZodIssues(issues: z.core.$ZodIssue[]): MenuDesignerValidationError[] {
  return mapZodIssuesToTabs<"general" | "canvas">(issues, (path) => {
    const head = path[0];
    if (head === "menuTree") return "canvas";
    return "general";
  });
}
