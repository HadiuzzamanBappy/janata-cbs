"use client";

import { InquiryPreview } from "@/components/cbs-inquiry-engine";
import { readAuditStamp } from "@/lib/data-parsers";
import { type InquiryConfigRecord, recordStatusOf } from "@/lib/data-schemas";
import { CbsRecordStatus } from "@/types";

export interface IcPreviewTabProps {
  inquiryId: string;
  formData: InquiryConfigRecord;
  isDirty: boolean;
}

/**
 * The designer's Live Preview: the draft's layout over the saved, live inquiry's data. The draft
 * differs from it when edited, never saved (no audit stamp), or saved but not live.
 */
export function IcPreviewTab({ inquiryId, formData, isDirty }: IcPreviewTabProps) {
  const stamp = readAuditStamp(formData.auditData);
  const isLive = stamp !== undefined && recordStatusOf(stamp) === CbsRecordStatus.LIVE;
  return (
    <InquiryPreview inquiryId={inquiryId} config={formData} draftDiffers={isDirty || !isLive} />
  );
}
