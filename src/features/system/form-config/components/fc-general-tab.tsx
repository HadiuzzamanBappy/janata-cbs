/**
 * @fileoverview Form Configuration General Metadata Tab.
 * Configures the top-level form title, description and authorization level.
 *
 * @module features/system/form-config/components/fc-general-tab
 */

"use client";

import * as React from "react";
import { FormRenderer } from "@/components/cbs-form-engine";
import { setFieldValue } from "@/lib/cbs-form-spec";
import { tabFieldErrors } from "@/lib/cbs-screen";
import type { AuditStamp, FormConfigRecord } from "@/lib/data-schemas";
import { CBS_EDIT_MODE, CBS_VIEW_MODE, type CbsRecordStatus } from "@/types";
import { FORM_CONFIG_SECTIONS } from "../fields/fc-general-fields";
import type { FormConfigValidationError } from "../hooks/fc-validation";

export interface FcGeneralTabProps {
  formData: FormConfigRecord;
  setFormData: React.Dispatch<React.SetStateAction<FormConfigRecord>>;
  isReadOnly?: boolean;
  validationErrors?: FormConfigValidationError[];
  audit: AuditStamp | undefined;
  auditStatus: CbsRecordStatus;
}

export function FcGeneralTab({
  formData,
  setFormData,
  isReadOnly = false,
  validationErrors = [],
  audit,
  auditStatus,
}: FcGeneralTabProps) {
  const errorMap = React.useMemo(
    () => tabFieldErrors(validationErrors, "general"),
    [validationErrors],
  );

  // Values are stored as typed; a cleared Authorization Level is saved as none (the model's applies)
  const handleFieldChange = React.useCallback(
    (fieldKey: string, value: unknown) => {
      setFormData((prev) => setFieldValue(prev, fieldKey, value));
    },
    [setFormData],
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl space-y-3 pb-8">
        <FormRenderer
          frmElements={{ sections: FORM_CONFIG_SECTIONS }}
          values={formData}
          onChange={handleFieldChange}
          errors={errorMap}
          disabled={isReadOnly}
          mode={isReadOnly ? CBS_VIEW_MODE : CBS_EDIT_MODE}
          audit={audit}
          auditStatus={auditStatus}
          showAuditSection={true}
          auditVariant="card"
        />
      </div>
    </div>
  );
}
