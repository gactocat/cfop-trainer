-- Replies stay readable by column only: the token hash is never the app's.
-- Undoes any table-wide select granted by hand and grants the same columns
-- as 20261129000000_dev_note_replies.sql, whichever state the database is in.
revoke select on public.dev_note_replies from authenticated;
grant select (id, note_id, body, author, created_at) on public.dev_note_replies to authenticated;
