import type { NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { trackUserLogin } from "@/lib/user-registry";

function profileString(
  profile: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = profile?.[key];
  return typeof value === "string" && value.trim() ? value : null;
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
      const profileRecord =
        profile && typeof profile === "object"
          ? (profile as Record<string, unknown>)
          : null;

      if (account?.provider === "github") {
        token.githubAccessToken = account.access_token;
      }

      const githubLogin = profileString(profileRecord, "login");
      if (githubLogin) {
        token.githubLogin = githubLogin;
      }

      if (account?.provider === "github" && githubLogin) {
        const tokenSub = typeof token.sub === "string" ? token.sub : null;
        const providerAccountId =
          typeof account.providerAccountId === "string"
            ? account.providerAccountId
            : null;
        const profileId =
          typeof profileRecord?.id === "string"
            ? profileRecord.id
            : typeof profileRecord?.id === "number"
              ? String(profileRecord.id)
              : null;
        const userId = tokenSub || providerAccountId || profileId;

        if (userId) {
          try {
            await trackUserLogin({
              userId,
              githubLogin,
              githubEmail: profileString(profileRecord, "email"),
              name: profileString(profileRecord, "name"),
              avatarUrl: profileString(profileRecord, "avatar_url"),
            });
          } catch (error) {
            console.error("[auth] Failed to track user login", {
              message: error instanceof Error ? error.message : String(error),
            });
          }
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
