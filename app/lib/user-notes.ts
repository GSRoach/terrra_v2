export type UserNoteTargetType = "place" | "country";

export type UserNote = {
  id: string;
  targetType: UserNoteTargetType;
  targetId: string;
  observedDate: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export const USER_NOTES_STORAGE_KEY = "terra_user_notes_v1";
const FIRST_SAVE_ACK_KEY = "terra_user_notes_notice_shown_v1";

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readAllNotes(): UserNote[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(USER_NOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UserNote =>
        Boolean(item) &&
        typeof item.id === "string" &&
        (item.targetType === "place" || item.targetType === "country") &&
        typeof item.targetId === "string" &&
        typeof item.content === "string",
    );
  } catch {
    return [];
  }
}

function writeAllNotes(notes: UserNote[]): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(USER_NOTES_STORAGE_KEY, JSON.stringify(notes));
}

function generateNoteId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function listUserNotes(targetType?: UserNoteTargetType, targetId?: string): UserNote[] {
  const all = readAllNotes();
  const filtered =
    targetType && targetId
      ? all.filter((n) => n.targetType === targetType && n.targetId === targetId)
      : all;
  return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function createUserNote(input: {
  targetType: UserNoteTargetType;
  targetId: string;
  observedDate: string;
  content: string;
}): { note: UserNote; isFirstSave: boolean } {
  const trimmed = input.content.trim();
  if (!trimmed) {
    throw new Error("Note content cannot be empty");
  }
  const now = new Date().toISOString();
  const note: UserNote = {
    id: generateNoteId(),
    targetType: input.targetType,
    targetId: input.targetId,
    observedDate: input.observedDate || now.slice(0, 10),
    content: trimmed,
    createdAt: now,
    updatedAt: now,
  };
  const all = readAllNotes();
  const isFirstSave =
    canUseStorage() && !window.localStorage.getItem(FIRST_SAVE_ACK_KEY) && all.length === 0;
  writeAllNotes([note, ...all]);
  if (isFirstSave && canUseStorage()) {
    window.localStorage.setItem(FIRST_SAVE_ACK_KEY, "1");
  }
  return { note, isFirstSave };
}

export function updateUserNote(
  id: string,
  patch: { observedDate?: string; content?: string },
): UserNote | null {
  const all = readAllNotes();
  const idx = all.findIndex((n) => n.id === id);
  if (idx === -1) return null;
  const current = all[idx];
  const nextContent = patch.content !== undefined ? patch.content.trim() : current.content;
  if (!nextContent) return null;
  const updated: UserNote = {
    ...current,
    observedDate: patch.observedDate ?? current.observedDate,
    content: nextContent,
    updatedAt: new Date().toISOString(),
  };
  all[idx] = updated;
  writeAllNotes(all);
  return updated;
}

export function deleteUserNote(id: string): boolean {
  const all = readAllNotes();
  const next = all.filter((n) => n.id !== id);
  if (next.length === all.length) return false;
  writeAllNotes(next);
  return true;
}

export function exportUserNotesJson(): string {
  const notes = readAllNotes();
  return JSON.stringify(
    {
      schema: "terra.user-notes.v1",
      exportedAt: new Date().toISOString(),
      count: notes.length,
      notes,
    },
    null,
    2,
  );
}

export function downloadUserNotesJson(): void {
  if (typeof window === "undefined") return;
  const json = exportUserNotesJson();
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `terra-my-notes-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
