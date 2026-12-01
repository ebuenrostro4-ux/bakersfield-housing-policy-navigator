import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarInput,
  eventOnDate,
  existsInPacific,
  graphEventBody,
  safeOutlookLink,
  syncDecision,
  visibleDates,
} from "../src/lib/calendar";
import {
  encryptCache,
  decryptCache,
  outlookConfig,
} from "../src/lib/outlook-security";
import { demoInitialState, resetMeetingDemo } from "../src/lib/meeting-demo";
const event = {
  subject: "Policy review",
  startLocal: "2026-12-01T09:00",
  endLocal: "2026-12-01T10:00",
  allDay: false,
  kind: "Scheduled review",
  location: "",
  notes: "",
};
test("calendar views cross month/year boundaries and all-day end is exclusive", () => {
  assert.deepEqual(visibleDates("2026-12-01", "Day"), ["2026-12-01"]);
  assert.deepEqual(visibleDates("2026-12-31", "Week"), [
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
  assert.equal(
    visibleDates("2028-02-10", "Month").includes("2028-02-29"),
    true,
  );
  assert.equal(
    eventOnDate(
      { startLocal: "2026-12-01T00:00", endLocal: "2026-12-02T00:00" },
      "2026-12-02",
    ),
    false,
  );
});
test("Pacific times handle DST and reject invalid or reversed dates without truncating notes", () => {
  assert.equal(existsInPacific("2026-03-08T02:30"), false);
  assert.equal(existsInPacific("2026-03-08T03:30"), true);
  assert.equal(existsInPacific("2026-11-01T01:30"), true);
  assert.throws(() =>
    calendarInput({ ...event, startLocal: "2026-02-30T09:00" }),
  );
  assert.throws(() => calendarInput({ ...event, endLocal: event.startLocal }));
  assert.throws(() => calendarInput({ ...event, notes: "a".repeat(4001) }));
  assert.equal(calendarInput(event).subject, event.subject);
  assert.equal(graphEventBody(event).start.timeZone, "Pacific Standard Time");
  assert.equal("attendees" in graphEventBody(event), false);
});
test("public/demo deployments cannot enable Outlook even with configured credentials", () => {
  const env = {
    APP_URL: "https://private.example.test",
    OUTLOOK_ENABLED: "true",
    OUTLOOK_IT_APPROVED: "true",
    OUTLOOK_TENANT_ID: "11111111-1111-1111-1111-111111111111",
    OUTLOOK_CLIENT_ID: "22222222-2222-2222-2222-222222222222",
    OUTLOOK_CLIENT_SECRET: "test-only",
    OUTLOOK_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString("base64"),
  };
  assert.ok(outlookConfig(env));
  for (const key of [
    "FREE_PUBLIC_PREVIEW",
    "PUBLIC_DEMO",
    "NEXT_PUBLIC_SHARED_DEMO",
    "DEMO_MODE",
  ])
    assert.equal(outlookConfig({ ...env, [key]: "true" }), null);
  assert.equal(outlookConfig({ ...env, OUTLOOK_IT_APPROVED: "false" }), null);
  assert.equal(
    outlookConfig({ ...env, APP_URL: "http://private.example.test" }),
    null,
  );
  assert.equal(outlookConfig({ ...env, OUTLOOK_CLIENT_SECRET: "" }), null);
});
test("encrypted token caches are bound to an employee and reject tampering", () => {
  const key = Buffer.alloc(32, 9).toString("base64"),
    encrypted = encryptCache("sensitive-mock-token", "employee-a", key);
  assert.equal(encrypted.includes("sensitive"), false);
  assert.equal(
    decryptCache(encrypted, "employee-a", key),
    "sensitive-mock-token",
  );
  assert.throws(() => decryptCache(encrypted, "employee-b", key));
  assert.throws(() =>
    decryptCache(encrypted.slice(0, -3) + "abc", "employee-a", key),
  );
});
test("sync preserves conflicts and Outlook links reject non-Microsoft or script URLs", () => {
  assert.equal(syncDecision(true, true), "conflict");
  assert.equal(syncDecision(true, false), "push");
  assert.equal(syncDecision(false, true), "pull");
  assert.equal(syncDecision(false, false), "unchanged");
  assert.equal(safeOutlookLink("javascript:alert(1)"), "");
  assert.equal(
    safeOutlookLink("https://outlook.office.com.attacker.test/event"),
    "",
  );
  assert.ok(safeOutlookLink("https://outlook.office.com/calendar/item/1"));
});
test("demo reset retains uploaded policies, staff tasks and browser calendar events", () => {
  const state = demoInitialState();
  state.calendarEvents = [
    {
      ...event,
      id: "demo-event",
      sourceType: "manual",
      sourceId: "",
      syncStatus: "Demo",
    },
  ];
  assert.deepEqual(
    resetMeetingDemo(state).calendarEvents,
    state.calendarEvents,
  );
  assert.equal(
    resetMeetingDemo(state).policies.filter((p) => p.demo).length,
    2,
  );
});
