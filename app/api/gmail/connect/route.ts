import crypto from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth-options";
import {
  buildGoogleGmailOAuthUrl,
} from "@/lib/google-oauth";
import { setGmailOAuthStateCookie } from "@/lib/gmail-connection";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.redirect(new URL("/", request.nextUrl.origin));
  }

  try {
    const state = crypto.randomUUID();
    const redirectUri = new URL("/api/gmail/callback", request.nextUrl.origin).toString();
    const authUrl = buildGoogleGmailOAuthUrl({ state, redirectUri });

    const response = NextResponse.redirect(authUrl);
    setGmailOAuthStateCookie(response, state);
    return response;
  } catch (error) {
    console.error("Failed to start Gmail OAuth", error);
    return NextResponse.json(
      { error: "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET." },
      { status: 500 },
    );
  }
}
