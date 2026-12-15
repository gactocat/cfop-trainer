import { getPersistenceSnapshot } from '@/lib/persistence';
import { getSupabase } from '@/lib/supabase';
import type { InquiryContext } from '@/lib/inquiry/inquiry';

// The inquiries as developers read them (/inquiries): every inquiry, by
// status, newest first, read under the table's policy (developers only),
// marked done or open again and noted through the database's functions
// (supabase/migrations/20261214000000_inquiries.sql).

export type InquiryStatus = 'open' | 'done';

export interface Inquiry {
  id: string;
  created_at: string;
  user_id: string | null;
  reply_email: string | null;
  category: string | null;
  message: string;
  context: Partial<InquiryContext>;
  status: InquiryStatus;
  handled_at: string | null;
  staff_note: string | null;
}

export const INQUIRIES_PAGE = 50;
const COLUMNS = 'id, created_at, user_id, reply_email, category, message, context, status, handled_at, staff_note';

function account() {
  const client = getSupabase();
  if (!client || !getPersistenceSnapshot().userId) throw new Error('Not signed in');
  return client;
}

export async function listInquiries(status: InquiryStatus): Promise<Inquiry[]> {
  const { data, error } = await account().from('inquiries').select(COLUMNS)
    .eq('status', status).order('created_at', { ascending: false }).limit(INQUIRIES_PAGE);
  if (error) throw error;
  return data as Inquiry[];
}

/** How many inquiries are still open (not marked done), counted by the database. */
export async function countOpenInquiries(): Promise<number> {
  const { count, error } = await account().from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'open');
  if (error) throw error;
  return count ?? 0;
}

export async function setInquiryStatus(id: string, status: InquiryStatus): Promise<void> {
  const { data, error } = await account().rpc('set_inquiry_status', { p_id: id, p_status: status });
  if (error) throw error;
  if (data !== true) throw new Error('Inquiry not found');
}

export async function setInquiryNote(id: string, note: string): Promise<void> {
  const { data, error } = await account().rpc('set_inquiry_note', { p_id: id, p_note: note });
  if (error) throw error;
  if (data !== true) throw new Error('Inquiry not found');
}

/** A reply to an inquiry as a mail draft: to its address, quoting what it said. */
export function replyMailto(inquiry: Pick<Inquiry, 'reply_email' | 'message' | 'created_at'>, intl: string): string | null {
  if (!inquiry.reply_email) return null;
  const when = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(inquiry.created_at));
  const quoted = inquiry.message.split('\n').map((line) => `> ${line}`).join('\n');
  const subject = 'CFOP Trainer';
  const body = `\n\n${when}:\n${quoted}\n`;
  return `mailto:${encodeURIComponent(inquiry.reply_email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** An inquiry as text, for the clipboard. */
export function inquiryText(inquiry: Inquiry): string {
  return [
    `Inquiry ${inquiry.id}`,
    `Sent: ${inquiry.created_at}`,
    `Category: ${inquiry.category ?? '-'}`,
    `Reply to: ${inquiry.reply_email ?? '-'}`,
    `Account: ${inquiry.user_id ?? '-'}`,
    '',
    inquiry.message,
    '',
    `Context: ${JSON.stringify(inquiry.context, null, 2)}`,
  ].join('\n');
}
