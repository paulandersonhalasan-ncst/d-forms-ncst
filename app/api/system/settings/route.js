// app/api/system/settings/route.js
import { NextResponse } from 'next/server';
import { prisma } from '../../../../prisma/prisma';
import { jwtVerify } from 'jose';
import { logActivity } from '../../../lib/logger';

async function getAuthenticatedUser(request) {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';').map(c => c.trim());
  const sessionCookie = parts.find(c => c.startsWith('session_token='));
  if (!sessionCookie) return null;
  const token = sessionCookie.split('=')[1];
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);
    const userId = payload?.id ? String(payload.id) : null;
    if (!userId) return null;
    return await prisma.user.findUnique({ where: { id: userId } });
  } catch (err) {
    console.error('JWT verify fail:', err);
    return null;
  }
}

function isHeadOrOIC(user) {
  if (!user) return false;
  const role = user.role?.toUpperCase();
  if (role === 'DEPARTMENTHEAD' || role === 'DEPARTMENT_HEAD') return true;
  if (user.oic_start && user.oic_end) {
    try {
      const now = new Date();
      const s = new Date(user.oic_start);
      const e = new Date(user.oic_end);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && now >= s && now <= e) return true;
    } catch {}
  }
  return false;
}

const DEFAULTS = {
  minAdvanceDaysRegular: 7,
  minAdvanceDaysVIP: 1,
  maxEventsPerDay: 2,
  minRescheduleDays: 3,
  enableVipMode: true,
  vipVisibleDepartments: ['PSMO/FMO', 'ITO-MAIN'],
  equipmentLendingDepartments: ['ITO-MAIN', 'PSMO/FMO', 'OP', 'CDO'],
  manageAccessDepartments: [],
  loginTestingMode: false,
  loginOtpExpiryMin: 10,
  loginOtpMaxAttempts: 5,
  loginOtpResendCooldown: 60,
  iomRushDeadlineDays: 3,
  iomUrgentDeadlineDays: 7,
  iomDraftsVisibleToAllStaff: false,
  // 🆕 File upload policies
  frfMaxFileSizeMB: 10,
  frfMaxFilesPerUpload: 5,
  frfAllowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'],
  frfPackupMaxFileSizeMB: 5,
  frfPackupMaxFilesPerUpload: 10,
  frfPackupAllowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
  iomMaxFileSizeMB: 10,
  iomMaxFilesPerUpload: 5,
  iomAllowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'],
};

export async function GET(request) {
  const user = await getAuthenticatedUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  try {
    const settings = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
    return NextResponse.json({ success: true, data: settings ?? DEFAULTS });
  } catch (err) {
    console.error('GET settings error:', err);
    return NextResponse.json({ success: true, data: DEFAULTS });
  }
}

