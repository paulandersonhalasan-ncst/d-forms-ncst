// app/lib/api_guard.js
import { NextResponse } from 'next/server';
import { prisma } from '../../prisma/prisma';
import { jwtVerify } from 'jose';

/**
 * Read the session cookie, verify JWT, and fetch the user from DB.
 * Returns { user } on success, { error: NextResponse } on failure.
 * 
 * Note: fetch from DB (not trust JWT) so `disabled` and role changes take
 * effect immediately without requiring re-login.
 */
export async function getSessionUser(request) {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) {
    return {
      error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
    };
  }

  const parts = cookieHeader.split(';').map((c) => c.trim());
  const sessionCookie = parts.find((c) => c.startsWith('session_token='));
  if (!sessionCookie) {
    return {
      error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
    };
  }

  const token = sessionCookie.split('=')[1];

  let payload;
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const verified = await jwtVerify(token, secret);
    payload = verified.payload;
  } catch {
    return {
      error: NextResponse.json({ success: false, message: 'Invalid session' }, { status: 401 }),
    };
  }

  const userId = payload?.id ? String(payload.id) : null;
  if (!userId) {
    return {
      error: NextResponse.json({ success: false, message: 'Invalid session' }, { status: 401 }),
    };
  }

  let user;
  try {
    user = await prisma.user.findUnique({ where: { id: userId } });
  } catch (err) {
    console.error('[api_guard] user lookup failed:', err);
    return {
      error: NextResponse.json({ success: false, message: 'Session lookup failed' }, { status: 500 }),
    };
  }

  if (!user) {
    return {
      error: NextResponse.json({ success: false, message: 'User not found' }, { status: 401 }),
    };
  }

  if (user.disabled) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Account disabled' },
        { status: 401 },
      ),
    };
  }

  return { user };
}

function isOIC(user) {
  if (!user?.oic_start || !user?.oic_end) return false;
  try {
    const now = new Date();
    const start = new Date(user.oic_start);
    const end = new Date(user.oic_end);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return false;
    return now >= start && now <= end;
  } catch {
    return false;
  }
}

/**
 * Wraps an API route handler with auth + optional role gate.
 *
 * Usage (basic auth, any logged-in user):
 *   export const GET = withAuth(async (request, user) => {
 *     return NextResponse.json({ success: true, data: user.id });
 *   });
 *
 * Usage (role-restricted):
 *   export const GET = withSuperUser(async (request, user) => { ... });
 *
 * Usage (Head/OIC — active window):
 *   export const GET = withHeadOrOIC(async (request, user) => { ... });
 *
 * @param {Function} handler       — async (request, user, context) => Response
 * @param {Object}   options
 * @param {string[]} options.roles — allowed role names (exact match against user.role)
 * @param {boolean}  options.allowOIC — if true, active OIC window grants access
 */
export function withAuth(handler, options = {}) {
  const { roles, allowOIC = false } = options;

  return async (request, context) => {
    const { user, error } = await getSessionUser(request);
    if (error) return error;

    // Role gate
    if (Array.isArray(roles) && roles.length > 0) {
      const roleMatch = roles.includes(user.role);
      const oicMatch = allowOIC && isOIC(user);
      if (!roleMatch && !oicMatch) {
        return NextResponse.json(
          { success: false, message: 'Forbidden — insufficient permissions' },
          { status: 403 },
        );
      }
    }

    return handler(request, user, context);
  };
}

/**
 * Shortcut: SuperUser OR Admin only.
 */
export function withSuperUser(handler) {
  return withAuth(handler, { roles: ['SuperUser', 'Admin'] });
}

/**
 * Shortcut: DepartmentHead, SuperUser, Admin, OR active OIC.
 */
export function withHeadOrOIC(handler) {
  return withAuth(handler, {
    roles: ['DepartmentHead', 'SuperUser', 'Admin'],
    allowOIC: true,
  });
}