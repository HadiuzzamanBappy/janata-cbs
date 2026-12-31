import { type InquiryConfigRecord, inquiryConfigRecordSchema } from "@/lib/data-schemas";

/**
 * An `INQUIRY.SCHEMA` record from the core (the flat `data` of a `GET` reply), checked by the read schema,
 * which trims the text settings once and fills the defaults. Every stored inquiry passed the
 * proxy's save or hold check, so one that fails came from outside the app and is fixed at the core.
 */
export function parseInquiryConfig(
  data: unknown,
): { success: true; data: InquiryConfigRecord } | { success: false; error: string } {
  const parsed = inquiryConfigRecordSchema.safeParse(data);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      success: false,
      error: `The inquiry record fails its schema at ${issue.path.join(".") || "the record"}: ${issue.message}`,
    };
  }
  return { success: true, data: parsed.data };
}

/**
 * The designer's inquiry as the core stores it, for a save, a hold, the validation and the JSON
 * tab: the read schema's own cleaning (text settings trimmed, a blank setting read as its default,
 * unknown keys dropped). A blank display label stays blank, so the save rules ask for one.
 */
export function sanitizeInquiryConfigRecord(record: InquiryConfigRecord): InquiryConfigRecord {
  return inquiryConfigRecordSchema.parse(record);
}
