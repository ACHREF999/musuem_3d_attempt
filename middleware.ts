/*
 * Vercel Routing Middleware (runs before the static files and the SPA rewrite).
 * `curl -sL musee-futurs-oublies.vercel.app` gets the message from 2046 as plain text;
 * browsers fall through to the web app. `/api/curl` serves the same text to the in-game terminal.
 */
import { CLI_HEADERS, handleCliRequest } from './src/lib/curl'

export const config = {
  // every page path, but not the built assets
  matcher: ['/((?!assets/).*)'],
}

export default function middleware(request: Request): Response | undefined {
  const reply = handleCliRequest(new URL(request.url), request.headers.get('user-agent'))
  if (!reply) return undefined // continue to the web app
  return new Response(reply.body, { status: reply.status, headers: CLI_HEADERS })
}
