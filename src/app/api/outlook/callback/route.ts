import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import {
  outlookError,
  outlookUser,
  finishOutlook,
  oauthCookie,
  outlookLock,
} from "@/lib/outlook";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await outlookUser(request),
      url = new URL(request.url),
      cookie = (await cookies()).get(oauthCookie)?.value || "";
    let success = false;
    try {
      if (!url.searchParams.has("error")) {
        await outlookLock(user.id, () =>
          finishOutlook(
            user,
            url.searchParams.get("state") || "",
            cookie,
            url.searchParams.get("code") || "",
          ),
        );
        success = true;
      }
    } catch {
      /* Never echo OAuth codes, state, tokens or provider error details. */
    }
    const response = NextResponse.redirect(
      new URL(
        `/tracker?outlook=${success ? "connected" : "failed"}`,
        process.env.APP_URL,
      ),
    );
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.cookies.set(oauthCookie, "", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/outlook/callback",
      maxAge: 0,
    });
    return response;
  } catch (e) {
    return outlookError(e);
  }
}
