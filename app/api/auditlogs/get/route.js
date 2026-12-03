// app/api/auditlogs/get/route.js
import { NextResponse } from 'next/server';
import { prisma } from '../../../../prisma/prisma';
import { withSuperUser } from '../../../lib/api_guard';

export const GET = withSuperUser(async (request) => {
  const { searchParams } = new URL(request.url);

  const timeRange = searchParams.get('timeRange') || 'all';
  const startParam = searchParams.get('startDate');
  const endParam = searchParams.get('endDate');

  const where = {};

  try {
    const now = new Date();

    if (timeRange === 'day') {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      where.createdAt = { gte: start, lte: end };
    } else if (timeRange === 'week') {
      const start = new Date(now);
      const day = start.getDay();
      const diff = start.getDate() - day + (day === 0 ? -6 : 1);
      start.setDate(diff);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      where.createdAt = { gte: start, lte: end };
    } else if (timeRange === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      end.setHours(23, 59, 59, 999);
      where.createdAt = { gte: start, lte: end };
    } else if (timeRange === 'custom' && startParam && endParam) {
      where.createdAt = {
        gte: new Date(`${startParam}T00:00:00`),
        lte: new Date(`${endParam}T23:59:59.999`),
      };
    }

    const logs = await prisma.activityLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            fname: true,
            lname: true,
            email: true,
            role: true,
            departmentCode: true,
            // 🚫 NOT included: password, resetToken
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: logs });
  } catch (error) {
    console.error('CRITICAL: Failed to fetch audit logs:', error);
    return NextResponse.json(
      { success: false, message: 'Internal Server Error. Hindi makuha ang audit logs.' },
      { status: 500 },
    );
  }
});