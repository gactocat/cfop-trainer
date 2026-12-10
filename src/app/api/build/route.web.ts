// The build this deployment serves (NEXT_PUBLIC_BUILD_ID, see next.config.ts),
// as plain text. An open tab compares it with its own and, when they differ,
// takes the next move to another page as a full page load
// (lib/deploy-watch.ts). Made at build time, so it costs no function call.

export const dynamic = 'force-static';

export function GET() {
  return new Response(process.env.NEXT_PUBLIC_BUILD_ID ?? '', {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
