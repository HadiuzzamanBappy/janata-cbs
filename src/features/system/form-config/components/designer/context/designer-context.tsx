"use client";

import * as React from "react";
import { isLooseFieldSection } from "@/lib/cbs-form-spec";
import type { FormElement } from "@/lib/data-schemas";
import { createDesignerField, findFieldDeep } from "../../../hooks/fc-field-tree";
import { dispatchPaletteDrop } from "../canvas/canvas-drop-dispatcher";
import type { PaletteDragPayload, PaletteDropTarget } from "../canvas/drag-payload";
import type { DesignerContextValue, DesignerProviderProps } from "./designer-context-types";

export type { DesignerContextValue, DesignerProviderProps };

const DesignerContext = React.createContext<DesignerContextValue | null>(null);

export function DesignerProvider({
  children,
  rootLayout,
  rootDensity,
  onUpdateFormConfig,
  formId,
  onCopyFromForm,
  isCompact = false,
  targetModel,
  modelProperties,
  sections,
  selectedSectionId,
  selectedFieldId,
  onSelectSection,
  onSelectField,
  onAddSection,
  onUpdateSection,
  onRemoveSection,
  onAddFieldToSection,
  onUpdateField,
  onRemoveField,
  onReorderFields,
  onMoveFieldAcrossSections,
  onReorderSections,
  onConvertSectionZone,
  onUngroupSection,
  onMergeTabGroup,
  disabled,
  validationErrors = [],
}: DesignerProviderProps) {
  const [isPaletteOpen, setIsPaletteOpen] = React.useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = React.useState(false);
  const [tabScope, setTabScope] = React.useState<"container" | "item">("item");

  // The selected field may be an inner field of an object group (fc-field-tree)
  const activeLocation = React.useMemo(
    () => findFieldDeep(sections, selectedFieldId),
    [sections, selectedFieldId],
  );

  const activeSection = React.useMemo(() => {
    if (selectedSectionId) {
      return sections.find((s) => s.id === selectedSectionId) || null;
    }
    return activeLocation?.section ?? null;
  }, [sections, selectedSectionId, activeLocation]);

  const activeField = activeLocation?.field ?? null;
  const activeParentField = activeLocation?.parent ?? null;

  const usedFieldNames = React.useMemo(() => {
    return new Set(sections.flatMap((s) => (s.fields || []).map((f) => f.NAME)));
  }, [sections]);

  const getSectionErrors = React.useCallback(
    (sectionId: string) => {
      return validationErrors.filter((e) => e.tab === "formDesigner" && e.sectionId === sectionId);
    },
    [validationErrors],
  );

  const getFieldErrors = React.useCallback(
    (fieldId: string) => {
      return validationErrors.filter(
        (e) =>
          e.tab === "formDesigner" && (e.fieldId === fieldId || e.fieldKey.endsWith(`.${fieldId}`)),
      );
    },
    [validationErrors],
  );

  const togglePalette = React.useCallback(() => {
    setIsPaletteOpen((prev) => !prev);
    setIsInspectorOpen(false);
  }, []);

  const toggleInspector = React.useCallback(() => {
    setIsInspectorOpen((prev) => !prev);
    setIsPaletteOpen(false);
  }, []);

  const closeDrawers = React.useCallback(() => {
    setIsPaletteOpen(false);
    setIsInspectorOpen(false);
  }, []);

  const handlePaletteAddField = React.useCallback(
    (template: Partial<FormElement>) => {
      if (isCompact) {
        setIsPaletteOpen(false);
      }
      if (selectedSectionId) {
        const selSec = sections.find((s) => s.id === selectedSectionId);
        // Into the selected card or tab; with a loose field selected it becomes another loose field
        if (selSec && !isLooseFieldSection(selSec)) {
          onAddFieldToSection(selectedSectionId, template);
          return;
        }
      }
      const newField = createDesignerField(template, sections);
      onAddSection("field", { fields: [newField] });
    },
    [isCompact, selectedSectionId, sections, onAddFieldToSection, onAddSection],
  );

  const handleDropPaletteItem = React.useCallback(
    (payload: PaletteDragPayload, target: PaletteDropTarget) => {
      dispatchPaletteDrop({ payload, target, sections, onAddFieldToSection, onAddSection });
    },
    [sections, onAddFieldToSection, onAddSection],
  );

  const handleHighlightField = React.useCallback(
    (fieldName: string) => {
      for (const sec of sections) {
        const match = (sec.fields || []).find((f) => f.NAME === fieldName || f.SN === fieldName);
        if (match) {
          onSelectSection(sec.id);
          onSelectField(match.SN || match.NAME);
          if (isCompact) {
            setIsPaletteOpen(false);
            setIsInspectorOpen(true);
          }
          break;
        }
      }
    },
    [sections, onSelectSection, onSelectField, isCompact],
  );

  const handleCanvasSelectField = React.useCallback(
    (sectionId: string | null, fieldId: string | null) => {
      if (sectionId) onSelectSection(sectionId);
      onSelectField(fieldId);
      if (isCompact && (fieldId || sectionId)) {
        setIsInspectorOpen(true);
        setIsPaletteOpen(false);
      }
    },
    [onSelectSection, onSelectField, isCompact],
  );

  const handleCanvasSelectSection = React.useCallback(
    (sectionId: string | null) => {
      onSelectSection(sectionId);
      onSelectField(null);
      if (isCompact && sectionId) {
        setIsInspectorOpen(true);
        setIsPaletteOpen(false);
      }
    },
    [onSelectSection, onSelectField, isCompact],
  );

  const handleCanvasBackgroundClick = React.useCallback(() => {
    onSelectSection(null);
    onSelectField(null);
  }, [onSelectSection, onSelectField]);

  const hasSelection = Boolean(selectedFieldId || selectedSectionId);

  const value = React.useMemo<DesignerContextValue>(
    () => ({
      rootLayout,
      rootDensity,
      onUpdateFormConfig,
      formId,
      onCopyFromForm,
      targetModel,
      modelProperties,
      sections,
      selectedSectionId,
      selectedFieldId,
      activeSection,
      activeField,
      activeParentField,
      tabScope,
      setTabScope,
      usedFieldNames,
      disabled,
      validationErrors,
      getSectionErrors,
      getFieldErrors,
      isCompact,
      isPaletteOpen,
      isInspectorOpen,
      hasSelection,
      setIsPaletteOpen,
      setIsInspectorOpen,
      togglePalette,
      toggleInspector,
      closeDrawers,
      onSelectSection,
      onSelectField,
      handleHighlightField,
      handleCanvasSelectField,
      handleCanvasSelectSection,
      handleCanvasBackgroundClick,
      onAddSection,
      onUpdateSection,
      onRemoveSection,
      onAddFieldToSection,
      onUpdateField,
      onRemoveField,
      onReorderFields,
      onMoveFieldAcrossSections,
      onReorderSections,
      onConvertSectionZone,
      onUngroupSection,
      onMergeTabGroup,
      handlePaletteAddField,
      handleDropPaletteItem,
    }),
    [
      targetModel,
      modelProperties,
      sections,
      selectedSectionId,
      selectedFieldId,
      activeSection,
      activeField,
      activeParentField,
      tabScope,
      setTabScope,
      usedFieldNames,
      disabled,
      validationErrors,
      getSectionErrors,
      getFieldErrors,
      isCompact,
      isPaletteOpen,
      isInspectorOpen,
      hasSelection,
      togglePalette,
      toggleInspector,
      closeDrawers,
      onSelectSection,
      onSelectField,
      handleHighlightField,
      handleCanvasSelectField,
      handleCanvasSelectSection,
      handleCanvasBackgroundClick,
      onAddSection,
      onUpdateSection,
      onRemoveSection,
      onAddFieldToSection,
      onUpdateField,
      onRemoveField,
      onReorderFields,
      onMoveFieldAcrossSections,
      onReorderSections,
      onConvertSectionZone,
      onUngroupSection,
      onMergeTabGroup,
      handlePaletteAddField,
      handleDropPaletteItem,
      rootLayout,
      rootDensity,
      onUpdateFormConfig,
      formId,
      onCopyFromForm,
    ],
  );

  return <DesignerContext.Provider value={value}>{children}</DesignerContext.Provider>;
}

export function useOptionalDesignerContext(): DesignerContextValue | null {
  return React.useContext(DesignerContext);
}

export function useDesignerContext(): DesignerContextValue {
  const context = useOptionalDesignerContext();
  if (!context) {
    throw new Error("useDesignerContext must be used within a DesignerProvider");
  }
  return context;
}
