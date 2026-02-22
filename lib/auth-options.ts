import type { NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { trackUserLogin } from "@/lib/user-registry";

const USER_REGISTRY_SYNC_INTERVAL_SECONDS = 30 * 60;

function profileString(
  profile: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = profile?.[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function tokenString(token: Record<string, unknown>, key: string): string | null {
  const value = token[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function tokenNumber(token: Record<string, unknown>, key: string): number | null {
  const value = token[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
  },
  providers: [
    GitHubProvider({
      clientId: process.env.GITHUB_CLIENT_ID || "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET || "",
      authorization: {
        params: {
          scope: "read:user user:email repo",
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, profile }) {
      const tokenRecord = token as Record<string, unknown>;
      const profileRecord =
        profile && typeof profile === "object"
          ? (profile as Record<string, unknown>)
          : null;
      const nowSeconds = Math.floor(Date.now() / 1000);

      if (account?.provider === "github") {
        token.githubAccessToken = account.access_token;
      }

      const githubLoginFromProfile =
        profileString(profileRecord, "login") ||
        profileString(profileRecord, "username") ||
        profileString(profileRecord, "preferred_username");
      if (githubLoginFromProfile) {
        token.githubLogin = githubLoginFromProfile;
      }
      const githubLogin = tokenString(tokenRecord, "githubLogin");

      const tokenSub = typeof token.sub === "string" ? token.sub : null;
      const providerAccountId =
        typeof account?.providerAccountId === "string"
          ? account.providerAccountId
          : null;
      const profileId =
        typeof profileRecord?.id === "string"
          ? profileRecord.id
          : typeof profileRecord?.id === "number"
            ? String(profileRecord.id)
            : null;
      const userId = tokenSub || providerAccountId || profileId;

      if (userId && !token.sub) {
        token.sub = userId;
      }

      const isGitHubSignIn = account?.provider === "github";
      const lastUserRegistrySync = tokenNumber(tokenRecord, "userRegistrySyncedAt");
      const shouldBackfillActiveSession =
        !isGitHubSignIn &&
        (!lastUserRegistrySync ||
          nowSeconds - lastUserRegistrySync >= USER_REGISTRY_SYNC_INTERVAL_SECONDS);

      if (githubLogin && userId && (isGitHubSignIn || shouldBackfillActiveSession)) {
        try {
          await trackUserLogin({
            userId,
            githubLogin,
            githubEmail:
              profileString(profileRecord, "email") || tokenString(tokenRecord, "email"),
            name: profileString(profileRecord, "name") || tokenString(tokenRecord, "name"),
            avatarUrl:
              profileString(profileRecord, "avatar_url") || tokenString(tokenRecord, "picture"),
            incrementLoginCount: isGitHubSignIn,
          });
          token.userRegistrySyncedAt = nowSeconds;
        } catch (error) {
          console.error("[auth] Failed to track user login", {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (token?.sub) {
        session.user.id = token.sub;
      }

      if (typeof token.githubLogin === "string") {
        session.user.githubLogin = token.githubLogin;
      }

      return session;
    },
  },
  pages: {
    signIn: "/",
  },
  secret: process.env.AUTH_SECRET,
};
