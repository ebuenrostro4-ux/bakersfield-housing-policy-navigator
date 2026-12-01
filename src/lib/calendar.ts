/** Calendar civil times are in America/Los_Angeles; Graph uses its Windows equivalent. */
export const CALENDAR_ZONE = "Pacific Standard Time";
export type CalendarEntry = {
  id: string;
  subject: string;
  startLocal: string;
  endLocal: string;
  allDay: boolean;
  kind: string;
  location: string;
  notes: string;
  sourceType: string;
  sourceId: string;
  syncStatus: string;
  webLink?: string;
};
export const EVENT_KINDS = [
  "Meeting",
  "Scheduled review",
  "Task deadline",
  "Policy deadline",
] as const;
export function validCivil(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return false;
  const date = new Date(`${value}Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 16) === value.slice(0, 16)
  );
}
// Reject nonexistent local clock times during the spring DST jump; do not silently shift a meeting.
export function existsInPacific(value: string) {
  if (!validCivil(value)) return false;
  const utc = new Date(`${value}Z`).getTime();
  return [7, 8].some((hours) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc + hours * 3600000));
    const get = (type: string) =>
      parts.find((part) => part.type === type)?.value;
    return (
      `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}` ===
      value.slice(0, 16)
    );
  });
}
export function calendarInput(
  body: Record<string, unknown>,
): Pick<
  CalendarEntry,
  | "subject"
  | "startLocal"
  | "endLocal"
  | "allDay"
  | "kind"
  | "location"
  | "notes"
> {
  const str = (key: string, max: number) => {
    const value = body[key] ?? "";
    if (typeof value !== "string" || value.length > max)
      throw new Error(`Invalid ${key}.`);
    return value.trim();
  };
  const subject = str("subject", 240),
    startLocal = str("startLocal", 19),
    endLocal = str("endLocal", 19),
    kind = str("kind", 40);
  if (
    !subject ||
    !existsInPacific(startLocal) ||
    !existsInPacific(endLocal) ||
    endLocal <= startLocal
  )
    throw new Error(
      "Enter a title and valid Pacific start/end times; end must follow start. Spring clock-change gaps are unavailable.",
    );
  if (!EVENT_KINDS.includes(kind as (typeof EVENT_KINDS)[number]))
    throw new Error("Select an event type.");
  if (typeof body.allDay !== "boolean")
    throw new Error("Choose an all-day or timed event.");
  if (
    body.allDay &&
    (!startLocal.endsWith("T00:00") || !endLocal.endsWith("T00:00"))
  )
    throw new Error(
      "All-day events must start and end at midnight; the end date is exclusive.",
    );
  if (
    new Date(`${endLocal}Z`).getTime() - new Date(`${startLocal}Z`).getTime() >
    366 * 86400000
  )
    throw new Error("An event can span at most one year.");
  return {
    subject,
    startLocal,
    endLocal,
    allDay: body.allDay,
    kind,
    location: str("location", 500),
    notes: str("notes", 4000),
  };
}
export function shiftDay(date: string, count: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}
export function eventOnDate(
  event: Pick<CalendarEntry, "startLocal" | "endLocal">,
  date: string,
) {
  return (
    event.startLocal < `${shiftDay(date, 1)}T00:00` &&
    event.endLocal > `${date}T00:00`
  );
}
export function visibleDates(
  date: string,
  view: "Month" | "Week" | "Day",
): string[] {
  if (view === "Day") return [date];
  const first = view === "Month" ? `${date.slice(0, 7)}-01` : date;
  const start = shiftDay(first, -new Date(`${first}T12:00Z`).getUTCDay());
  const count =
    view === "Week"
      ? 7
      : Math.ceil(
          (new Date(`${first}T12:00Z`).getUTCDay() +
            new Date(
              Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0),
            ).getUTCDate()) /
            7,
        ) * 7;
  return Array.from({ length: count }, (_, i) => shiftDay(start, i));
}
export function safeOutlookLink(value: string | undefined) {
  try {
    const url = new URL(value || "");
    return url.protocol === "https:" &&
      [
        "outlook.office.com",
        "outlook.office365.com",
        "outlook.live.com",
      ].includes(url.hostname) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}
export function syncDecision(localChanged: boolean, remoteChanged: boolean) {
  return localChanged && remoteChanged
    ? "conflict"
    : localChanged
      ? "push"
      : remoteChanged
        ? "pull"
        : "unchanged";
}
export function graphEventBody(
  event: Pick<
    CalendarEntry,
    "subject" | "startLocal" | "endLocal" | "allDay" | "location" | "notes"
  >,
) {
  return {
    subject: event.subject,
    start: { dateTime: event.startLocal, timeZone: CALENDAR_ZONE },
    end: { dateTime: event.endLocal, timeZone: CALENDAR_ZONE },
    isAllDay: event.allDay,
    location: { displayName: event.location },
    body: { contentType: "text", content: event.notes },
  };
}
