import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth-options";
import { isAdminGithubLogin, listRegisteredUsers } from "@/lib/user-registry";

export const runtime = "nodejs";

function toIsoTimestamp(input: string): string {
  const timestamp = new Date(input).getTime();
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return new Date(0).toISOString();
  }

  return new Date(timestamp).toISOString();
}

export async function GET() {
  const session = await getServerSession(authOptions);
  const githubLogin = session?.user?.githubLogin;

  if (!isAdminGithubLogin(githubLogin)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const users = await listRegisteredUsers();
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;

    return NextResponse.json({
      users: users.map((user) => ({
        userId: user.userId,
        githubLogin: user.githubLogin,
        githubEmail: user.githubEmail,
        name: user.name,
        avatarUrl: user.avatarUrl,
        createdAt: toIsoTimestamp(user.createdAt),
        lastLoginAt: toIsoTimestamp(user.lastLoginAt),
        loginCount: user.loginCount,
      })),
      totalUsers: users.length,
      activeLast7Days: users.filter(
        (user) => new Date(toIsoTimestamp(user.lastLoginAt)).getTime() >= weekAgo,
      ).length,
      totalLogins: users.reduce((sum, user) => sum + user.loginCount, 0),
    });
  } catch (error) {
    console.error("Failed to fetch admin users", error);
    return NextResponse.json(
      { error: "Failed to load users dashboard." },
      { status: 500 },
    );
  }
}
