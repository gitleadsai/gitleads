import type { NextRequest, NextResponse } from "next/server";
import { decryptCookiePayload, encryptCookiePayload } from "@/lib/secure-cookie";

export const GMAIL_CONNECTION_COOKIE = "gitleads_gmail_connection";
export const GMAIL_OAUTH_STATE_COOKIE = "gitleads_gmail_oauth_state";
const USE_SECURE_COOKIES = process.env.NODE_ENV === "production";

export interface GmailConnection {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  email?: string;
}

export function getGmailConnectionFromRequest(request: NextRequest): GmailConnection | null {
  const sealed = request.cookies.get(GMAIL_CONNECTION_COOKIE)?.value;
  if (!sealed) {
    return null;
  }

  return decryptCookiePayload<GmailConnection>(sealed);
}

export function setGmailConnectionCookie(response: NextResponse, connection: GmailConnection): void {
  response.cookies.set({
    name: GMAIL_CONNECTION_COOKIE,
    value: encryptCookiePayload(connection),
    httpOnly: true,
    secure: USE_SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearGmailConnectionCookie(response: NextResponse): void {
  response.cookies.set({
    name: GMAIL_CONNECTION_COOKIE,
    value: "",
    httpOnly: true,
    secure: USE_SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function setGmailOAuthStateCookie(response: NextResponse, value: string): void {
  response.cookies.set({
    name: GMAIL_OAUTH_STATE_COOKIE,
    value,
    httpOnly: true,
    secure: USE_SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 10,
  });
}

export function clearGmailOAuthStateCookie(response: NextResponse): void {
  response.cookies.set({
    name: GMAIL_OAUTH_STATE_COOKIE,
    value: "",
    httpOnly: true,
    secure: USE_SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
