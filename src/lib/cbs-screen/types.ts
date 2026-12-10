// ============================================================================
// Core CBS Screen Blueprint & Scaffold Contracts
//
// Defines layout models, tabs, audit footers, validation errors, and
// component signatures for all CBS screens and workbenches.
// ============================================================================

import type * as React from "react";
import type { z } from "zod";
import type { AuditData } from "@/lib/data-schemas";
import type { CbsInquiryStep, CbsRecordFunction, CbsRecordOrigin, CbsScreenMode } from "@/types";

export interface MoreActionItem {
  readonly label: string;
  readonly command?: string;
  readonly onClick: () => void;
  readonly requiredRight?: CbsRecordFunction;
}

export interface CbsScreenValidationError<TTab extends string = string> {
  readonly id: string;
  readonly tab: TTab;
  readonly fieldKey: string;
  readonly message: string;
  readonly nodeId?: string;
}

export interface CbsPersistenceOptions<TRecord> {
  initialId?: string;
  tabId?: string;
  initialData: TRecord;
  schema?: z.ZodType<TRecord>;
  fallbackMode?: CbsScreenMode;
  ignoredKeys?: readonly string[];
}

export type CbsScreenLayoutVariant = "system" | "form" | "inquiry" | "custom";

export interface CbsScreenTab<TTab extends string = string> {
  id: TTab;
  label: string;
  icon?: React.ReactNode;
  badgeCount?: number;
  content: React.ReactNode;
}

export interface RecordLookupItem {
  id: string;
  label?: string;
  details?: string;
}

export interface CbsScreenScaffoldProps<TTab extends string = string> {
  // 1. Header Props
  title: string;
  commandCode: string;
  recordId?: string;
  mode?: CbsScreenMode;
  /** Where the open record came from: Commit needs `N` for a new record, `U` for a loaded one */
  recordOrigin?: CbsRecordOrigin | null;
  isDirty?: boolean;
  auditContext?: AuditData;
  onRecordIdChange?: (id: string) => void;
  onRecordSearch?: (id: string) => void;
  onCreateNew?: (newId?: string) => void;
  onReturnToSearch?: () => void;
  onReset?: () => void;
  onValidate?: () => void;
  onSubmit?: () => void;
  onHold?: () => void;
  onDelete?: () => void;
  /** IDLE: read the record, then `VIEW` */
  onView?: () => void;
  /** IDLE: read the record, then ask for `EDIT` */
  onAmend?: () => void;
  /** VIEW: switch to `EDIT` locally */
  onEdit?: () => void;
  onAuthorize?: () => void;
  onReverse?: () => void;
  submitting?: boolean;
  availableItems?: RecordLookupItem[];
  moreActions?: MoreActionItem[];

  // 1.1 Inquiry Variant Header Props
  inquiryStep?: CbsInquiryStep;
  onInquiryBackToSelection?: () => void;
  onInquiryRefresh?: () => void;
  onInquiryPrintLocal?: () => void;
  onInquiryExportCSV?: () => void;
  onInquiryExportHTML?: () => void;
  onInquiryExportXML?: () => void;

  // 2. Idle State Configuration
  idleMessage?: string;

  // 3. Admin Tabs Variant Configuration
  variant?: CbsScreenLayoutVariant;
  tabs?: CbsScreenTab<TTab>[];
  activeTab?: TTab;
  onActiveTabChange?: (tab: TTab) => void;
  rightTabContent?: React.ReactNode;
  validationErrors?: CbsScreenValidationError<TTab>[];

  // 4. Children for "form", "inquiry" or "custom" variants
  children?: React.ReactNode;
  className?: string;
}

/** Standard props passed to any CBS Screen container/component by the screen resolver */
export interface CbsScreenProps {
  command: string;
  tabId?: string;
  className?: string;
}

export type CbsScreenComponent = React.ComponentType<CbsScreenProps>;
