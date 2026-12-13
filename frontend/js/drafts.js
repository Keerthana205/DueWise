export function createEmptyDrafts() {
  return {
    addText: "",
    manual: null,
    reviewEdits: null,
  };
}

export function clearAllDrafts(drafts) {
  if (!drafts) return createEmptyDrafts();
  drafts.addText = "";
  drafts.manual = null;
  drafts.reviewEdits = null;
  return drafts;
}

export function isManualDraftDirty(draft, todayIso) {
  if (!draft) return false;
  return (
    (draft.title || "") !== "" ||
    (draft.due_date || todayIso) !== todayIso ||
    (draft.due_time || "") !== "" ||
    (draft.category || "student") !== "student" ||
    (draft.priority || "medium") !== "medium" ||
    (draft.notes || "") !== ""
  );
}

export function hasUnsavedContent(drafts, reviewItems, todayIso) {
  if (drafts && typeof drafts.addText === "string" && drafts.addText.length > 0) {
    return true;
  }
  if (Array.isArray(reviewItems) && reviewItems.length > 0) {
    return true;
  }
  if (drafts && Array.isArray(drafts.manual) && drafts.manual.length > 0) {
    if (drafts.manual.length > 1) return true;
    return drafts.manual.some((d) => isManualDraftDirty(d, todayIso));
  }
  return false;
}
