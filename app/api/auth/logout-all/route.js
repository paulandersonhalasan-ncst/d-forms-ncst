// app/api/auth/logout-all/route.js
import { NextResponse } from 'next/server';
import { getAuthenticatedUser, bumpSessionVersion, unauthorizedResponse } from '../../../lib/auth';
import { logActivity } from '../../../lib/logger';

export async function POST(request) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return unauthorizedResponse("Not authenticated");
  }

  try {
    await bumpSessionVersion(user.id);
    await logActivity({
      req: request,
      userId: user.id,
      email: user.email,
      action: 'LOGOUT_ALL_DEVICES',
      details: JSON.stringify({ sessionsRevoked: true }),
    }).catch(() => {});

    const response = NextResponse.json({ success: true, message: 'All sessions revoked' });
    // Clear the current cookie too
    response.headers.append(
      'Set-Cookie',
      'session_token=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax'
    );
    return response;
  } catch (err) {
    console.error('Logout-all error:', err);
    return NextResponse.json({ success: false, message: 'Failed to revoke sessions' }, { status: 500 });
  }
}