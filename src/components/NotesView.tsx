import React, { useMemo, useState } from 'react';
import { ChevronDown, Search, Trash2, X } from 'lucide-react';
import { Customer, FieldNote } from '../types';

interface NotesViewProps {
  notes: FieldNote[];
  customers: Customer[];
  onCreateNote: (title: string, body: string) => void;
  onUpdateNote: (id: number, title: string, body: string) => void;
  onDeleteNote: (id: number) => void;
}

function formatAutoNoteDate(now = new Date()): string {
  const datePart = now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} • ${timePart}`;
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  customers,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [search, setSearch] = useState('');

  // Single inline expanded card state
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);

  const customerById = useMemo(() => {
    const map = new Map<number, Customer>();
    customers.forEach((c) => map.set(c.id, c));
    return map;
  }, [customers]);

  const customerNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    customers.forEach((c) => {
      const clean = (c.name || '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        names.push(clean);
      }
    });
    return names.sort((a, b) => a.localeCompare(b));
  }, [customers]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = notes.filter((n) => {
      if (!q) return true;
      const linkedCustomerName = n.linkedCustomerId
        ? customerById.get(n.linkedCustomerId)?.name || ''
        : '';
      return (
        (n.title || '').toLowerCase().includes(q) ||
        (n.body || '').toLowerCase().includes(q) ||
        (n.date || '').toLowerCase().includes(q) ||
        linkedCustomerName.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => b.id - a.id);
  }, [notes, search, customerById]);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    const trimmedBody = newBody.trim();
    if (!trimmedTitle && !trimmedBody) return;

    const finalTitle = trimmedTitle || formatAutoNoteDate();
    onCreateNote(finalTitle, trimmedBody);
    setNewTitle('');
    setNewBody('');
    setPendingDeleteId(null);
  };

  const handleToggleExpand = (note: FieldNote) => {
    setPendingDeleteId(null);
    if (expandedId === note.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(note.id);
    setEditTitle(note.title || '');
    setEditBody(note.body || '');
  };

  const handleSaveInline = (note: FieldNote) => {
    const trimmedTitle = editTitle.trim();
    const trimmedBody = editBody.trim();
    const finalTitle = trimmedTitle || note.date || formatAutoNoteDate();
    onUpdateNote(note.id, finalTitle, trimmedBody);
    setExpandedId(null);
  };

  const handleDeleteClick = (e: React.MouseEvent, noteId: number) => {
    e.stopPropagation();
    if (pendingDeleteId !== noteId) {
      setPendingDeleteId(noteId);
      return;
    }
    if (expandedId === noteId) {
      setExpandedId(null);
    }
    setPendingDeleteId(null);
    onDeleteNote(noteId);
  };

  const canSaveNew = Boolean(newTitle.trim() || newBody.trim());

  return (
    <div data-notes-view="true" className="space-y-5 max-w-2xl mx-auto pb-24">
      {/* Compact Header */}
      <div className="flex items-baseline justify-between gap-2 px-0.5">
        <h2 className="text-base font-black uppercase tracking-wide text-[#FACC15]">
          Field Notes
        </h2>
        <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
          {notes.length} {notes.length === 1 ? 'note' : 'notes'}
        </span>
      </div>

      {/* 1. Direct Quick-Add Note Card */}
      <form
        onSubmit={handleQuickAdd}
        data-quick-note-form="true"
        className="bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] border-l-4 border-l-[#FACC15] rounded-2xl p-3.5 space-y-2.5"
      >
        <input
          id="quick-note-title"
          data-quick-note-title="true"
          type="text"
          list="notes-customer-suggestions"
          autoComplete="off"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Title / Customer (optional)"
          className="w-full min-h-[42px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-xl px-3 py-2 text-sm font-semibold outline-none"
        />
        {customerNames.length > 0 && (
          <datalist id="notes-customer-suggestions">
            {customerNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        )}

        <textarea
          id="quick-note-body"
          data-quick-note-body="true"
          rows={4}
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
          placeholder="Type a quick field note..."
          className="w-full bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-xl px-3 py-2.5 text-sm leading-relaxed outline-none resize-y"
        />

        <button
          type="submit"
          data-quick-note-save="true"
          disabled={!canSaveNew}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#FACC15] hover:bg-[#eab308] disabled:opacity-45 disabled:hover:bg-[#FACC15] text-[#111111] font-black text-sm tracking-wide cursor-pointer disabled:cursor-not-allowed active:scale-[0.99] transition-all shadow-sm"
        >
          Save Note
        </button>
      </form>

      {/* 2. Single Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id="notes-search-input"
          data-notes-search="true"
          type="text"
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search notes by keyword or customer..."
          className="w-full min-h-[42px] bg-[var(--editor-muted-card-bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-xl pl-10 pr-9 py-2 text-sm outline-none"
        />
        {search && (
          <button
            type="button"
            data-notes-search-clear="true"
            aria-label="Clear search"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 3. Clean Collapsible Note Cards */}
      {filteredNotes.length === 0 ? (
        <div
          data-notes-empty="true"
          className="bg-[var(--editor-muted-card-bg)] border border-dashed border-[var(--editor-muted-card-border)] rounded-2xl p-6 text-center space-y-1"
        >
          <p className="text-sm font-bold text-[var(--text)]">
            {search.trim() ? 'No matching notes' : 'No notes yet'}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {search.trim()
              ? 'Try a different keyword or customer name.'
              : 'Type a quick note above and tap Save Note.'}
          </p>
        </div>
      ) : (
        <div data-notes-list="true" className="space-y-2.5">
          {filteredNotes.map((note) => {
            const isExpanded = expandedId === note.id;
            const linkedCustomerName = note.linkedCustomerId
              ? customerById.get(note.linkedCustomerId)?.name || ''
              : '';
            const rawTitle = (note.title || '').trim();
            const displayTitle = rawTitle || linkedCustomerName || note.date || 'Field Note';
            const showCustomerSuffix =
              Boolean(linkedCustomerName) &&
              !displayTitle.toLowerCase().includes(linkedCustomerName.toLowerCase());
            const previewText = (note.body || '').trim();

            return (
              <div
                key={note.id}
                data-note-card={note.id}
                data-note-expanded={isExpanded ? 'true' : 'false'}
                className={`bg-[var(--editor-room-card-bg)] border rounded-xl overflow-hidden transition-colors ${
                  isExpanded
                    ? 'border-[#FACC15]/60'
                    : 'border-[var(--editor-room-card-border)] hover:border-[#FACC15]/40'
                }`}
              >
                {/* Collapsed Summary Header */}
                <div className="flex items-start gap-1 pr-2">
                  <button
                    type="button"
                    data-note-card-header={note.id}
                    aria-expanded={isExpanded}
                    onClick={() => handleToggleExpand(note)}
                    className="flex-1 min-w-0 px-3.5 py-3 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-note-card-title={note.id}
                        className="text-sm font-extrabold text-[var(--text)] leading-snug truncate"
                      >
                        {displayTitle}
                        {showCustomerSuffix && (
                          <span className="font-semibold text-[var(--text-muted)]">
                            {' '}
                            — {linkedCustomerName}
                          </span>
                        )}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180 text-[#FACC15]' : ''
                        }`}
                      />
                    </div>

                    {!isExpanded && previewText && (
                      <p
                        data-note-card-preview={note.id}
                        className="text-xs text-[var(--text-muted)] leading-relaxed line-clamp-2 mt-1 whitespace-pre-line"
                      >
                        {previewText}
                      </p>
                    )}
                  </button>

                  <button
                    type="button"
                    data-note-delete={note.id}
                    data-note-delete-pending={pendingDeleteId === note.id ? 'true' : 'false'}
                    aria-label={
                      pendingDeleteId === note.id
                        ? `Confirm delete ${displayTitle}`
                        : `Delete ${displayTitle}`
                    }
                    title={pendingDeleteId === note.id ? 'Tap again to delete' : 'Delete note'}
                    onClick={(e) => handleDeleteClick(e, note.id)}
                    className={
                      pendingDeleteId === note.id
                        ? 'mt-2 px-2.5 h-8 rounded-lg bg-red-500/20 border border-red-400/60 text-red-300 text-[11px] font-extrabold flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all'
                        : 'mt-2 w-8 h-8 rounded-lg text-red-400/80 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center shrink-0 cursor-pointer transition-colors'
                    }
                  >
                    {pendingDeleteId === note.id ? (
                      <span>Delete?</span>
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Inline Expanded Editor */}
                {isExpanded && (
                  <div
                    data-note-card-body={note.id}
                    className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--editor-room-card-border)] space-y-2.5"
                  >
                    <input
                      type="text"
                      data-note-edit-title={note.id}
                      list="notes-customer-suggestions"
                      autoComplete="off"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Title or customer name (optional)"
                      className="w-full min-h-[40px] bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-xl px-3 py-2 text-sm font-semibold outline-none"
                    />

                    <textarea
                      data-note-edit-body={note.id}
                      rows={5}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      placeholder="Note details..."
                      className="w-full bg-[var(--bg)] border border-[var(--editor-muted-card-border)] focus:border-[#FACC15] text-[var(--text)] rounded-xl px-3 py-2.5 text-sm leading-relaxed outline-none resize-y"
                    />

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        {note.date}
                      </span>
                      <button
                        type="button"
                        data-note-edit-save={note.id}
                        onClick={() => handleSaveInline(note)}
                        className="min-h-[38px] px-5 py-1.5 rounded-xl bg-[#FACC15] hover:bg-[#eab308] text-[#111111] font-black text-xs tracking-wide cursor-pointer active:scale-95 transition-all"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
