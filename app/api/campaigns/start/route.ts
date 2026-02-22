import { getServerSession } from "next-auth";
import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { runGitHubCampaign } from "@/lib/campaign";
import { authOptions } from "@/lib/auth-options";

export const runtime = "nodejs";

const bodySchema = z.object({
  prompt: z.string().min(3).max(500),
});

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = await getToken({ req: request, secret: process.env.AUTH_SECRET });
  const githubAccessToken =
    typeof token?.githubAccessToken === "string" ? token.githubAccessToken : null;

  if (!githubAccessToken) {
    return NextResponse.json(
      {
        error:
          "Missing GitHub access token. Please sign out and sign in again with GitHub.",
      },
      { status: 400 },
    );
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    const campaign = await runGitHubCampaign({
      prompt: parsed.data.prompt,
      githubToken: githubAccessToken,
      apolloApiKey: process.env.APOLLO_API_KEY,
      geminiApiKey: process.env.GEMINI_API_KEY,
    });

    return NextResponse.json({ campaign });
  } catch (error) {
    console.error("Campaign generation failed", error);
    return NextResponse.json(
      { error: "Failed to start campaign. Please try again." },
      { status: 500 },
    );
  }
}
