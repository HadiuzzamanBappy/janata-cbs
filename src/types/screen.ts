/**
 * Screen states: form modes, inquiry steps, where a record came from and which generic screen to draw.
 */

/** A form with no record open: the record lookup. */
export const CBS_IDLE_MODE = "IDLE" as const;
/** A record open read-only, with the actions that work on it (Verify, Authorize, Reject, Delete). */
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

/** The generic screens a tab can show; a bespoke screen is found by its command instead. */
export const CBS_SCREEN_COMPONENTS = {
  DYNAMIC_FORM: "DYNAMIC_FORM",
  INQUIRY_SCREEN: "INQUIRY_SCREEN",
} as const;

/** The two steps of an inquiry: enter the filters, then see the result grid. */
export const CBS_INQUIRY_STEP = {
  SELECTION: "SELECTION",
  RESULTS: "RESULTS",
} as const;
export type CbsInquiryStep = (typeof CBS_INQUIRY_STEP)[keyof typeof CBS_INQUIRY_STEP];
