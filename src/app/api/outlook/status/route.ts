import { NextResponse } from "next/server";

import {
  outlookError,
  outlookUser,
  outlookStatus,
  outlookLock,
} from "@/lib/outlook";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await outlookUser(request, false);
    return NextResponse.json(
      await outlookLock(user.id, () => outlookStatus(user)),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return outlookError(e);
  }
}
