import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import {
  getGmailConnectionFromRequest,
  setGmailConnectionCookie,
} from "@/lib/gmail-connection";
import { refreshGoogleAccessToken } from "@/lib/google-oauth";
import { sendGmailMessage } from "@/lib/gmail-send";

const bodySchema = z.object({
  subject: z.string().min(1).max(180),
  body: z.string().min(1).max(8000),
  recipients: z
    .array(
      z.object({
        email: z.string().email(),
        name: z.string().optional(),
        username: z.string().optional(),
      }),
    )
    .min(1)
    .max(200),
});

function normalizeName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ");

  if (!cleaned) {
    return "";
  }

  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function inferNameFromEmail(email: string): string {
  const local = email.split("@")[0] || "";
  return normalizeName(local);
}

function recipientName(recipient: { name?: string; email: string }): string {
  const fromPayload = normalizeName(recipient.name || "");
  if (fromPayload) {
    return fromPayload;
  }

  return inferNameFromEmail(recipient.email) || "there";
}

function renderTemplate(
  template: string,
  recipient: {
    email: string;
    name?: string;
    username?: string;
  },
): string {
  const fullName = recipientName(recipient);
  const firstName = fullName.split(" ")[0] || fullName;
  const githubUsername = (recipient.username || "").replace(/^@+/, "");

  return template
    .replace(/\{\{\s*name\s*\}\}/gi, fullName)
    .replace(/\{\{\s*first_name\s*\}\}/gi, firstName)
    .replace(/\{\{\s*github_username\s*\}\}/gi, githubUsername);
}

async function refreshConnectionIfNeeded(input: {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  email?: string;
}) {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = input.expiresAt;
  const shouldRefresh =
    Boolean(input.refreshToken) && typeof expiresAt === "number" && expiresAt <= now + 60;

  if (!shouldRefresh || !input.refreshToken) {
    return { connection: input, refreshed: false };
  }

  const refreshed = await refreshGoogleAccessToken(input.refreshToken);
  return {
    connection: {
      ...input,
      accessToken: refreshed.accessToken,
      expiresAt: refreshed.expiresIn
        ? Math.floor(Date.now() / 1000) + refreshed.expiresIn
        : input.expiresAt,
    },
    refreshed: true,
  };
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid outreach payload" }, { status: 400 });
  }

  const connection = getGmailConnectionFromRequest(request);
  if (!connection) {
    return NextResponse.json(
      { error: "Gmail is not connected for this account." },
      { status: 400 },
    );
  }

  let resolvedConnection = connection;
  let refreshed = false;

  try {
    const refreshResult = await refreshConnectionIfNeeded(connection);
    resolvedConnection = refreshResult.connection;
    refreshed = refreshResult.refreshed;
  } catch (error) {
    console.error("Failed to refresh Gmail token before sending outreach", error);
  }

  const sent: Array<{ email: string; provider: string }> = [];
  const failed: Array<{ email: string }> = [];

  for (const recipient of parsed.data.recipients) {
    const personalizedSubject = renderTemplate(parsed.data.subject, recipient);
    const personalizedBody = renderTemplate(parsed.data.body, recipient);

    const result = await sendGmailMessage({
      accessToken: resolvedConnection.accessToken,
      to: recipient.email,
      subject: personalizedSubject,
      body: personalizedBody,
    });

    if (result.success) {
      sent.push({ email: recipient.email, provider: result.provider });
    } else {
      failed.push({ email: recipient.email });
    }
  }

  const response = NextResponse.json({
    sentCount: sent.length,
    failedCount: failed.length,
    sent,
    failed,
  });

  if (refreshed) {
    setGmailConnectionCookie(response, resolvedConnection);
  }

  return response;
}
