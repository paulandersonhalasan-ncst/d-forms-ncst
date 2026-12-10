// app/dashboard/layout.tsx
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { jwtVerify } from "jose";
import { prisma } from "../../prisma/prisma";
import DashboardShell from "./DashboardShell";

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || "your-secret-key");

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get("session_token")?.value;

    if (!sessionToken) {
        redirect("/");
    }

    const VALID_ROLES = ["SuperUser", "OIC", "DepartmentHead", "Staff", "Admin", "Faculty"] as const;
    type RoleType = typeof VALID_ROLES[number];

    let email = "UNKNOWN";
    let fname = "UNKNOWN";
    let lname = "UNKNOWN";
    let oic_start = "UNKNOWN";
    let oic_end = "UNKNOWN";
    let userRole: RoleType = "Staff";
    let idleTimeoutMinutes = 15;

    try {
        const { payload } = await jwtVerify(sessionToken, JWT_SECRET);
        const userId = payload?.id ? String(payload.id) : null;
        if (!userId) redirect("/api/auth/logout");

        const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                fname: true,
                lname: true,
                role: true,
                disabled: true,
                sessionVersion: true,
                oic_start: true,
                oic_end: true,
                idleTimeoutMinutes: true,
            },
        });

        if (
            !dbUser ||
            dbUser.disabled ||
            (payload.sv !== undefined && payload.sv !== dbUser.sessionVersion)
        ) {
            redirect("/api/auth/logout");
        }

        email = dbUser.email || "UNKNOWN";
        fname = dbUser.fname || "UNKNOWN";
        lname = dbUser.lname || "UNKNOWN";
        oic_start = dbUser.oic_start || "UNKNOWN";
        oic_end = dbUser.oic_end || "UNKNOWN";
        idleTimeoutMinutes = dbUser.idleTimeoutMinutes ?? 15;
        if (VALID_ROLES.includes(dbUser.role as RoleType)) {
            userRole = dbUser.role as RoleType;
        }
    } catch (error) {
        if (error && typeof error === "object" && "digest" in error) {
            throw error;
        }
        console.error("Layout Session Check Failed:", error);
        redirect("/api/auth/logout");
    }

    return (
        <DashboardShell
            role={userRole}
            email={email}
            fname={fname}
            lname={lname}
            oic_start={oic_start}
            oic_end={oic_end}
            idleTimeoutMinutes={idleTimeoutMinutes}
        >
            {children}
        </DashboardShell>
    );
}