/**
 * Canonical CBS UI Screen & Workspace Presentation Modes
 */

/** A form with no record open: the record lookup. */
export const CBS_IDLE_MODE = "IDLE" as const;
/** A record open read-only, with the actions that work on it (Edit, Authorize, Reverse, Delete). */
export const CBS_VIEW_MODE = "VIEW" as const;
/** A record (new or loaded) open for editing, with Commit and Hold. */
export const CBS_EDIT_MODE = "EDIT" as const;

/**
 * The three states of a form. Each kind of screen owns its states: an inquiry has
 * `CBS_INQUIRY_STEP`. Record function letters are never screen states.
 */
export const CBS_SCREEN_MODES = [CBS_IDLE_MODE, CBS_VIEW_MODE, CBS_EDIT_MODE] as const;
export type CbsScreenMode = (typeof CBS_SCREEN_MODES)[number];

/**
 * Where the open record came from, set once when it opens: `new` (a new ID, never saved, so
 * Commit inserts) or `loaded` (the core returned it, so Commit updates). `null` with no record.
 */
export const CBS_RECORD_ORIGIN = {
  NEW: "new",
  LOADED: "loaded",
} as const;
export type CbsRecordOrigin = (typeof CBS_RECORD_ORIGIN)[keyof typeof CBS_RECORD_ORIGIN];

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
