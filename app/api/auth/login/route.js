// app/api/auth/login/route.js
import { prisma } from "../../../../prisma/prisma";
import { logActivity } from "../../../lib/logger";
import { SignJWT } from "jose";
import { sendFailedLoginAlert, sendLoginOtpEmail } from '../../../lib/email_notification';
import bcrypt from 'bcrypt';
import { randomInt } from 'crypto';

// ── Helpers ────────────────────────────────────────
async function getSettings() {
  const s = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
  return {
    loginTestingMode:       s?.loginTestingMode       ?? false,
    loginOtpExpiryMin:      s?.loginOtpExpiryMin      ?? 10,
    loginOtpMaxAttempts:    s?.loginOtpMaxAttempts    ?? 5,
    loginOtpResendCooldown: s?.loginOtpResendCooldown ?? 60,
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

async function signTempToken(userId, otpId, expiresMin) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  return await new SignJWT({ userId, otpId, purpose: 'login_otp' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${expiresMin}m`)
    .sign(secret);
}

function maskEmail(email) {
  if (!email) return '***';
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  const shown = Math.min(local.length - 2, 3);
  return `${local[0]}${'*'.repeat(shown)}${local[local.length - 1]}@${domain}`;
}

function appendSessionCookie(response, token) {
  const isSecure = process.env.NODE_ENV === 'production';
  response.headers.append(
    'Set-Cookie',
    `session_token=${token}; Path=/; HttpOnly; ${isSecure ? 'Secure;' : ''} SameSite=Lax; Max-Age=${60 * 60 * 24 * 3}`
  );
}

// ── POST /api/auth/login ──────────────────────────
export async function POST(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '127.0.0.1';
  const ua = request.headers.get('user-agent') || null;

  try {
    const body = await request.json();
    const rawIdentifier = String(body.identifier || body.email || '').trim();
    const password = String(body.password || '');

    if (!rawIdentifier || !password) {
      return Response.json({ success: false, message: 'Missing identifier or password' }, { status: 400 });
    }

    const settings = await getSettings();
    const isEmail = rawIdentifier.includes('@');
    const identifier = isEmail ? rawIdentifier.toLowerCase() : rawIdentifier;

    // ── Lookup candidates ──
    let candidates = [];
    if (isEmail) {
      candidates = await prisma.user.findMany({ where: { email: identifier } });
    } else {
      candidates = await prisma.user.findMany({ where: { email: identifier } });
      //candidates = await prisma.user.findMany({ where: { employee_id: identifier } }); BACKUP
    }

    // ── Case A: no user found ──
    if (candidates.length === 0) {
      await prisma.loginLog.create({
        data: { email: identifier, status: 'FAILURE', ip_address: ip },
      });
      try {
        await logActivity({
          req: request, userId: null, email: identifier,
          action: 'LOGIN_FAILURE', details: JSON.stringify({ ip, reason: 'no-user' }),
        });
      } catch (err) { console.error('log fail:', err); }
      return Response.json({ success: false, message: 'Invalid credentials' }, { status: 401 });
    }

    // ── Authenticate by password ──
    let authenticatedUser = null;
    for (const candidate of candidates) {
      const isHashed = candidate.password && candidate.password.startsWith('$2b$');
      let matches = false;
      if (isHashed) {
        matches = await bcrypt.compare(password, candidate.password);
      } else {
        matches = candidate.password === password;
        if (matches) {
          const hashed = await bcrypt.hash(password, 12);
          await prisma.user.update({ where: { id: candidate.id }, data: { password: hashed } });
        }
      }
      if (matches) { authenticatedUser = candidate; break; }
    }

    // ── Case B: password mismatch ──
    if (!authenticatedUser) {
      const FAILED_WINDOW_MS = 15 * 60 * 1000;  // 15-min rolling window
      const MAX_ATTEMPTS = 5;
      const WARN_AT      = MAX_ATTEMPTS - 1;    // 4th attempt → warning

      let maxFailedAttempts = 0;
      for (const u of candidates) {
        await prisma.loginLog.create({
          data: { email: u.email, status: 'FAILURE', ip_address: ip },
        });

        // 🆕 Reset-on-success: only count failures AFTER the last SUCCESS
        // (or last 15 min, whichever is more recent)
        const lastSuccess = await prisma.loginLog.findFirst({
          where: { email: u.email, status: 'SUCCESS' },
          orderBy: { attempted_at: 'desc' },
          select: { attempted_at: true },
        });

        const windowStart = Date.now() - FAILED_WINDOW_MS;
        const sinceMs = lastSuccess
          ? Math.max(windowStart, new Date(lastSuccess.attempted_at).getTime())
          : windowStart;

        const failed = await prisma.loginLog.count({
          where: {
            email: u.email,
            status: 'FAILURE',
            attempted_at: { gte: new Date(sinceMs) },
          },
        });
        if (failed > maxFailedAttempts) maxFailedAttempts = failed;
      }

      // 🔒 LOCKOUT: reached max → disable account(s) + alert
      if (maxFailedAttempts >= MAX_ATTEMPTS) {
        for (const u of candidates) {
          if (!u.disabled) {
            await prisma.user
              .update({ where: { id: u.id }, data: { disabled: true } })
              .catch((e) => console.error('lock user fail:', e));
          }
          try { await sendFailedLoginAlert(u, maxFailedAttempts, ip); }
          catch (err) { console.error('send alert fail:', err); }
        }
        try {
          await logActivity({
            req: request, userId: null, email: identifier,
            action: 'LOGIN_ACCOUNT_LOCKED',
            details: JSON.stringify({ failedAttempts: maxFailedAttempts, ip }),
          });
        } catch (err) { console.error('log fail:', err); }

        return Response.json({
          success: false,
          message: 'Account locked due to too many failed login attempts. Please contact your administrator to unlock.',
          locked: true,
          failedAttempts: maxFailedAttempts,
        }, { status: 423 }); // 423 = Locked
      }

      // ⚠️ WARNING: next wrong attempt will lock — notify admin early
      if (maxFailedAttempts >= WARN_AT) {
        for (const u of candidates) {
          try { await sendFailedLoginAlert(u, maxFailedAttempts, ip); }
          catch (err) { console.error('send alert fail:', err); }
        }
        try {
          await logActivity({
            req: request, userId: null, email: identifier,
            action: 'LOGIN_FAILURE_WARNING',
            details: JSON.stringify({ failedAttempts: maxFailedAttempts, ip, warning: true }),
          });
        } catch (err) { console.error('log fail:', err); }

        return Response.json({
          success: false,
          message: 'Invalid credentials. Warning: one more failed attempt will lock your account.',
          warning: true,
          failedAttempts: maxFailedAttempts,
          remainingAttempts: MAX_ATTEMPTS - maxFailedAttempts,
        }, { status: 401 });
      }

      // ❌ Normal failure (attempts 1–3)
      try {
        await logActivity({
          req: request, userId: null, email: identifier,
          action: 'LOGIN_FAILURE',
          details: JSON.stringify({ failedAttempts: maxFailedAttempts, ip }),
        });
      } catch (err) { console.error('log fail:', err); }

      return Response.json({
        success: false,
        message: 'Invalid credentials',
        failedAttempts: maxFailedAttempts,
        remainingAttempts: MAX_ATTEMPTS - maxFailedAttempts,
      }, { status: 401 });
    }

    // ── Disabled check ──
    if (authenticatedUser.disabled) {
      try {
        await logActivity({
          req: request, userId: authenticatedUser.id, email: authenticatedUser.email,
          action: 'LOGIN_FAILURE', details: JSON.stringify({ reason: 'disabled', ip }),
        });
      } catch (err) { console.error('log fail:', err); }
      return Response.json(
        { success: false, message: 'Account is disabled. Please contact your department head or SuperUser.' },
        { status: 401 }
      );
    }

    // ── Non-email identifier → reject if NOT testing mode ──
    if (!isEmail && !settings.loginTestingMode) {
      try {
        await logActivity({
          req: request, userId: authenticatedUser.id, email: authenticatedUser.email,
          action: 'LOGIN_FAILURE',
          details: JSON.stringify({ reason: 'non-email-in-production', identifier, ip }),
        });
      } catch (err) { console.error('log fail:', err); }
      return Response.json(
        { success: false, message: 'Only email login is allowed. Please use your @ncst.edu.ph account.' },
        { status: 401 }
      );
    }

    // ── Decide whether OTP is required ──
    const isPrivileged = authenticatedUser.role === 'SuperUser' || authenticatedUser.role === 'Admin';
    let requiresOtp = false;
    if (isEmail) {
      // Testing OFF → always OTP (even for privileged)
      // Testing ON  → OTP unless privileged
      requiresOtp = settings.loginTestingMode ? !isPrivileged : true;
    } else {
      // Non-email only possible in testing mode → never OTP
      requiresOtp = false;
    }

    // ── Branch: no OTP → log in directly ──
    if (!requiresOtp) {
      return await finishLogin(request, authenticatedUser, ip);
    }

    // ── Branch: OTP required → create OTP, send email ──
    // Clear previous pending OTPs for this user
    await prisma.loginOtp.deleteMany({ where: { userId: authenticatedUser.id } });

    const code = String(randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + settings.loginOtpExpiryMin * 60 * 1000);

    const otpRow = await prisma.loginOtp.create({
      data: {
        userId: authenticatedUser.id,
        codeHash,
        expiresAt,
        ipAddress: ip,
        userAgent: ua,
      },
    });

    try {
      await sendLoginOtpEmail(authenticatedUser, code, settings.loginOtpExpiryMin);
    } catch (emailErr) {
      console.error('[LOGIN_OTP] email send failed:', emailErr);
      // Roll back so user can retry
      await prisma.loginOtp.delete({ where: { id: otpRow.id } }).catch(() => {});
      return Response.json(
        { success: false, message: 'Could not send verification code. Try again in a moment.' },
        { status: 500 }
      );
    }

    try {
      await logActivity({
        req: request, userId: authenticatedUser.id, email: authenticatedUser.email,
        action: 'LOGIN_OTP_SENT', details: JSON.stringify({ ip }),
      });
    } catch (err) { console.error('log fail:', err); }

    const tempToken = await signTempToken(authenticatedUser.id, otpRow.id, settings.loginOtpExpiryMin);

    return Response.json({
      success: true,
      requiresOtp: true,
      tempToken,
      maskedEmail: maskEmail(authenticatedUser.email),
      expiresAt: expiresAt.toISOString(),
      expiryMin: settings.loginOtpExpiryMin,
      resendCooldown: settings.loginOtpResendCooldown,
    });
  } catch (error) {
    console.error('Login route error:', error);
    return Response.json({ success: false, message: 'An error occurred during login' }, { status: 500 });
  }
}

// ── Helper: finalize login and set cookie ─────────
async function finishLogin(request, authenticatedUser, ip) {
  await prisma.loginLog.create({
    data: { email: authenticatedUser.email, status: 'SUCCESS', ip_address: ip },
  });

  // 🔐 Increment sessionVersion so any previous device's JWT immediately mismatches
  const updatedUser = await prisma.user.update({
    where: { id: authenticatedUser.id },
    data: {
      last_login: new Date(),
      sessionVersion: { increment: 1 },
    },
  });

  try {
    await logActivity({
      req: request, userId: updatedUser.id, email: updatedUser.email,
      action: 'LOGIN_SUCCESS', details: JSON.stringify({ ip }),
    });
  } catch (err) { console.error('log fail:', err); }

  const token = await signSessionToken(updatedUser);

  const response = Response.json({
    success: true,
    message: 'Login successful',
    user: {
      id: authenticatedUser.id,
      email: authenticatedUser.email,
      departmentCode: authenticatedUser.departmentCode,
      fname: authenticatedUser.fname,
      lname: authenticatedUser.lname,
      role: authenticatedUser.role,
    },
  }, { status: 200 });

  appendSessionCookie(response, token);
  return response;
}