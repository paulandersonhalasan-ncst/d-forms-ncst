// app/lib/api_guard.js
import { NextResponse } from 'next/server';
import { getAuthenticatedUser, unauthorizedResponse } from '../lib/auth';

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

export function withAuth(handler, options = {}) {
  const { roles, allowOIC = false } = options;

  return async (request, context) => {
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse('Unauthorized');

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

export function withSuperUser(handler) {
  return withAuth(handler, { roles: ['SuperUser', 'Admin'] });
}

export function withHeadOrOIC(handler) {
  return withAuth(handler, {
    roles: ['DepartmentHead', 'SuperUser', 'Admin'],
    allowOIC: true,
  });
}