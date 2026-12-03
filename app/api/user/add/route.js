// app/api/user/add/route.js
import { prisma } from "../../../../prisma/prisma";
import { jwtVerify } from "jose";
import { logActivity } from "../../../lib/logger";
import bcrypt from 'bcrypt';

// ✅ Whitelist of valid roles
const ALLOWED_ROLES = ['Staff', 'Faculty', 'DepartmentHead', 'Admin', 'SuperUser', 'OIC'];
// ✅ Only SuperUser can mint these
const SUPERUSER_ONLY_ROLES = ['Admin', 'SuperUser'];

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isStrongPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8;
}

export async function POST(request) {
  try {
    // ── AUTH: require valid session ──────────────────────
    const cookieHeader = request.headers.get("cookie") || "";
    const cookieParts = cookieHeader.split(";").map((c) => c.trim());
    const sessionCookie = cookieParts.find((c) => c.startsWith("session_token="));
    if (!sessionCookie) {
      return Response.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    let requester;
    try {
      const token = sessionCookie.split("=")[1];
      const secret = new TextEncoder().encode(process.env.JWT_SECRET);
      const { payload } = await jwtVerify(token, secret);
      const rid = payload && payload.id ? String(payload.id) : null;
      if (!rid) return Response.json({ success: false, message: "Unauthorized" }, { status: 401 });
      // Fresh DB lookup — JWT role could be stale
      requester = await prisma.user.findUnique({ where: { id: rid } });
      if (!requester || requester.disabled) {
        return Response.json({ success: false, message: "Unauthorized" }, { status: 401 });
      }
    } catch (err) {
      return Response.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    // ── AUTHZ: only SuperUser (and optionally Admin) can create users ──
    const requesterRole = (requester.role || '').toUpperCase();
    const isSuperUser = requesterRole === 'SUPERUSER';
    const isAdmin = requesterRole === 'ADMIN';

    if (!isSuperUser && !isAdmin) {
      try {
        await logActivity({
          req: request, userId: requester.id, email: requester.email,
          action: 'CREATE_USERS_DENIED',
          details: JSON.stringify({ reason: 'insufficient-role', role: requester.role }),
        });
      } catch {}
      return Response.json(
        { success: false, message: "Forbidden: only SuperUser/Admin can create users" },
        { status: 403 }
      );
    }

    // ── Parse body ──
    const req = await request.json();
    const usersArray = Array.isArray(req) ? req : [req];

    if (usersArray.length === 0) {
      return Response.json({ success: false, message: "Walang data na ipinadala." }, { status: 400 });
    }
    if (usersArray.length > 100) {
      return Response.json({ success: false, message: "Too many users in one request (max 100)." }, { status: 400 });
    }

    // ── Pre-validate everything BEFORE writing (fail-fast) ──
    const validationErrors = [];
    const toCreate = [];
    const seenEmails = new Set();
    const seenEmpIds = new Set();

    for (let i = 0; i < usersArray.length; i++) {
      const { employee_id, email, password, fname, lname, role, branch, departmentCode } = usersArray[i];
      const tag = `[row ${i + 1}${email ? ` (${email})` : ''}]`;

      if (!employee_id || !email || !password || !fname || !lname || !departmentCode || !role) {
        validationErrors.push(`${tag}: missing required fields`);
        continue;
      }

      const empId = String(employee_id).trim();
      const normEmail = String(email).toLowerCase().trim();
      const normRole = String(role).trim();

      if (!isValidEmail(normEmail)) {
        validationErrors.push(`${tag}: invalid email format`);
        continue;
      }
      if (!isStrongPassword(password)) {
        validationErrors.push(`${tag}: password must be at least 8 characters`);
        continue;
      }
      if (!ALLOWED_ROLES.includes(normRole)) {
        validationErrors.push(`${tag}: invalid role "${normRole}". Allowed: ${ALLOWED_ROLES.join(', ')}`);
        continue;
      }
      // ✅ Privilege-escalation guard: Admin cannot create Admin/SuperUser
      if (!isSuperUser && SUPERUSER_ONLY_ROLES.includes(normRole)) {
        validationErrors.push(`${tag}: only SuperUser can create Admin/SuperUser accounts`);
        continue;
      }

      // dedupe within payload
      if (seenEmails.has(normEmail)) {
        validationErrors.push(`${tag}: duplicate email in payload`);
        continue;
      }
      if (seenEmpIds.has(empId)) {
        validationErrors.push(`${tag}: duplicate employee_id in payload`);
        continue;
      }
      seenEmails.add(normEmail);
      seenEmpIds.add(empId);

      // DB duplicate check (BOTH employee_id AND email)
      const existing = await prisma.user.findFirst({
        where: { OR: [{ employee_id: empId }, { email: normEmail }] },
        select: { email: true, employee_id: true },
      });
      if (existing) {
        if (existing.email === normEmail) validationErrors.push(`${tag}: email already registered`);
        else validationErrors.push(`${tag}: employee_id already registered`);
        continue;
      }

      // Department lookup
      const targetDept = await prisma.department.findFirst({
        where: { code: String(departmentCode).toUpperCase().trim() },
        select: { code: true },
      });
      if (!targetDept) {
        validationErrors.push(`${tag}: department code "${departmentCode}" not found`);
        continue;
      }

      toCreate.push({
        employee_id: empId,
        email: normEmail,
        password,
        fname: String(fname).trim(),
        lname: String(lname).trim(),
        role: normRole,
        branch: branch || "MAIN",
        departmentCode: targetDept.code,
      });
    }

    if (validationErrors.length > 0) {
      return Response.json({
        success: false,
        message: "Validation failed. No users were created.",
        errors: validationErrors,
      }, { status: 400 });
    }

    // ── Create all users in a transaction (all-or-nothing) ──
    const createdUsers = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const u of toCreate) {
        const hashedPassword = await bcrypt.hash(u.password, 12);
        const newUser = await tx.user.create({
          data: {
            employee_id: u.employee_id,
            email: u.email,
            password: hashedPassword,
            fname: u.fname,
            lname: u.lname,
            role: u.role,
            branch: u.branch,
            departmentCode: u.departmentCode,
          },
        });
        results.push({
          id: newUser.id,
          employee_id: newUser.employee_id,
          email: newUser.email,
          role: newUser.role,
          department: newUser.departmentCode,
        });
      }
      return results;
    });

    try {
      await logActivity({
        req: request,
        userId: requester.id,
        email: requester.email,
        action: "CREATE_USERS",
        details: JSON.stringify({
          created: createdUsers.map((u) => ({
            id: u.id, employee_id: u.employee_id, email: u.email, role: u.role,
          })),
        }),
      });
    } catch (err) {
      console.error("Failed to log create users activity:", err);
    }

    return Response.json({
      success: true,
      message: `Matagumpay na nairerehistro ang ${createdUsers.length} na (mga) user!`,
      users: createdUsers,
    }, { status: 201 });

  } catch (error) {
    console.error("Error sa Add User Route:", error);
    return Response.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}