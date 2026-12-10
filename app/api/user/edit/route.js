// app/api/user/edit/route.js
import { NextResponse } from 'next/server';
import { prisma } from '../../../../prisma/prisma';
import { logActivity } from '../../../lib/logger';
import { withAuth } from '../../../lib/api_guard';
import { validatePasswordStrength } from '../../../lib/input_guard';
import bcrypt from 'bcrypt';

// ── Field permission matrix ──
// Column = role of the REQUESTER for the given target user.

const SELF_EDITABLE = ['fname', 'lname', 'employee_id', 'password', 'idleTimeoutMinutes'];
const HEAD_EDITABLE_SAME_DEPT = ['fname', 'lname', 'employee_id', 'oic_start', 'oic_end', 'disabled'];
const ADMIN_EDITABLE = [
  'fname', 'lname', 'employee_id', 'email', 'role', 'branch',
  'departmentCode', 'oic_start', 'oic_end', 'disabled', 'password', 'idleTimeoutMinutes',
];

export const POST = withAuth(async (request, requester) => {
  const body = await request.json().catch(() => null);
  const usersArray = Array.isArray(body) ? body : body ? [body] : [];

  if (usersArray.length === 0) {
    return NextResponse.json(
      { success: false, message: 'Walang data na ipinadala para i-edit.' },
      { status: 400 },
    );
  }

  const isPrivileged = requester.role === 'SuperUser' || requester.role === 'Admin';
  const isHead = requester.role === 'DepartmentHead';

  const updatedUsers = [];

  for (const userData of usersArray) {
    if (!userData || (!userData.id && !userData.email)) {
      return NextResponse.json(
        { success: false, message: 'Kulang ang identifier (id or email) para sa isang user.' },
        { status: 400 },
      );
    }

    const existing = userData.id
      ? await prisma.user.findUnique({ where: { id: userData.id } })
      : await prisma.user.findUnique({ where: { email: userData.email.toLowerCase().trim() } });

    if (!existing) {
      return NextResponse.json(
        { success: false, message: `User not found for identifier: ${userData.email || userData.employee_id || userData.id}` },
        { status: 404 },
      );
    }

    const isSelf = String(existing.id) === String(requester.id);
    const isSameDept = existing.departmentCode === requester.departmentCode;

    // ── Determine allowed fields ──
    let allowedFields;
    if (isPrivileged) {
      allowedFields = ADMIN_EDITABLE;
    } else if (isSelf) {
      allowedFields = SELF_EDITABLE;
    } else if (isHead && isSameDept) {
      allowedFields = HEAD_EDITABLE_SAME_DEPT;
    } else {
      return NextResponse.json(
        { success: false, message: 'Insufficient permissions to edit this user.' },
        { status: 403 },
      );
    }

    // ── Password requires special handling (currentPassword for self) ──
    const wantsPasswordUpdate =
      userData.password !== undefined && userData.password !== null && userData.password !== '';
    let hashedNewPassword = null;

    if (wantsPasswordUpdate) {
      if (!allowedFields.includes('password')) {
        return NextResponse.json(
          { success: false, message: 'You cannot change this user\'s password.' },
          { status: 403 },
        );
      }

      // Password strength check (server-side)
      const pwErr = validatePasswordStrength(userData.password);
      if (pwErr) {
        return NextResponse.json({ success: false, message: pwErr }, { status: 400 });
      }

      if (isSelf && !isPrivileged) {
        const current = userData.currentPassword;
        if (!current) {
          return NextResponse.json(
            { success: false, message: 'Current password is required to change your password.' },
            { status: 400 },
          );
        }
        const isHashed = existing.password && existing.password.startsWith('$2b$');
        const currentMatches = isHashed
          ? await bcrypt.compare(current, existing.password)
          : current === existing.password;

        if (!currentMatches) {
          return NextResponse.json(
            { success: false, message: 'Current password is incorrect.' },
            { status: 401 },
          );
        }
      }

      hashedNewPassword = await bcrypt.hash(userData.password, 12);
    }

    // ── Build update payload (only allowed fields) ──
    const updateData = {};

    for (const field of allowedFields) {
      if (field === 'password') continue;
      if (userData[field] === undefined) continue;

      const value = userData[field];

      if (field === 'disabled') {
        updateData.disabled = value === true || value === 'true';
      } else if (field === 'oic_start' || field === 'oic_end') {
        updateData[field] = value === '' || value === null ? null : String(value);
      } else if (field === 'employee_id') {
        updateData.employee_id = String(value).trim();
      } else if (field === 'email') {
        const emailNorm = String(value).toLowerCase().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
          return NextResponse.json(
            { success: false, message: 'Invalid email format' },
            { status: 400 },
          );
        }
        updateData.email = emailNorm;
      } else if (field === 'idleTimeoutMinutes') {
        const mins = Number(value);
        if (!Number.isInteger(mins) || mins < 0 || mins > 10080) {
          return NextResponse.json(
            { success: false, message: 'Idle timeout must be between 0 (Never) and 10,080 minutes (7 days).' },
            { status: 400 },
          );
        }
        updateData.idleTimeoutMinutes = mins;
      } else if (field === 'role' || field === 'branch' || field === 'departmentCode') {
        // These are admin-only (already gated by allowedFields — this branch is a safety net)
        updateData[field] = value;
      } else {
        updateData[field] = value;
      }
    }

    if (hashedNewPassword) {
      updateData.password = hashedNewPassword;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, message: `Walang fields na i-update para sa user: ${existing.email || existing.id}` },
        { status: 400 },
      );
    }

    // ── Uniqueness for email (if changing) ──
    if (updateData.email && updateData.email !== existing.email) {
      const dup = await prisma.user.findUnique({ where: { email: updateData.email } });
      if (dup) {
        return NextResponse.json(
          { success: false, message: 'Email is already in use by another user.' },
          { status: 409 },
        );
      }
    }

    // 🆕 Conditionally revoke sessions for security-sensitive changes
    const SESSION_REVOKING_FIELDS = [
      'password', 'role', 'disabled', 'departmentCode', 'oic_start', 'oic_end', 'email',
    ];
    const shouldRevoke = Object.keys(updateData).some((k) => SESSION_REVOKING_FIELDS.includes(k));

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        ...updateData,
        ...(shouldRevoke && { sessionVersion: { increment: 1 } }),
      },
    });

    updatedUsers.push({
      id: updated.id,
      email: updated.email,
      employee_id: updated.employee_id,
      role: updated.role,
    });
  }

  // ── Activity log ──
  try {
    await logActivity({
      req: request,
      userId: requester.id,
      email: requester.email,
      action: 'EDIT_USERS',
      details: JSON.stringify({
        updated: updatedUsers.map((u) => ({
          id: u.id,
          employee_id: u.employee_id,
          email: u.email,
        })),
      }),
    });
  } catch (err) {
    console.error('Failed to log edit users activity:', err);
  }

  return NextResponse.json({
    success: true,
    message: `Na-update ang ${updatedUsers.length} na user(s).`,
    users: updatedUsers,
  });
});