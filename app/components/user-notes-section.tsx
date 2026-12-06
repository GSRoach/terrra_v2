"use client";

import { useState } from "react";
import {
  createUserNote,
  deleteUserNote,
  downloadUserNotesJson,
  listUserNotes,
  updateUserNote,
  type UserNote,
  type UserNoteTargetType,
} from "../lib/user-notes";
import type { Language } from "../lib/types";

const copy = {
  en: {
    heading: "My Notes",
    badge: "Local Only",
    exportBtn: "Export JSON",
    dateLabel: "Observed date",
    placeholder: "Write a personal field observation, visit note, or reminder...",
    saveBtn: "Save note",
    editBtn: "Edit",
    deleteBtn: "Delete",
    saveEditBtn: "Save changes",
    cancelBtn: "Cancel",
    empty: "No personal notes recorded here yet.",
    firstSaveNotice:
      "Notes are stored only in this browser locally. Clearing browser data will remove them—you can export a JSON backup anytime.",
  },
  zh: {
    heading: "我的记录",
    badge: "仅本机保存",
    exportBtn: "导出 JSON",
    dateLabel: "观察日期",
    placeholder: "记录你的实地观察、到访印象或地理笔记...",
    saveBtn: "保存记录",
    editBtn: "编辑",
    deleteBtn: "删除",
    saveEditBtn: "保存修改",
    cancelBtn: "取消",
    empty: "尚未在此地点留下个人记录。",
    firstSaveNotice: "记录仅保存在当前浏览器本地，清除浏览器数据会丢失，可随时导出备份。",
  },
};

type UserNotesSectionProps = {
  targetType: UserNoteTargetType;
  targetId: string;
  language: Language;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function UserNotesSection({ targetType, targetId, language }: UserNotesSectionProps) {
  const [notes, setNotes] = useState<UserNote[]>(() => listUserNotes(targetType, targetId));
  const [content, setContent] = useState("");
  const [observedDate, setObservedDate] = useState(() => todayIso());
  const [showFirstSaveNotice, setShowFirstSaveNotice] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editDate, setEditDate] = useState("");

  const text = copy[language];

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    const { isFirstSave } = createUserNote({
      targetType,
      targetId,
      observedDate,
      content,
    });
    setNotes(listUserNotes(targetType, targetId));
    setContent("");
    if (isFirstSave) setShowFirstSaveNotice(true);
  };

  const handleStartEdit = (note: UserNote) => {
    setEditingId(note.id);
    setEditContent(note.content);
    setEditDate(note.observedDate);
  };

  const handleCommitEdit = (id: string) => {
    if (!editContent.trim()) return;
    updateUserNote(id, { content: editContent, observedDate: editDate });
    setNotes(listUserNotes(targetType, targetId));
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    deleteUserNote(id);
    setNotes(listUserNotes(targetType, targetId));
    if (editingId === id) setEditingId(null);
  };

  return (
    <section
      className="user-notes-section"
      data-notes-target={`${targetType}:${targetId}`}
      aria-label={text.heading}
    >
      <div className="user-notes-head">
        <div className="user-notes-title">
          <h3>{text.heading}</h3>
          <span className="user-notes-badge">{text.badge}</span>
        </div>
        <button
          type="button"
          className="user-notes-export"
          data-notes-export="true"
          onClick={downloadUserNotesJson}
        >
          {text.exportBtn}
        </button>
      </div>

      {showFirstSaveNotice && (
        <p className="user-notes-notice" role="status" data-notes-first-save="true">
          {text.firstSaveNotice}
        </p>
      )}

      <form className="user-notes-form" onSubmit={handleAdd}>
        <label className="user-notes-date-row">
          <span>{text.dateLabel}</span>
          <input
            type="date"
            value={observedDate}
            onChange={(e) => setObservedDate(e.target.value)}
            data-notes-date-input="true"
          />
        </label>
        <textarea
          className="user-notes-textarea"
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={text.placeholder}
          aria-label={text.placeholder}
          data-notes-content-input="true"
        />
        <button
          type="submit"
          className="country-panel-action-btn"
          disabled={!content.trim()}
          data-notes-save-btn="true"
        >
          {text.saveBtn}
        </button>
      </form>

      {notes.length === 0 ? (
        <p className="country-panel-overview is-muted" data-notes-empty="true">
          {text.empty}
        </p>
      ) : (
        <ul className="user-notes-list">
          {notes.map((note) => (
            <li key={note.id} className="user-note-item" data-note-id={note.id}>
              {editingId === note.id ? (
                <div className="user-note-edit">
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    data-note-edit-date="true"
                  />
                  <textarea
                    className="user-notes-textarea"
                    rows={2}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    data-note-edit-input="true"
                  />
                  <div className="user-note-actions">
                    <button
                      type="button"
                      className="country-panel-action-btn"
                      data-note-edit-save="true"
                      onClick={() => handleCommitEdit(note.id)}
                    >
                      {text.saveEditBtn}
                    </button>
                    <button
                      type="button"
                      className="user-note-link-btn"
                      onClick={() => setEditingId(null)}
                    >
                      {text.cancelBtn}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="user-note-meta">
                    <time>{note.observedDate}</time>
                    <div className="user-note-actions">
                      <button
                        type="button"
                        className="user-note-link-btn"
                        data-note-edit-btn="true"
                        onClick={() => handleStartEdit(note)}
                      >
                        {text.editBtn}
                      </button>
                      <button
                        type="button"
                        className="user-note-link-btn is-danger"
                        data-note-delete-btn="true"
                        onClick={() => handleDelete(note.id)}
                      >
                        {text.deleteBtn}
                      </button>
                    </div>
                  </div>
                  <p className="user-note-content" data-note-content="true">
                    {note.content}
                  </p>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