export async function PUT(request) {
  const user = await getAuthenticatedUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const isSuperUser = user.role === 'SuperUser';
  const isItoMainHeadOrOic = user.departmentCode === 'ITO-MAIN' && isHeadOrOIC(user);
  if (!isSuperUser && !isItoMainHeadOrOic) {
    return NextResponse.json(
      { success: false, message: 'Only SuperUser or ITO-MAIN Head/OIC can update settings' },
      { status: 403 }
    );
  }

  const body = await request.json();

  // ── Login + IOM deadline fields require SuperUser only ──
  const superUserOnlyFields = [
    'loginTestingMode',
    'loginOtpExpiryMin',
    'loginOtpMaxAttempts',
    'loginOtpResendCooldown',
    'iomRushDeadlineDays',
    'iomUrgentDeadlineDays',
    'iomDraftsVisibleToAllStaff',
    // 🆕 File upload policies are org-wide — SuperUser only
    'frfMaxFileSizeMB', 'frfMaxFilesPerUpload', 'frfAllowedExtensions',
    'frfPackupMaxFileSizeMB', 'frfPackupMaxFilesPerUpload', 'frfPackupAllowedExtensions',
    'iomMaxFileSizeMB', 'iomMaxFilesPerUpload', 'iomAllowedExtensions',
  ];
  const touchesSuperUserFields = superUserOnlyFields.some(f => body[f] !== undefined);
  if (touchesSuperUserFields && !isSuperUser) {
    return NextResponse.json(
      { success: false, message: 'Only SuperUser can change login OTP and IOM deadline settings' },
      { status: 403 }
    );
  }
 
  // ── Validate arrays ──
  const arrayFields = [
    'vipVisibleDepartments',
    'equipmentLendingDepartments',
    'manageAccessDepartments',
    'frfAllowedExtensions',
    'frfPackupAllowedExtensions',
    'iomAllowedExtensions',
  ];
  for (const name of arrayFields) {
    const val = body[name];
    if (val !== undefined) {
      if (!Array.isArray(val) || val.some(d => typeof d !== 'string' || !d.trim())) {
        return NextResponse.json(
          { success: false, message: `${name} must be an array of non-empty strings` },
          { status: 400 }
        );
      }
    }
  }

  // ── Validate booleans ──
  const booleanFields = [
    'enableVipMode',
    'loginTestingMode',
    'iomDraftsVisibleToAllStaff',
  ];
  for (const name of booleanFields) {
    const val = body[name];
    if (val !== undefined && typeof val !== 'boolean') {
      return NextResponse.json(
        { success: false, message: `${name} must be a boolean` },
        { status: 400 }
      );
    }
  }

  // ── Numeric ranges ──
  const {
    minAdvanceDaysRegular, minAdvanceDaysVIP, maxEventsPerDay, minRescheduleDays,
    loginOtpExpiryMin, loginOtpMaxAttempts, loginOtpResendCooldown,
    iomRushDeadlineDays, iomUrgentDeadlineDays,
    frfMaxFileSizeMB, frfMaxFilesPerUpload,
    frfPackupMaxFileSizeMB, frfPackupMaxFilesPerUpload,
    iomMaxFileSizeMB, iomMaxFilesPerUpload,
  } = body;

  if (
    (minAdvanceDaysRegular !== undefined && minAdvanceDaysRegular < 0) ||
    (minAdvanceDaysVIP !== undefined && minAdvanceDaysVIP < 0) ||
    (maxEventsPerDay !== undefined && maxEventsPerDay < 1) ||
    (minRescheduleDays !== undefined && minRescheduleDays < 1) ||
    (loginOtpExpiryMin !== undefined && (loginOtpExpiryMin < 1 || loginOtpExpiryMin > 60)) ||
    (loginOtpMaxAttempts !== undefined && (loginOtpMaxAttempts < 1 || loginOtpMaxAttempts > 20)) ||
    (loginOtpResendCooldown !== undefined && (loginOtpResendCooldown < 10 || loginOtpResendCooldown > 600)) ||
    (iomRushDeadlineDays !== undefined && (iomRushDeadlineDays < 1 || iomRushDeadlineDays > 30)) ||
    (iomUrgentDeadlineDays !== undefined && (iomUrgentDeadlineDays < 1 || iomUrgentDeadlineDays > 60)) ||
    (frfMaxFileSizeMB !== undefined && (frfMaxFileSizeMB < 1 || frfMaxFileSizeMB > 50)) ||
    (frfMaxFilesPerUpload !== undefined && (frfMaxFilesPerUpload < 1 || frfMaxFilesPerUpload > 20)) ||
    (frfPackupMaxFileSizeMB !== undefined && (frfPackupMaxFileSizeMB < 1 || frfPackupMaxFileSizeMB > 50)) ||
    (frfPackupMaxFilesPerUpload !== undefined && (frfPackupMaxFilesPerUpload < 1 || frfPackupMaxFilesPerUpload > 30)) ||
    (iomMaxFileSizeMB !== undefined && (iomMaxFileSizeMB < 1 || iomMaxFileSizeMB > 50)) ||
    (iomMaxFilesPerUpload !== undefined && (iomMaxFilesPerUpload < 1 || iomMaxFilesPerUpload > 20))
  ) {
    return NextResponse.json({ success: false, message: 'Invalid numeric value(s)' }, { status: 400 });
  }

  // ── Pre-flight: count non-email users when toggling testing mode OFF ──
  let warning = null;
  if (body.loginTestingMode === false) {
    const current = await prisma.systemSettings.findUnique({ where: { id: 'single' } });
    if (current?.loginTestingMode === true) {
      const nonEmailUsers = await prisma.user.findMany({
        where: { NOT: { email: { endsWith: '@ncst.edu.ph' } } },
        select: { id: true, email: true, employee_id: true, fname: true, lname: true },
      });
      if (nonEmailUsers.length > 0) {
        warning = {
          message: `Testing mode is being turned OFF. ${nonEmailUsers.length} user(s) have non-email login identifiers and will be locked out.`,
          count: nonEmailUsers.length,
          sample: nonEmailUsers.slice(0, 5),
        };
      }
    }
  }

  try {
    const updateData = {
      ...(body.minAdvanceDaysRegular !== undefined && { minAdvanceDaysRegular: body.minAdvanceDaysRegular }),
      ...(body.minAdvanceDaysVIP !== undefined && { minAdvanceDaysVIP: body.minAdvanceDaysVIP }),
      ...(body.maxEventsPerDay !== undefined && { maxEventsPerDay: body.maxEventsPerDay }),
      ...(body.minRescheduleDays !== undefined && { minRescheduleDays: body.minRescheduleDays }),
      ...(body.enableVipMode !== undefined && { enableVipMode: body.enableVipMode }),
      ...(body.vipVisibleDepartments !== undefined && { vipVisibleDepartments: body.vipVisibleDepartments }),
      ...(body.equipmentLendingDepartments !== undefined && { equipmentLendingDepartments: body.equipmentLendingDepartments }),
      ...(body.manageAccessDepartments !== undefined && { manageAccessDepartments: body.manageAccessDepartments }),
      ...(body.loginTestingMode !== undefined && { loginTestingMode: body.loginTestingMode }),
      ...(body.loginOtpExpiryMin !== undefined && { loginOtpExpiryMin: body.loginOtpExpiryMin }),
      ...(body.loginOtpMaxAttempts !== undefined && { loginOtpMaxAttempts: body.loginOtpMaxAttempts }),
      ...(body.loginOtpResendCooldown !== undefined && { loginOtpResendCooldown: body.loginOtpResendCooldown }),
      // 🆕 IOM
      // IOM
      ...(body.iomRushDeadlineDays !== undefined && { iomRushDeadlineDays: body.iomRushDeadlineDays }),
      ...(body.iomDraftsVisibleToAllStaff !== undefined && { iomDraftsVisibleToAllStaff: body.iomDraftsVisibleToAllStaff }),
      ...(body.iomUrgentDeadlineDays !== undefined && { iomUrgentDeadlineDays: body.iomUrgentDeadlineDays }),
      // 🆕 File upload — FRF
      ...(body.frfMaxFileSizeMB !== undefined && { frfMaxFileSizeMB: body.frfMaxFileSizeMB }),
      ...(body.frfMaxFilesPerUpload !== undefined && { frfMaxFilesPerUpload: body.frfMaxFilesPerUpload }),
      ...(body.frfAllowedExtensions !== undefined && { frfAllowedExtensions: body.frfAllowedExtensions }),
      ...(body.frfPackupMaxFileSizeMB !== undefined && { frfPackupMaxFileSizeMB: body.frfPackupMaxFileSizeMB }),
      ...(body.frfPackupMaxFilesPerUpload !== undefined && { frfPackupMaxFilesPerUpload: body.frfPackupMaxFilesPerUpload }),
      ...(body.frfPackupAllowedExtensions !== undefined && { frfPackupAllowedExtensions: body.frfPackupAllowedExtensions }),
      // 🆕 File upload — IOM
      ...(body.iomMaxFileSizeMB !== undefined && { iomMaxFileSizeMB: body.iomMaxFileSizeMB }),
      ...(body.iomMaxFilesPerUpload !== undefined && { iomMaxFilesPerUpload: body.iomMaxFilesPerUpload }),
      ...(body.iomAllowedExtensions !== undefined && { iomAllowedExtensions: body.iomAllowedExtensions }),
      updatedBy: user.id,
      updatedAt: new Date(),
    };

    const settings = await prisma.systemSettings.upsert({
      where: { id: 'single' },
      update: updateData,
      create: {
        id: 'single',
        ...DEFAULTS,
        ...body,
        updatedBy: user.id,
      },
    });

    await logActivity({
      req: request,
      userId: user.id,
      email: user.email,
      action: 'SYSTEM_SETTINGS_UPDATE',
      details: JSON.stringify({ keys: Object.keys(updateData).filter(k => k !== 'updatedBy' && k !== 'updatedAt') }),
    }).catch(err => console.error('log fail:', err));

    return NextResponse.json({ success: true, data: settings, ...(warning && { warning }) });
  } catch (err) {
    console.error('PUT settings error:', err);
    return NextResponse.json({ success: false, message: 'Failed to save settings: ' + err.message }, { status: 500 });
  }
}