// app/lib/auth.js
import { jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { prisma } from '../../prisma/prisma';

/**
 * Build a 401 response that ALSO clears the session cookie.
 * Use this in every route's "not authenticated" branch so revoked users
 * get a clean redirect instead of a stuck stale cookie.
 */
export function unauthorizedResponse(message = 'Unauthorized') {
  const res = NextResponse.json({ success: false, message }, { status: 401 });
  const isSecure = process.env.NODE_ENV === 'production';
  res.headers.append(
    'Set-Cookie',
    `session_token=; Path=/; HttpOnly; ${isSecure ? 'Secure; ' : ''}SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
  return res;
}

/**
 * Canonical session verifier for all /api routes.
 *
 * Behavior:
 *   - Decodes session_token cookie
 *   - Looks up User in DB (fresh, so role/disabled/sv reflect current state)
 *   - Rejects if user disabled
 *   - Rejects if JWT `sv` doesn't match User.sessionVersion
 *     (grace period: legacy tokens without `sv` are accepted once until expiry)
 *
 * Returns: User object, or null on any failure.
 */
export async function getAuthenticatedUser(request) {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) return null;

  const cookieParts = cookieHeader.split(';').map((c) => c.trim());
  const sessionCookie = cookieParts.find((c) => c.startsWith('session_token='));
  if (!sessionCookie) return null;

  const token = sessionCookie.split('=')[1];
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);

    const userId = payload?.id ? String(payload.id) : null;
    if (!userId) return null;

    // Fresh DB read — this already happens in every route; no extra query.
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;

    // 🆕 Disabled accounts are rejected on every request (not just at login).
    if (user.disabled) return null;

    // 🆕 Session version check (JWT revocation).
    // Grace period: tokens issued before this feature (no `sv`) are accepted
    // once, until natural expiry. All NEW tokens include `sv`.
    if (payload.sv !== undefined && payload.sv !== user.sessionVersion) {
      console.warn('JWT session version mismatch — rejecting:', user.email);
      return null;
    }

        return user;
      } catch (err) {
        console.error('JWT verification failed:', err);
        return null;
      }
    }

/** Convenience: return the new sessionVersion after bumping */
export async function bumpSessionVersion(userId) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return updated.sessionVersion;
}