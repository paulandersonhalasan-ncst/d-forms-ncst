// app/api/notifications/route.js
import { NextResponse } from 'next/server';
import { prisma } from "../../../prisma/prisma";
import { getAuthenticatedUser, unauthorizedResponse } from '../../lib/auth';

// =========================================================
// 1. GET: Kuhanin ang lahat ng notifications ng logged-in user
// =========================================================
export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse("Not authenticated");

    const notifications = await prisma.notification.findMany({
      where: { recipientId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    return NextResponse.json(
      {
        notifications,
        count: unreadCount,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// =========================================================
// 2. PATCH: I-mark as READ ang isang partikular na notification
// =========================================================
export async function PATCH(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse("Not authenticated");

    const body = await request.json();
    const { notificationId, markAll } = body;

    // MARK ALL
    if (markAll) {
      await prisma.notification.updateMany({
        where: {
          recipientId: user.id,
          isRead: false,
        },
        data: {
          isRead: true,
        },
      });

      return NextResponse.json({
        success: true,
        message: "All notifications marked as read",
      });
    }

    // SINGLE NOTIFICATION
    if (!notificationId) {
      return NextResponse.json(
        { success: false, message: "Notification ID is required" },
        { status: 400 }
      );
    }

    const targetNotif = await prisma.notification.findFirst({
      where: {
        id: notificationId,
        recipientId: user.id,
      },
    });

    if (!targetNotif) {
      return NextResponse.json(
        { success: false, message: "Notification not found or unauthorized access" },
        { status: 404 }
      );
    }

    const updatedNotification = await prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });

    return NextResponse.json({ success: true, data: updatedNotification }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// =========================================================
// 3. DELETE: Burahin lahat ng notifications ng logged-in user
// =========================================================
export async function DELETE(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse("Not authenticated");

    await prisma.notification.deleteMany({
      where: {
        recipientId: user.id,
      },
    });

    return NextResponse.json({ success: true, message: "Successfully deleted all notifications" });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}