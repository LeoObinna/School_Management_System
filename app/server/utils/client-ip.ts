/**
 * The caller's real address, for rate limits and audit logs.
 *
 * On Cloudflare Workers, `CF-Connecting-IP` is set by Cloudflare and
 * overwrites anything the caller sends. `X-Forwarded-For` is not safe:
 * its first entry is whatever the caller wrote, so trusting it let
 * anyone bypass the login, SMS-code and results-checker limits by
 * sending a new made-up address each time (security audit, Dec 2026).
 * Locally, with no Cloudflare in front, the socket address is used.
 */
import { getRequestHeader, getRequestIP, type H3Event } from 'h3'

export function clientIp(event: H3Event): string {
  const cf = getRequestHeader(event, 'cf-connecting-ip')?.trim()
  if (cf) return cf
  return getRequestIP(event) ?? 'unknown'
}
