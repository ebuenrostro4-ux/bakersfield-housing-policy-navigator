import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { graphEventBody, type CalendarEntry } from "../src/lib/calendar";
import { ApiError } from "../src/lib/api";
test("mock Graph: duplicate retries, linked task changes, conflicts, remote deletion and ownership", async () => {
  const dir = mkdtempSync(join(tmpdir(), "navigator-outlook-mock-"));
  process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
  execFileSync(process.execPath, ["scripts/migrate.mjs"], {
    env: process.env,
    stdio: "pipe",
  });
  const { db } = await import("../src/lib/db"),
    { saveEvent, syncEvents, graph } = await import("../src/lib/outlook");
  const user = {
    id: "staff-test",
    name: "Authorized mock employee",
    email: "staff@example.test",
    role: "STAFF" as const,
    department: "Planning",
    active: true,
  };
  try {
    await db.user.create({
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        passwordHash: "not-a-credential",
        role: "STAFF",
      },
    });
    await db.task.create({
      data: {
        id: "test-task",
        title: "Staff target",
        dateType: "Staff target",
        dueDate: new Date("2026-12-01T00:00Z"),
      },
    });
    const event = {
      subject: "Staff target",
      startLocal: "2026-12-01T00:00",
      endLocal: "2026-12-02T00:00",
      allDay: true,
      kind: "Task deadline",
      location: "",
      notes: "Mock only",
      calendarId: "calendar-test",
      sourceType: "task",
      sourceId: "test-task",
      clientId: "fixed-retry-id",
    };
    let remote: any = null,
      posts = 0,
      failOnce = true;
    const transactions: string[] = [];
    const io = {
      authorize: async () => ({
        token: "mock-only",
        path: "/me/calendars/calendar-test",
      }),
      request: async (
        _token: string,
        _path: string,
        method = "GET",
        body?: any,
      ) => {
        if (method === "POST") {
          posts++;
          transactions.push(body.transactionId);
          if (!remote)
            remote = {
              ...body,
              id: "remote-event",
              changeKey: "v1",
              webLink: "https://outlook.office.com/calendar/item/mock",
              body: body.body,
              "@odata.etag": 'W/"v1"',
            };
          if (failOnce) {
            failOnce = false;
            throw new ApiError(502, "Mock lost response");
          }
          return remote;
        }
        if (!remote) throw new ApiError(404, "Mock removed");
        if (method === "PATCH") {
          remote = { ...remote, ...body, changeKey: "v-next" };
          return remote;
        }
        return remote;
      },
    };
    await assert.rejects(saveEvent(user, event, io));
    const saved = await saveEvent(user, event, io);
    assert.equal(posts, 2);
    assert.equal(transactions[0], transactions[1]);
    assert.equal(await db.calendarEvent.count(), 1);
    await saveEvent(user, event, io);
    assert.equal(
      posts,
      2,
      "Re-adding a linked task does not create a duplicate",
    );
    await db.task.update({
      where: { id: "test-task" },
      data: { dueDate: new Date("2026-12-03T00:00Z") },
    });
    await syncEvents(user, "calendar-test", io);
    assert.equal(remote.start.dateTime, "2026-12-03T00:00");
    remote = {
      ...remote,
      start: {
        dateTime: "2026-12-04T00:00",
        timeZone: "Pacific Standard Time",
      },
      end: { dateTime: "2026-12-05T00:00", timeZone: "Pacific Standard Time" },
      changeKey: "v-outlook",
    };
    await syncEvents(user, "calendar-test", io);
    assert.equal(
      (await db.task.findUniqueOrThrow({ where: { id: "test-task" } })).dueDate
        ?.toISOString()
        .slice(0, 10),
      "2026-12-04",
    );
    await db.task.update({
      where: { id: "test-task" },
      data: { dueDate: new Date("2026-12-06T00:00Z") },
    });
    remote = {
      ...remote,
      subject: "Changed in Outlook",
      changeKey: "v-conflict",
    };
    assert.equal((await syncEvents(user, "calendar-test", io)).conflicts, 1);
    assert.equal(
      (await db.task.findUniqueOrThrow({ where: { id: "test-task" } })).dueDate
        ?.toISOString()
        .slice(0, 10),
      "2026-12-06",
    );
    await assert.rejects(
      saveEvent({ ...user, id: "other-user" }, { ...event, id: saved.id }, io),
      (e: unknown) => e instanceof ApiError && e.status === 404,
    );
    remote = null;
    await syncEvents(user, "calendar-test", io);
    assert.equal(
      (await db.calendarEvent.findUniqueOrThrow({ where: { id: saved.id } }))
        .syncStatus,
      "Deleted or unavailable in Outlook",
    );
    assert.equal(posts, 2);
    const denied = {
      ...io,
      authorize: async () => {
        throw new ApiError(403, "Mock denied shared calendar");
      },
    };
    await assert.rejects(
      saveEvent(user, event, denied),
      (e: unknown) => e instanceof ApiError && e.status === 403,
    );
    for (const status of [401, 403, 429, 500])
      await assert.rejects(
        graph(
          "mock-token",
          "/me/calendars",
          "GET",
          undefined,
          undefined,
          async () =>
            new Response('{"error":"private provider detail"}', { status }),
        ),
        (e: unknown) =>
          e instanceof ApiError &&
          !e.message.includes("private provider detail") &&
          !e.message.includes("mock-token"),
      );
  } finally {
    await db.$disconnect();
    rmSync(dir, { recursive: true, force: true });
  }
});
