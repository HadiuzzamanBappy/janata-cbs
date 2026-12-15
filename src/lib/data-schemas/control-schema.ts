/**
 * A command the operator can run: one line in the command search. Built from three sources: the
 * built-in commands (`MASTER_COMMAND_DEFINITIONS`), menu items, and the core's `CONTROL` records.
 */

import { z } from "zod";
import { menuActionSchema, menuTypeSchema } from "./menu-designer-schema";

/** How a command opens: a menu item's `menuAction` (`SCREEN` = a tab, `POPUP` = a window), or `SETTINGS` (the settings dialog). */
const controlActionSchema = z.enum([...menuActionSchema.options, "SETTINGS"]);

/** What kind of screen a command opens: a menu item's `menuType` except `GROUP` (a folder), or `SETTINGS`. */
const controlTypeSchema = z.enum([...menuTypeSchema.exclude(["GROUP"]).options, "SETTINGS"]);
export type ControlType = z.infer<typeof controlTypeSchema>;

/**
 * One command. `controlType` picks its icon, `controlAction` how it opens. The built-in and menu
 * commands are built in code; the core's `CONTROL` records are not yet checked (D8 in
 * `docs/devs/LAYER_REVIEW.md`), so for now the schema only gives the type.
 */
const controlCommandSchema = z.object({
  command: z.string().trim().min(1, "Command identifier is required"),
  title: z.string().trim().min(1, "Command title is required"),
  aliases: z.array(z.string()).default([]),
  controlAction: controlActionSchema.default("SCREEN"),
  controlType: controlTypeSchema.default("FORM"),
});

export type ControlCommand = z.infer<typeof controlCommandSchema>;
