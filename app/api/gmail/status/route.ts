import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth-options";
import {
  getGmailConnectionFromRequest,
  setGmailConnectionCookie,
} from "@/lib/gmail-connection";
import { refreshGoogleAccessToken } from "@/lib/google-oauth";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ connected: false }, { status: 401 });
  }

  const connection = getGmailConnectionFromRequest(request);
  if (!connection) {
    return NextResponse.json({ connected: false });
  }

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = connection.expiresAt;
  const shouldRefresh =
    Boolean(connection.refreshToken) &&
    typeof expiresAt === "number" &&
    expiresAt <= now + 60;

  if (shouldRefresh && connection.refreshToken) {
    try {
      const refreshed = await refreshGoogleAccessToken(connection.refreshToken);
      const nextConnection = {
        ...connection,
        accessToken: refreshed.accessToken,
        expiresAt: refreshed.expiresIn
          ? Math.floor(Date.now() / 1000) + refreshed.expiresIn
          : connection.expiresAt,
      };

      const response = NextResponse.json({
        connected: true,
        email: nextConnection.email,
        expiresAt: nextConnection.expiresAt,
      });

      setGmailConnectionCookie(response, nextConnection);
      return response;
    } catch (error) {
      console.error("Failed to refresh Gmail token", error);
    }
  }

  return NextResponse.json({
    connected: true,
    email: connection.email,
    expiresAt: connection.expiresAt,
  });
}
