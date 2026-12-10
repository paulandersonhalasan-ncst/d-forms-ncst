// app/api/auth/me/route.js
import { NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "../../../lib/auth";

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return unauthorizedResponse("Not authenticated");
    }

    const safeUser = {
      id: user.id,
      employee_id: user.employee_id,
      email: user.email,
      fname: user.fname,
      lname: user.lname,
      role: user.role,
      departmentCode: user.departmentCode,
      branch: user.branch,
      oic_start: user.oic_start,
      oic_end: user.oic_end,
      idleTimeoutMinutes: user.idleTimeoutMinutes ?? 15,
    };

    return NextResponse.json({ success: true, data: safeUser });
  } catch (error) {
    console.error("Error in /api/auth/me:", error);
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}