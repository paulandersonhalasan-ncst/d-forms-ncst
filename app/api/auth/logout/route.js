// app/api/auth/logout/route.js
import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { prisma } from "../../../../prisma/prisma";
import { logActivity } from "../../../lib/logger";

function appendClearCookie(response) {
  const isSecure = process.env.NODE_ENV === "production";
  response.headers.append(
    "Set-Cookie",
    `session_token=; Path=/; HttpOnly; ${isSecure ? "Secure; " : ""}SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
  response.headers.append("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  response.headers.append("Pragma", "no-cache");
  response.headers.append("Expires", "0");
}

// 1️⃣ Voluntary user logout (via fetch DELETE)
export async function DELETE(request) {
  try {
    const cookieHeader = request.headers.get("cookie") || "";
    const cookieParts = cookieHeader.split(";").map((c) => c.trim());
    const sessionCookie = cookieParts.find((c) => c.startsWith("session_token="));

    if (sessionCookie) {
      const token = sessionCookie.split("=")[1];
      try {
        const secret = new TextEncoder().encode(process.env.JWT_SECRET);
        const { payload } = await jwtVerify(token, secret);
        const userId = payload?.id ? String(payload.id) : null;

        if (userId) {
          // 🔐 Increment sessionVersion so this token can NEVER be replayed in Postman
          await prisma.user.update({
            where: { id: userId },
            data: { sessionVersion: { increment: 1 } },
          }).catch(() => {});

          await logActivity({
            req: request,
            userId,
            email: payload?.email || null,
            action: "LOGOUT",
            details: null,
          });
        }
      } catch (err) {
        console.error("Failed to verify session token for logout:", err);
      }
    }

    const response = Response.json({ success: true, message: "Logged out" }, { status: 200 });
    appendClearCookie(response);
    return response;
  } catch (error) {
    console.error("Logout Error in route:", error);
    return Response.json({ success: false, error: "Logout failed" }, { status: 500 });
  }
}

// 2️⃣ Forced logout redirect (via layout.tsx redirect() or window.location.href)
export async function GET(request) {
  const loginUrl = new URL("/", request.url);
  const response = NextResponse.redirect(loginUrl);
  appendClearCookie(response);
  return response;
}