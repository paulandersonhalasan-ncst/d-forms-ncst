// app/api/auth/login/resend-otp/route.js
import { prisma } from "../../../../../prisma/prisma";
import { logActivity } from "../../../../lib/logger";
import { SignJWT, jwtVerify } from "jose";
import { sendLoginOtpEmail } from "../../../../lib/email_notification";
import bcrypt from "bcrypt";
import { randomInt } from 'crypto';

async function verifyTempToken(token) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  const { payload } = await jwtVerify(token, secret);
  if (payload.purpose !== 'login_otp') throw new Error('Invalid purpose');
  return { userId: String(payload.userId), otpId: String(payload.otpId) };
}

async function signTempToken(userId, otpId, expiresMin) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  return await new SignJWT({ userId, otpId, purpose: 'login_otp' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${expiresMin}m`)
    .sign(secret);
}

export async function POST(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '127.0.0.1';
  const ua = request.headers.get('user-agent') || null;

  try {
    const body = await request.json();
    const tempToken = String(body.tempToken || '');

    if (!tempToken) {
      return Response.json({ success: false, message: 'Session token missing.' }, { status: 400 });
    }

    let claims;
    try {
      claims = await verifyTempToken(tempToken);
    } catch {
      return Response.json({ success: false, message: 'Session expired. Please log in again.' }, { status: 401 });
    }

    const otpRow = await prisma.loginOtp.findUnique({ where: { id: claims.otpId } });
    if (!otpRow || otpRow.userId !== claims.userId) {
      return Response.json({ success: false, message: 'Session expired. Please log in again.' }, { status: 404 });
    }

    const settings = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
    const cooldownSec = settings?.loginOtpResendCooldown ?? 60;
    const expiryMin = settings?.loginOtpExpiryMin ?? 10;

    const elapsedSec = (Date.now() - new Date(otpRow.createdAt).getTime()) / 1000;
    if (elapsedSec < cooldownSec) {
      const waitSec = Math.ceil(cooldownSec - elapsedSec);
      return Response.json(
        { success: false, message: `Please wait ${waitSec}s before requesting a new code.`, waitSec },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({ where: { id: otpRow.userId } });
    if (!user || user.disabled) {
      return Response.json({ success: false, message: 'Account unavailable.' }, { status: 401 });
    }

    // Delete old OTP
    await prisma.loginOtp.delete({ where: { id: otpRow.id } }).catch(() => {});

    // Create new OTP
    const code = String(randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + expiryMin * 60 * 1000);

    const newOtp = await prisma.loginOtp.create({
      data: {
        userId: user.id,
        codeHash,
        expiresAt,
        ipAddress: ip,
        userAgent: ua,
      },
    });

    try {
      await sendLoginOtpEmail(user, code, expiryMin);
    } catch (emailErr) {
      console.error('[RESEND_OTP] email send failed:', emailErr);
      await prisma.loginOtp.delete({ where: { id: newOtp.id } }).catch(() => {});
      return Response.json({ success: false, message: 'Could not send verification code.' }, { status: 500 });
    }

    try {
      await logActivity({
        req: request, userId: user.id, email: user.email,
        action: 'LOGIN_OTP_RESENT', details: JSON.stringify({ ip }),
      });
    } catch (err) { console.error('log fail:', err); }

    const newTempToken = await signTempToken(user.id, newOtp.id, expiryMin);

    return Response.json({
      success: true,
      tempToken: newTempToken,
      expiresAt: expiresAt.toISOString(),
      expiryMin,
      resendCooldown: cooldownSec,
    });
  } catch (error) {
    console.error('resend-otp error:', error);
    return Response.json({ success: false, message: 'An error occurred' }, { status: 500 });
  }
}