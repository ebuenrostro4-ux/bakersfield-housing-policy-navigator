import { NextResponse } from "next/server";
import { readJson, requireSameOrigin } from "@/lib/api";
import {
  outlookError,
  outlookUser,
  listEvents,
  saveEvent,
  outlookLock,
} from "@/lib/outlook";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await outlookUser(request),
      p = new URL(request.url).searchParams;
    return NextResponse.json(
      await outlookLock(user.id, () =>
        listEvents(
          user,
          p.get("calendarId") || "",
          p.get("from") || "",
          p.get("to") || "",
        ),
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return outlookError(e);
  }
}
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await outlookUser(request),
      body = await readJson(request, 20000);
    return NextResponse.json(
      { event: await outlookLock(user.id, () => saveEvent(user, body)) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return outlookError(e);
  }
}
