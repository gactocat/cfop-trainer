// Makes the "Secret Key (for OAuth)" that Supabase's Apple provider needs for
// the web sign-in: a JWT signed with the Sign in with Apple key (.p8), valid
// for about six months (Apple's limit). It goes to the clipboard, never the
// terminal. See docs/auth/google-apple-setup.md.
//
//   node scripts/apple-client-secret.mjs <AuthKey_XXXX.p8> <Team ID> <Key ID> <Services ID>
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const [path, teamId, keyId, servicesId] = process.argv.slice(2);
if (!path || !/^[A-Z0-9]{10}$/.test(teamId ?? '') || !/^[A-Z0-9]{10}$/.test(keyId ?? '') || !servicesId) {
  console.error('Usage: node scripts/apple-client-secret.mjs <AuthKey_XXXX.p8> <Team ID> <Key ID> <Services ID>');
  process.exit(1);
}
const now = Math.floor(Date.now() / 1000);
const days = 180;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const input = `${encode({ alg: 'ES256', kid: keyId })}.${encode({
  iss: teamId, iat: now, exp: now + days * 86400, aud: 'https://appleid.apple.com', sub: servicesId,
})}`;
const signature = sign('sha256', Buffer.from(input), { key: createPrivateKey(readFileSync(path)), dsaEncoding: 'ieee-p1363' });
const copied = spawnSync('pbcopy', { input: `${input}.${signature.toString('base64url')}` });
if (copied.status !== 0) { console.error('Could not copy to the clipboard (pbcopy).'); process.exit(1); }
const expires = new Date((now + days * 86400) * 1000).toISOString().slice(0, 10);
console.log(`Copied the client secret to the clipboard. It expires on ${expires}; make a new one before then.`);
