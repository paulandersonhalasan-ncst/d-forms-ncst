// app/api/user/get/route.js
import { NextResponse } from 'next/server';
import { prisma } from '../../../../prisma/prisma';
import { withAuth } from '../../../lib/api_guard';

const SAFE_USER_SELECT = {
  id: true,
  employee_id: true,
  email: true,
  fname: true,
  lname: true,
  role: true,
  branch: true,
  departmentCode: true,
  oic_start: true,
  oic_end: true,
  disabled: true,
  // 🚫 NOT included: password, resetToken, resetTokenExpiry
};

export const GET = withAuth(async (request, user) => {
  const { searchParams } = new URL(request.url);
  const userEmail = searchParams.get('email');
  const sameDepartment = searchParams.get('sameDepartment') === 'true';
  const roleFilter = searchParams.get('role');

  // ── Single-user lookup by email ──
  if (userEmail) {
    const found = await prisma.user.findUnique({
      where: { email: userEmail.toLowerCase().trim() },
      select: SAFE_USER_SELECT,
    });
    if (!found) {
      return NextResponse.json({ success: false, message: 'User not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: found });
  }

  // ── List mode ──
  const isPrivileged = user.role === 'SuperUser' || user.role === 'Admin';

  const where = {};

  // Non-privileged users: restrict to own department (safer than "all users")
  if (!isPrivileged || sameDepartment) {
    where.departmentCode = user.departmentCode;
    where.id = { not: user.id };  // exclude self (for assignment dropdowns)
  }

  if (roleFilter) {
    where.role = roleFilter;
  }

  const results = await prisma.user.findMany({
    where,
    select: SAFE_USER_SELECT,
    orderBy: [{ departmentCode: 'asc' }, { lname: 'asc' }],
  });

  return NextResponse.json({ success: true, count: results.length, data: results });
});