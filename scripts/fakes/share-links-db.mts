// The short share links' migration in PGlite, called as PostgREST calls it:
// the public key's role, arguments by name, an error's status by its code.
import type { Rpc } from './share-links.mts';

export interface Database {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export async function databaseRpc(db: Database, migration: string | null): Promise<Rpc> {
  // Supabase's roles, and its default grants on what is made in public.
  await db.exec(`
    create role anon; create role authenticated;
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;`);
  if (migration) await db.exec(migration);
  // One call at a time: the role is the connection's.
  let last: Promise<unknown> = Promise.resolve();
  const call: Rpc = async (name, args) => {
    const names = Object.keys(args);
    await db.exec('set role anon');
    try {
      const { rows } = await db.query(`select public.${name}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as answer`, names.map((n) => args[n]));
      return { status: 200, body: rows[0].answer };
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      const status = /^PT\d{3}$/.test(code) ? Number(code.slice(2)) : code === '42883' ? 404 : code === '42501' ? 401 : /^2[23]/.test(code) ? 400 : 500;
      return { status, body: { code, message: (error as Error).message } };
    } finally { await db.exec('reset role'); }
  };
  return (name, args) => {
    const answer = last.then(() => call(name, args));
    last = answer.catch(() => {});
    return answer;
  };
}
