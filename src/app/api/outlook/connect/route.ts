import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/api";
import {
  outlookError,
  outlookUser,
  beginOutlook,
  oauthCookie,
  outlookLock,
} from "@/lib/outlook";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await outlookUser(request),
      result = await outlookLock(user.id, () => beginOutlook(user));
    const response = NextResponse.json(
      { url: result.url },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(oauthCookie, result.state, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/outlook/callback",
      maxAge: 600,
    });
    return response;
  } catch (e) {
    return outlookError(e);
  }
}
