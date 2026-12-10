// app/api/auth/login/verify-otp/route.js
import { prisma } from "../../../../../prisma/prisma";
import { logActivity } from "../../../../lib/logger";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcrypt";

async function verifyTempToken(token) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  const { payload } = await jwtVerify(token, secret);
  if (payload.purpose !== 'login_otp') throw new Error('Invalid purpose');
  return {
    userId: String(payload.userId),
    otpId: String(payload.otpId),
  };
}

async function signSessionToken(user) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  return await new SignJWT({
    id: user.id,
    email: user.email,
    fname: user.fname,
    lname: user.lname,
    departmentCode: user.departmentCode,
    role: user.role,
    oic_start: user.oic_start,
    oic_end: user.oic_end,
    sv: user.sessionVersion ?? 0,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('3d')
    .sign(secret);
}

function appendSessionCookie(response, token) {
  const isSecure = process.env.NODE_ENV === 'production';
  response.headers.append(
    'Set-Cookie',
    `session_token=${token}; Path=/; HttpOnly; ${isSecure ? 'Secure;' : ''} SameSite=Lax; Max-Age=${60 * 60 * 24 * 3}`
  );
}

export async function POST(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '127.0.0.1';

  try {
    const body = await request.json();
    const tempToken = String(body.tempToken || '');
    const code = String(body.code || '').trim();

    if (!tempToken) {
      return Response.json({ success: false, message: 'Session token missing. Please log in again.' }, { status: 400 });
    }
    if (!/^\d{6}$/.test(code)) {
      return Response.json({ success: false, message: 'Enter the 6-digit code from your email' }, { status: 400 });
    }

    let claims;
    try {
      claims = await verifyTempToken(tempToken);
    } catch {
      return Response.json({ success: false, message: 'Session expired. Please log in again.' }, { status: 401 });
    }

    const settings = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
    const maxAttempts = settings?.loginOtpMaxAttempts ?? 5;

    // ✅ ATOMIC: reserve one attempt slot BEFORE comparing.
    // Concurrent requests cannot both slip past this — the WHERE clause
    // makes `updateMany` a single conditional UPDATE in PostgreSQL.
    const reserved = await prisma.loginOtp.updateMany({
      where: {
        id: claims.otpId,
        userId: claims.userId,
        attempts: { lt: maxAttempts },
        expiresAt: { gt: new Date() },
      },
      data: { attempts: { increment: 1 } },
    });

    if (reserved.count === 0) {
      // Diagnose for a good error message
      const row = await prisma.loginOtp.findUnique({ where: { id: claims.otpId } });
      if (!row || row.userId !== claims.userId) {
        return Response.json({ success: false, message: 'Session expired. Please log in again.' }, { status: 404 });
      }
      if (new Date(row.expiresAt) < new Date()) {
        await prisma.loginOtp.delete({ where: { id: row.id } }).catch(() => {});
        return Response.json({ success: false, message: 'Code expired. Please log in again.' }, { status: 410 });
      }
      // attempts >= maxAttempts
      await prisma.loginOtp.delete({ where: { id: row.id } }).catch(() => {});
      try {
        await logActivity({
          req: request, userId: row.userId, email: null,
          action: 'LOGIN_OTP_LOCKOUT',
          details: JSON.stringify({ ip }),
        });
      } catch (err) { console.error('log fail:', err); }
      return Response.json(
        { success: false, message: 'Too many failed attempts. Please log in again.' },
        { status: 429 }
      );
    }

    // We own an attempt slot. Re-read the row (another request may have deleted it).
    const otpRow = await prisma.loginOtp.findUnique({ where: { id: claims.otpId } });
    if (!otpRow) {
      return Response.json({ success: false, message: 'Session expired. Please log in again.' }, { status: 404 });
    }

    const valid = await bcrypt.compare(code, otpRow.codeHash);

    if (!valid) {
      const remaining = Math.max(0, maxAttempts - otpRow.attempts);

      if (remaining === 0) {
        await prisma.loginOtp.delete({ where: { id: otpRow.id } }).catch(() => {});
        try {
          await logActivity({
            req: request, userId: otpRow.userId, email: null,
            action: 'LOGIN_OTP_LOCKOUT',
            details: JSON.stringify({ ip, attempts: otpRow.attempts }),
          });
        } catch (err) { console.error('log fail:', err); }
        return Response.json(
          { success: false, message: 'Too many failed attempts. Please log in again.' },
          { status: 429 }
        );
      }

      try {
        await logActivity({
          req: request, userId: otpRow.userId, email: null,
          action: 'LOGIN_OTP_FAILURE',
          details: JSON.stringify({ ip, attempts: otpRow.attempts }),
        });
      } catch (err) { console.error('log fail:', err); }

      return Response.json(
        { success: false, message: `Invalid code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` },
        { status: 401 }
      );
    }

    // ── Success ──
    // Atomically consume the OTP. If a concurrent request already deleted it,
    // count=0 — refuse to issue a second session for the same code.
    const deleted = await prisma.loginOtp.deleteMany({ where: { id: otpRow.id } });
    if (deleted.count === 0) {
      return Response.json(
        { success: false, message: 'Code already used. Please log in again.' },
        { status: 409 }
      );
    }

    const user = await prisma.user.findUnique({ where: { id: otpRow.userId } });
    if (!user || user.disabled) {
      return Response.json({ success: false, message: 'Account unavailable.' }, { status: 401 });
    }

    await prisma.loginLog.create({
      data: { email: user.email, status: 'SUCCESS', ip_address: ip },
    });
    // 🆕 Bump sessionVersion so this login kicks out any prior session
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        last_login: new Date(),
        sessionVersion: { increment: 1 },
      },
    });

    try {
      await logActivity({
        req: request, userId: updatedUser.id, email: updatedUser.email,
        action: 'LOGIN_SUCCESS', details: JSON.stringify({ ip, viaOtp: true }),
      });
    } catch (err) { console.error('log fail:', err); }

    const token = await signSessionToken(updatedUser);
    const response = Response.json({
      success: true,
      message: 'Login successful',
      user: {
        id: user.id, email: user.email, departmentCode: user.departmentCode,
        fname: user.fname, lname: user.lname, role: user.role,
      },
    }, { status: 200 });

    appendSessionCookie(response, token);
    return response;
  } catch (error) {
    console.error('verify-otp error:', error);
    return Response.json({ success: false, message: 'An error occurred' }, { status: 500 });
  }
}