/**
 * Canonical CBS UI Screen & Workspace Presentation Modes
 */

import { CBS_FUNCTION_CODES, type CbsCommandLetter } from "./access";

/** Screen mode before any record function is chosen (search / landing state). */
export const CBS_IDLE_MODE = "IDLE" as const;
export type CbsIdleMode = typeof CBS_IDLE_MODE;

/**
 * Resulting UI screen display mode: `CBS_IDLE_MODE` or a command letter
 * ("S" | "I" | "D" | "A" | "R" | "H" | "L"). The send-only functions (`ID`, `Q`, `N`, `U`, `M`)
 * are never modes.
 */
export const CBS_SCREEN_MODES = [CBS_IDLE_MODE, ...CBS_FUNCTION_CODES] as const;
export type CbsScreenMode = CbsIdleMode | CbsCommandLetter;

/**
 * Workspace rendering display targets:
 *  - panel: Embedded inside workbench tabbed interface
 *  - window: Detached standalone browser popup window
 */
const WORKSPACE_DISPLAY_MODES = ["panel", "window"] as const;
export type WorkspaceDisplayMode = (typeof WORKSPACE_DISPLAY_MODES)[number];

/** Generic screen hosts a workbench tab can render (bespoke screens resolve by command key). */
export const CBS_SCREEN_COMPONENTS = {
  DYNAMIC_FORM: "DYNAMIC_FORM",
  INQUIRY_SCREEN: "INQUIRY_SCREEN",
} as const;

/** Two-step inquiry flow: criteria selection, then the result grid. */
export const CBS_INQUIRY_STEP = {
  SELECTION: "SELECTION",
  RESULTS: "RESULTS",
} as const;
export type CbsInquiryStep = (typeof CBS_INQUIRY_STEP)[keyof typeof CBS_INQUIRY_STEP];
