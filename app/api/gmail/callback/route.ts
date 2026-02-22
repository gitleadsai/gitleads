import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth-options";
import {
  clearGmailOAuthStateCookie,
  GMAIL_OAUTH_STATE_COOKIE,
  setGmailConnectionCookie,
} from "@/lib/gmail-connection";
import { exchangeGoogleCodeForTokens } from "@/lib/google-oauth";

function extractEmailFromIdToken(idToken?: string): string | undefined {
  if (!idToken) {
    return undefined;
  }

  try {
    const parts = idToken.split(".");
    if (parts.length < 2) {
      return undefined;
    }

    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      email?: string;
    };

    return payload.email;
  } catch {
    return undefined;
  }
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.redirect(new URL("/", request.nextUrl.origin));
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const storedState = request.cookies.get(GMAIL_OAUTH_STATE_COOKIE)?.value;

  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(new URL("/?gmail=oauth_failed", request.nextUrl.origin));
  }

  try {
    const redirectUri = new URL("/api/gmail/callback", request.nextUrl.origin).toString();
    const tokens = await exchangeGoogleCodeForTokens({ code, redirectUri });

    const response = NextResponse.redirect(new URL("/?gmail=connected", request.nextUrl.origin));

    setGmailConnectionCookie(response, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresIn
        ? Math.floor(Date.now() / 1000) + tokens.expiresIn
        : undefined,
      email: extractEmailFromIdToken(tokens.idToken),
    });

    clearGmailOAuthStateCookie(response);
    return response;
  } catch (error) {
    console.error("Failed to finish Gmail OAuth", error);
    return NextResponse.redirect(new URL("/?gmail=oauth_failed", request.nextUrl.origin));
  }
}
