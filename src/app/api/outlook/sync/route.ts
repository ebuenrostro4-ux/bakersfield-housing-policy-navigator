import { NextResponse } from "next/server";
import { readJson, requireSameOrigin, stringValue } from "@/lib/api";
import {
  outlookError,
  outlookUser,
  syncEvents,
  outlookLock,
} from "@/lib/outlook";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await outlookUser(request),
      body = await readJson(request, 2000),
      calendarId = stringValue(body.calendarId, "Calendar", 1000, true);
    return NextResponse.json(
      await outlookLock(user.id, () => syncEvents(user, calendarId)),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return outlookError(e);
  }
}
