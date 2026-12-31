// A stand-in for Supabase as an account needs it, for the checks of signing in
// to the apps: signing up with an email to confirm, a new password by email,
// the links in those emails (PKCE: each gives a code of use only to the app
// that asked for it, once), Google's ID token with its nonce, the session, the
// account's data and solves, and deleting the account by the real function's
// code. All of it in memory. The same answers for a browser's requests
// (`answer`) and for an emulator's (`serve`).
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createDeleteAccountHandler } from '../../supabase/functions/delete-account/handler.ts';

export interface Asked { method: string; url: string; headers: Record<string, string | undefined>; body: string }
export interface Answer { status: number; headers: Record<string, string>; body: string }
export interface Mail { to: string; kind: 'signup' | 'recovery'; link: string }
interface Account { id: string; email: string; password: string | null; confirmed: boolean; providers: string[]; madeAt: string; signedInAt: number; row: { data: Record<string, string>; revision: number } | null; solves: Map<string, { record: { event?: string; recordedAt?: string }; at: string }> }

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const claimsOf = (token: string | undefined) => { try { return JSON.parse(Buffer.from(token!.split('.')[1], 'base64url').toString()) as Record<string, unknown>; } catch { return {}; } };
const seconds = () => Math.floor(Date.now() / 1000);
/** Google's answer for a person, as its sheet gives it: made for `client`, with the nonce asked for in it. */
export const googleToken = (email: string, client: string, nonce: string) => `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iss: 'https://accounts.google.com', aud: client, sub: `google-${email}`, email, email_verified: true, nonce })}.c2lnbmF0dXJl`;

export class FakeSupabase {
  readonly accounts: Account[] = [];
  readonly mails: Mail[] = [];
  /** What was asked, `<method> <path>?<grant>`, and the answer's status. */
  readonly asked: string[] = [];
  /** Which client IDs Google's tokens may be for (Supabase's Client IDs). */
  googleClients: string[] = [];
  private readonly url: string;
  private readonly links = new Map<string, { account: Account; kind: Mail['kind']; challenge: string; to: string }>();
  private readonly codes = new Map<string, { account: Account; challenge: string }>();
  private readonly refresh = new Map<string, Account>();

  /** `url`: where the app has its server. */
  constructor(url: string) { this.url = url; }

  add(email: string, { password = null as string | null, providers = ['email'], data = null as Record<string, string> | null, confirmed = true } = {}): Account {
    const account: Account = { id: randomUUID(), email, password, confirmed, providers, madeAt: new Date().toISOString(), signedInAt: 0, row: data && { data, revision: 1 }, solves: new Map() };
    this.accounts.push(account);
    return account;
  }
  find(email: string) { return this.accounts.find((one) => one.email === email); }

