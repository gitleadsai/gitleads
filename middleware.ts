import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const CANONICAL_HOST = "gitleads.ai";
const WWW_HOST = "www.gitleads.ai";

export function middleware(request: NextRequest) {
  const host = request.headers.get("host");

  if (host === WWW_HOST) {
    const url = request.nextUrl.clone();
    url.protocol = "https";
    url.host = CANONICAL_HOST;
    return NextResponse.redirect(url, 308);
  }

  return NextResponse.next();
}

export const config = {
  matcher: "/:path*",
};
