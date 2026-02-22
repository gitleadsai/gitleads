import Image from "next/image";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import { authOptions } from "@/lib/auth-options";
import { isAdminGithubLogin, listRegisteredUsers } from "@/lib/user-registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validDate(value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(0);
  }

  return parsed;
}

function formatDate(value: string): string {
  const parsed = validDate(value);
  if (parsed.getTime() <= 0) {
    return "-";
  }

  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatRelativeTime(value: string): string {
  const parsed = validDate(value);
  if (parsed.getTime() <= 0) {
    return "Never";
  }

  const diffMs = Date.now() - parsed.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const days = Math.floor(diffMs / dayMs);

  if (days <= 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  if (days < 7) {
    return `${days}d ago`;
  }
  if (days < 30) {
    return `${Math.floor(days / 7)}w ago`;
  }
  if (days < 365) {
    return `${Math.floor(days / 30)}mo ago`;
  }

  return `${Math.floor(days / 365)}y ago`;
}

export default async function UsersPage() {
  const session = await getServerSession(authOptions);
  if (!isAdminGithubLogin(session?.user?.githubLogin)) {
    notFound();
  }

  const users = await listRegisteredUsers();
  const usersWithEmail = users.filter((user) => Boolean(user.githubEmail)).length;
  const returningUsers = users.filter((user) => user.loginCount >= 2).length;
  const totalLogins = users.reduce((sum, user) => sum + user.loginCount, 0);

  return (
    <div>
      <nav id="mainNav">
        <Link href="/" className="logo">
          🐙 Git Leads
        </Link>
        <ul className="nav-links">
          <li>
            <Link href="/">Campaign</Link>
          </li>
          <li>
            <Link href="/users">Users</Link>
          </li>
        </ul>
        <Link href="/" className="nav-btn">
          Back to App
        </Link>
      </nav>

      <section className="pricing-section users-dashboard">
        <div className="card" style={{ marginBottom: 24 }}>
          <div className="card-glow" />
          <div className="pricing-card">
            <div className="management-header users-header-row">
              <div>
                <h1 className="pricing-title users-title">User Management</h1>
                <p className="pricing-subtitle users-subtitle">
                  Admin dashboard for login user oversight.
                </p>
              </div>
              <Link href="/users" className="management-btn-secondary">
                Refresh
              </Link>
            </div>

            <div className="stats-grid">
              <div className="stat-chip">
                <p className="stat-label">Total Users</p>
                <p className="stat-value">{users.length}</p>
              </div>
              <div className="stat-chip">
                <p className="stat-label">Returning Users</p>
                <p className="stat-value">{returningUsers}</p>
              </div>
              <div className="stat-chip">
                <p className="stat-label">With Email</p>
                <p className="stat-value">{usersWithEmail}</p>
              </div>
              <div className="stat-chip">
                <p className="stat-label">Total Logins</p>
                <p className="stat-value">{totalLogins}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-glow" />
          <div className="pricing-card">
            <div className="management-header">
              <h2 className="card-title">All Users</h2>
            </div>

            <div className="leads-table-wrap">
              <table className="leads-table users-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Email</th>
                    <th>Joined</th>
                    <th>Last Login</th>
                    <th style={{ textAlign: "right" }}>Logins</th>
                  </tr>
                </thead>
                <tbody>
                  {users.length ? (
                    users.map((user) => (
                      <tr key={user.userId}>
                        <td>
                          <a
                            className="lead-person lead-person-link"
                            href={`https://github.com/${user.githubLogin}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Image
                              src={user.avatarUrl || "/favicon.png"}
                              alt={user.githubLogin}
                              width={32}
                              height={32}
                            />
                            <div>
                              <span className="lead-name">@{user.githubLogin}</span>
                              <p>{user.name || "-"}</p>
                            </div>
                          </a>
                        </td>
                        <td>{user.githubEmail || "-"}</td>
                        <td>{formatDate(user.createdAt)}</td>
                        <td>{formatRelativeTime(user.lastLoginAt)}</td>
                        <td style={{ textAlign: "right" }}>{user.loginCount}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="users-empty">
                        No users logged yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
