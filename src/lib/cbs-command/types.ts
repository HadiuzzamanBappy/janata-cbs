import type { InquiryTabState } from "@/lib/data-schemas";
import type {
  CbsCommandLetter,
  CbsOpenFunction,
  CbsRecordFunction,
  CbsRecordOrigin,
  CbsScreenMode,
  CbsUserSecurityContext,
} from "@/types";

// 1. Protocol Types & Enums
export type CommandType = "FORM" | "INQUIRY" | "SETTINGS";
export type LaunchTarget = "workspace" | "popup";
export const CBS_SETTINGS_TABS = ["profile", "appearance", "security"] as const;
export type CbsSettingsTabId = (typeof CBS_SETTINGS_TABS)[number];
export const CBS_SETTINGS_EVENT = "cbs:open-settings" as const;

// 2. Command AST (Parser Output)
export interface ParsedCommand {
  readonly raw: string;
  readonly isValid: boolean;
  readonly error?: string;
  readonly type: CommandType;
  readonly application: string;
  readonly title: string;
  /** `0` for a trailing comma (zero-auth), else `1`: the level the form or the model defines */
  readonly authLevel: number;
  readonly functionCode?: CbsCommandLetter;
  readonly screenMode: CbsScreenMode;
  readonly target?: string;
  readonly version?: string;
  readonly recordId?: string;
}

// 3. Execution Payloads & Options

export interface ExecutionOptions {
  readonly user?: CbsUserSecurityContext | null;
  readonly target?: LaunchTarget;
  readonly tabId?: string;
  readonly menuNodeId?: string;
  readonly title?: string;
  readonly screenMode?: CbsScreenMode;
  readonly recordId?: string;
  /** The function the record is opened with; otherwise the typed letter's (`openFunctionOfLetter`) */
  readonly openFunction?: CbsOpenFunction;
  /** Where the open record came from; a popup of a `new` record keeps its draft instead of re-reading it */
  readonly recordOrigin?: CbsRecordOrigin;
  /** Seed data for a workspace tab. Popups read a draft staged with `setWorkbenchDraft(tabId)`. */
  readonly formData?: Record<string, unknown>;
  readonly inquiryState?: InquiryTabState;
  readonly silent?: boolean;
  readonly onError?: (error: string) => void;
}

// 4. Validation & Handler Contracts
export interface CommandValidationResult {
  readonly allowed: boolean;
  readonly reason?: string;
  readonly requiredRight?: CbsRecordFunction;
}

export interface CommandHandler {
  readonly type: CommandType;
  canHandle(rawInput: string, trimmedUpper: string): boolean;
  parse(rawInput: string, trimmedUpper: string): ParsedCommand;
  execute?(command: ParsedCommand, options?: ExecutionOptions): boolean;
}
