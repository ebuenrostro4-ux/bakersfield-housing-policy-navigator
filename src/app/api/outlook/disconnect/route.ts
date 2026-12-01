import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/api";
import { db } from "@/lib/db";
import { outlookError, outlookUser, outlookLock } from "@/lib/outlook";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await outlookUser(request, false);
    await outlookLock(user.id, async () => {
      await db.outlookConnection.deleteMany({ where: { userId: user.id } });
      await db.outlookAuthState.deleteMany({ where: { userId: user.id } });
    });
    return NextResponse.json(
      {
        message:
          "Outlook disconnected. Linked records are retained; no Outlook events were deleted.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return outlookError(e);
  }
}