  private userOf(account: Account) {
    return {
      id: account.id, aud: 'authenticated', role: 'authenticated', email: account.email, app_metadata: { provider: account.providers[0], providers: account.providers }, user_metadata: {},
      identities: account.providers.map((provider) => ({ id: account.id, provider })), created_at: account.madeAt, ...(account.confirmed ? { email_confirmed_at: account.madeAt } : {}),
    };
  }
  /** `method`: how they signed in; kept through a renewal, which is no sign-in. */
  private session(account: Account, method: string | null) {
    if (method) account.signedInAt = seconds();
    const token = randomUUID();
    this.refresh.set(token, account);
    return {
      access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: account.id, aud: 'authenticated', role: 'authenticated', exp: seconds() + 3600, amr: [{ method: method ?? 'oauth', timestamp: account.signedInAt }] })}.sig`,
      token_type: 'bearer', expires_in: 3600, expires_at: seconds() + 3600, refresh_token: token, user: this.userOf(account),
    };
  }
  private send(account: Account, kind: Mail['kind'], challenge: string, to: string) {
    const token = randomUUID();
    this.links.set(token, { account, kind, challenge, to });
    this.mails.push({ to: account.email, kind, link: `${this.url}/auth/v1/verify?token=${token}&type=${kind}&redirect_to=${encodeURIComponent(to)}` });
  }

  async answer({ method, url, headers, body }: Asked): Promise<Answer> {
    const { pathname, searchParams } = new URL(url);
    const given = await this.decide(method, pathname, searchParams, headers, body);
    this.asked.push(`${method} ${pathname}${searchParams.get('grant_type') ? `?${searchParams.get('grant_type')}` : ''} ${given.status}`);
    return { ...given, headers: { ...CORS, 'content-type': 'application/json', ...given.headers } };
  }

  private async decide(method: string, pathname: string, query: URLSearchParams, headers: Asked['headers'], body: string): Promise<Omit<Answer, 'headers'> & { headers?: Record<string, string> }> {
    const json = (value: unknown, status = 200) => ({ status, body: JSON.stringify(value) });
    const no = (code: string, status = 400) => json({ code: status, error_code: code, msg: code }, status);
    if (method === 'OPTIONS') return { status: 204, body: '' };
    const sent = (() => { try { return JSON.parse(body || '{}') as Record<string, unknown>; } catch { return {}; } })();
    const text = (name: string) => (typeof sent[name] === 'string' ? sent[name] as string : '');
    const to = query.get('redirect_to') ?? '';

    if (pathname === '/auth/v1/verify') {
      // Opened from the email, in whatever opens it: always on to the address asked for.
      const link = this.links.get(query.get('token') ?? '');
      this.links.delete(query.get('token') ?? '');
      if (!link) return { status: 303, headers: { location: `${to}?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired#error=access_denied&error_code=otp_expired` }, body: '' };
      link.account.confirmed = true;
      const code = randomUUID();
      this.codes.set(code, link);
      return { status: 303, headers: { location: `${link.to}?code=${code}` }, body: '' };
    }
    if (pathname === '/auth/v1/signup') {
      const had = this.find(text('email'));
      if (had?.confirmed) return json({ ...this.userOf(had), id: randomUUID(), identities: [] });
      const account = had ?? this.add(text('email'), { password: text('password'), confirmed: false });
      this.send(account, 'signup', text('code_challenge'), to);
      return json(this.userOf(account));
    }
    if (pathname === '/auth/v1/resend' || pathname === '/auth/v1/recover') {
      const account = this.find(text('email'));
      if (account) this.send(account, pathname.endsWith('recover') ? 'recovery' : 'signup', text('code_challenge'), to);
      return json({});
    }
    if (pathname === '/auth/v1/token') {
      const grant = query.get('grant_type');
      if (grant === 'password') {
        const account = this.find(text('email'));
        if (!account?.password || account.password !== text('password')) return no('invalid_credentials');
        return account.confirmed ? json(this.session(account, 'password')) : no('email_not_confirmed');
      }
      if (grant === 'pkce') {
        const code = this.codes.get(text('auth_code'));
        this.codes.delete(text('auth_code'));
        if (!code) return no('flow_state_not_found', 404);
        if (createHash('sha256').update(text('code_verifier')).digest('base64url') !== code.challenge) return no('bad_code_verifier');
        return json(this.session(code.account, 'otp'));
      }
      if (grant === 'refresh_token') {
        const account = this.refresh.get(text('refresh_token'));
        if (!account || !this.accounts.includes(account)) return no('refresh_token_not_found');
        return json(this.session(account, null));
      }
      if (grant === 'id_token') {
        const claims = claimsOf(text('id_token'));
        if (!this.googleClients.includes(String(claims.aud))) return no('unacceptable_audience');
        if (claims.nonce !== createHash('sha256').update(text('nonce')).digest('hex')) return no('nonces_mismatch');
        // The same address is the same person, as Supabase links them.
        const account = this.find(String(claims.email)) ?? this.add(String(claims.email), { providers: ['google'] });
        if (!account.providers.includes('google')) account.providers.push('google');
        return json(this.session(account, 'oauth'));
      }
      return no('unsupported_grant_type');
    }
    if (pathname === '/auth/v1/logout') return { status: 204, body: '' };
    if (pathname === '/auth/v1/health') return json({});

    const account = this.accounts.find(({ id }) => id === claimsOf(headers.authorization).sub);
    if (pathname === '/functions/v1/delete-account') {
      const service = createDeleteAccountHandler({
        url: this.url, anonKey: 'stand-in', serviceKey: 'service',
        // What only a set up function has (docs/auth/google-apple-setup.md): with it an Apple account is not deleted without Apple's own sign-in.
        apple: { teamId: 't', keyId: 'k', privateKey: '', servicesId: 's', bundleId: 'b' },
        fetcher: async (input, init) => {
          const path = String(input).slice(`${this.url}/auth/v1/`.length);
          if (path.startsWith('admin/users/')) { this.accounts.splice(this.accounts.findIndex(({ id }) => path.endsWith(id)), 1); return Response.json({}); }
          const { status, body: said } = await this.decide(init?.method ?? 'GET', `/auth/v1/${path.split('?')[0]}`, new URLSearchParams(path.split('?')[1]), Object.fromEntries(new Headers(init?.headers)), String(init?.body ?? ''));
          return new Response(said, { status });
        },
      });
      const answer = await service(new Request(`${this.url}${pathname}`, { method, headers: { authorization: headers.authorization ?? '', 'content-type': headers['content-type'] ?? '', ...(headers.origin ? { origin: headers.origin } : {}) }, body }));
      return { status: answer.status, body: await answer.text() };
    }
    if (!account) return pathname.startsWith('/auth/') ? no('user_not_found', 403) : json({ code: '42501', message: 'permission denied' }, 401);
    if (pathname === '/auth/v1/user') {
      if (method === 'PUT' && text('password')) account.password = text('password');
      return json(this.userOf(account));
    }
    if (sent.p_expected_user_id && sent.p_expected_user_id !== account.id) return json({ code: '28000', message: 'Account session changed' }, 403);
    if (pathname === '/rest/v1/account_data') {
      const row = account.row && { ...account.row, updated_at: new Date().toISOString() };
      if ((headers.accept ?? '').includes('vnd.pgrst.object')) return row ? json(row) : json({ code: 'PGRST116', details: 'The result contains 0 rows', message: '' }, 406);
      return json(row ? [row] : []);
    }
    if (pathname === '/rest/v1/rpc/save_account_data') {
      if ((account.row?.revision ?? 0) !== sent.p_revision) return json({ code: 'PT409', message: 'conflict' }, 409);
      account.row = { data: sent.p_data as Record<string, string>, revision: Number(sent.p_revision) + 1 };
      return json(account.row.revision);
    }
    if (pathname === '/rest/v1/rpc/save_solves') {
      for (const record of sent.p_solves as { id: string; event?: string }[]) account.solves.set(record.id, { record, at: new Date().toISOString() });
      return json(null);
    }
    if (pathname === '/rest/v1/rpc/delete_solves') {
      for (const id of sent.p_ids as string[]) account.solves.delete(id);
      return json(null);
    }
    if (pathname === '/rest/v1/solves') {
      const event = query.get('event')?.replace(/^eq\./, '');
      return json([...account.solves].filter(([, { record }]) => !event || record.event === event).map(([id, { record, at }]) => ({ id, record, updated_at: at })));
    }
    if (pathname === '/rest/v1/rpc/is_developer') return json(false);
    return json([]);
  }

  /** On this machine's own port, for a device that reaches it (adb reverse). */
  async serve(port: number): Promise<Server> {
    const server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => { parts.push(part); });
      request.on('end', () => {
        void this.answer({ method: request.method!, url: `${this.url}${request.url}`, headers: request.headers as Asked['headers'], body: Buffer.concat(parts).toString() })
          .then(({ status, headers, body }) => { response.writeHead(status, headers).end(status === 204 || status === 303 ? undefined : body); }, (error: unknown) => { response.writeHead(500, CORS).end(String(error)); });
      });
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
    return server;
  }
}
