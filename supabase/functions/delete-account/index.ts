import { createDeleteAccountHandler } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !anonKey || !serviceKey) throw new Error('Missing server configuration');
// Sign in with Apple's key, set with `supabase secrets set` (docs/auth/google-apple-setup.md).
const teamId = Deno.env.get('APPLE_TEAM_ID');
const keyId = Deno.env.get('APPLE_KEY_ID');
const privateKey = Deno.env.get('APPLE_PRIVATE_KEY');
const servicesId = Deno.env.get('APPLE_SERVICES_ID');
const bundleId = Deno.env.get('APPLE_BUNDLE_ID') ?? 'com.gactocat.cfoptrainer';
const apple = teamId && keyId && privateKey && servicesId ? { teamId, keyId, privateKey, servicesId, bundleId } : null;
Deno.serve(createDeleteAccountHandler({ url, anonKey, serviceKey, apple }));
