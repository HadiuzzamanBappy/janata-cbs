import { z } from "zod";

/* -------------------------------------------------------------------------- */
/* 1. Canonical Domain Command / Control Action Types                         */
/* -------------------------------------------------------------------------- */

/**
 * Action target for CBS command controls:
 * - "SCREEN": opens inside an integrated Workspace Tab
 * - "POPUP": opens inside a multi-monitor detached popup window
 * - "SETTINGS": opens application settings modal dialog
 */
const controlActionSchema = z.enum(["SCREEN", "POPUP", "SETTINGS"]);

/**
 * Visual / functional classification for executable CBS commands:
 * - "FORM": Interactive input/maintenance form (OpsForm screen)
 * - "INQUIRY": Read-only query / inquiry screen
 * - "REPORT": Analytical or ledger report screen
 * - "SETTINGS": System configuration / preferences dialog
 * (Note: "GROUP" is a folder container in menus, not an executable command).
 */
const controlTypeSchema = z.enum(["FORM", "INQUIRY", "REPORT", "SETTINGS"]);
export type ControlType = z.infer<typeof controlTypeSchema>;

/**
 * A command the operator can run: a static catalog entry (`MASTER_COMMAND_DEFINITIONS`) or one
 * built from a menu item. Both are built in code, never parsed, so the schema only gives the type.
 * `controlAction` and `controlType` mirror the menu item's `menuAction` and `menuType`, and pick the
 * icon and how the command opens.
 */
const controlCommandSchema = z.object({
  command: z.string().trim().min(1, "Command identifier is required"),
  title: z.string().trim().min(1, "Command title is required"),
  aliases: z.array(z.string()).default([]),
  controlAction: controlActionSchema.default("SCREEN"),
  controlType: controlTypeSchema.default("FORM"),
});

export type ControlCommand = z.infer<typeof controlCommandSchema>;
