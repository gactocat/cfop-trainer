// Replies to developer notes (dev_note_replies): what was done about a note,
// written by the developers' bot through scripts/reply-dev-note.mjs. Pure, so
// scripts/verify-dev-note-replies.mts can check it.

export interface DevNoteReply {
  id: string;
  note_id: string;
  body: string;
  author: string;
  created_at: string;
}

/** Replies by note, oldest first, as a conversation reads. */
export function groupReplies(rows: readonly DevNoteReply[]): Record<string, DevNoteReply[]> {
  const byNote: Record<string, DevNoteReply[]> = {};
  for (const row of rows) (byNote[row.note_id] ??= []).push(row);
  for (const replies of Object.values(byNote)) replies.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return byNote;
}
