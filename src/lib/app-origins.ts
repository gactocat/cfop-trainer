/**
 * Where the apps' own pages come from, for the server routes they call: iOS's
 * web view serves them from capacitor://localhost, Android's from
 * https://localhost (Capacitor's default there). The website calls from its
 * own origin and needs no CORS. The Edge Function that deletes an account
 * (supabase/functions/delete-account/handler.ts) keeps its own copy.
 */
export const APP_ORIGINS: readonly string[] = ['capacitor://localhost', 'https://localhost'];
