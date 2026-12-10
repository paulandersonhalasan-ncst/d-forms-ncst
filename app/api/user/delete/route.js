// app/api/user/delete/route.js
import { NextResponse } from "next/server";
import { prisma } from "../../../../prisma/prisma";
import { logActivity } from "../../../lib/logger";
import { withSuperUser } from "../../../lib/api_guard";

export const POST = withSuperUser(async (request, requester) => {
  try {
    const req = await request.json().catch(() => null);
    const usersArray = Array.isArray(req) ? req : req ? [req] : [];

    if (usersArray.length === 0) {
      return NextResponse.json(
        { success: false, message: "Walang data na ipinadala para i-delete." },
        { status: 400 }
      );
    }

    const deletedUsers = [];

    for (const userData of usersArray) {
      if (!userData || (!userData.id && !userData.email)) {
        return NextResponse.json(
          { success: false, message: "Kulang ang identifier (id or email) para sa isang user." },
          { status: 400 }
        );
      }

      let existing = null;
      if (userData.id) existing = await prisma.user.findUnique({ where: { id: userData.id } });
      if (!existing && userData.email) {
        existing = await prisma.user.findUnique({ where: { email: userData.email.toLowerCase().trim() } });
      }

      if (!existing) {
        return NextResponse.json(
          { success: false, message: `User not found for identifier: ${userData.email || userData.employee_id || userData.id}` },
          { status: 404 }
        );
      }

      if (String(existing.id) === String(requester.id)) {
        return NextResponse.json(
          { success: false, message: "Cannot delete your own account." },
          { status: 400 }
        );
      }

      const deleted = await prisma.user.delete({ where: { id: existing.id } });
      deletedUsers.push({ id: deleted.id, email: deleted.email, employee_id: deleted.employee_id });
    }

    try {
      await logActivity({
        req: request,
        userId: requester.id,
        email: requester.email,
        action: "DELETE_USERS",
        details: JSON.stringify({
          deleted: deletedUsers.map((u) => ({
            id: u.id,
            employee_id: u.employee_id,
            email: u.email,
          })),
        }),
      });
    } catch (err) {
      console.error("Failed to log delete users activity:", err);
    }

    return NextResponse.json({
      success: true,
      message: `Na-delete ang ${deletedUsers.length} na user(s).`,
      users: deletedUsers,
    });
  } catch (error) {
    console.error("Error sa Delete User Route:", error);
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
});