import {
  AUDIT_COLUMN,
  CBS_PROPERTY_TYPE,
  type ModelConfigRecord,
  type ModelProperty,
  modelConfigRecordSchema,
  resolvePhysicalLength,
  resolvePhysicalStructure,
  storedAuthLevelSchema,
} from "@/lib/data-schemas";

/**
 * A `MODEL.DEFINITION` record from the core (the flat `data` of a `GET` + `S` reply), checked by
 * the read schema; `null` when it fails. Every stored model passed the proxy's save or hold check,
 * so one that fails came from outside the app and is fixed at the core.
 */
export function parseModelConfigRecord(data: unknown): ModelConfigRecord | null {
  const parsed = modelConfigRecordSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * One column as the database stores it: its type's structure and length, `MODELNAME` only on a
 * `String` or `Number` column (upper case), and sub-columns only on an `Array` (`[]` elsewhere).
 * The core's own `auditData` column goes back as the core sent it.
 */
function sanitizeModelProperty(prop: ModelProperty): ModelProperty {
  if (prop.NAME === AUDIT_COLUMN) return prop;
  const canLinkModel =
    prop.TYPE === CBS_PROPERTY_TYPE.STRING || prop.TYPE === CBS_PROPERTY_TYPE.NUMBER;
  return {
    SN: prop.SN,
    NAME: prop.NAME.trim(),
    TYPE: prop.TYPE,
    STRUCTURE: resolvePhysicalStructure(prop.TYPE, prop.STRUCTURE),
    LENGTH: resolvePhysicalLength(prop.TYPE, prop.LENGTH),
    REQUIRED: prop.REQUIRED,
    MODELNAME: canLinkModel ? prop.MODELNAME.trim().toUpperCase() : "",
    PROP:
      prop.TYPE === CBS_PROPERTY_TYPE.ARRAY
        ? (prop.PROP ?? []).map((sub) => sanitizeModelProperty(sub))
        : [],
  };
}

/**
 * The designer's model as the core stores it, for a save, a hold, the preview and the JSON tab:
 * typed text trimmed, every key written (empty values too), and every column cleaned. A cleared
 * auth level is the designer's `""` and reads as `DEFAULT_AUTH_LEVEL`. `auditData` is kept for the
 * preview and the JSON tab; the proxy drops it before a save or hold reaches the core.
 */
export function sanitizeModelConfigRecord(record: ModelConfigRecord): ModelConfigRecord {
  const [idDef] = record.IDDEF;
  return {
    _DEVBY: record._DEVBY,
    _DEVDATE: record._DEVDATE,
    DESCRIPTION: record.DESCRIPTION.trim(),
    PREFIX: record.PREFIX.trim(),
    TABLENAME: record.TABLENAME.trim(),
    USERDEFINEID: record.USERDEFINEID,
    ACCESS: record.ACCESS,
    READONLY: record.READONLY,
    SEARCHABLE: record.SEARCHABLE,
    ASSOCIATES: record.ASSOCIATES,
    AUTHLEVEL: storedAuthLevelSchema.parse(record.AUTHLEVEL),
    SERVICEPATH: record.SERVICEPATH.trim(),
    IDDEF: [
      {
        IDPREFIX: idDef.IDPREFIX.trim(),
        // A number column: no sequence length ("", "0") is stored as 0
        SEQUENCELENGTH: Number(idDef.SEQUENCELENGTH) === 0 ? 0 : idDef.SEQUENCELENGTH,
        SEQUENCERESET: idDef.SEQUENCERESET,
        SEQRESETPERIOD: idDef.SEQRESETPERIOD,
        IDPATTERN: idDef.IDPATTERN.trim(),
      },
    ],
    PROPERTIES: record.PROPERTIES.map((prop) => sanitizeModelProperty(prop)),
    ...(record.auditData ? { auditData: record.auditData } : {}),
  };
}
