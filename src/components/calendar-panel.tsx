"use client";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  calendarInput,
  eventOnDate,
  visibleDates,
  shiftDay,
  safeOutlookLink,
  EVENT_KINDS,
  type CalendarEntry,
} from "@/lib/calendar";
import type { Task, Policy } from "@/lib/types";
import { Modal, Field, formatDate } from "./ui";
import { employeeRequest } from "./employee";
type Connection = {
  enabled: boolean;
  connected: boolean;
  message: string;
  calendars?: {
    id: string;
    name: string;
  }[];
};
const disconnected: Connection = {
  enabled: false,
  connected: false,
  message: "Outlook not connected · Demo calendar",
};
const todayPacific = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
export function CalendarPanel({
  tasks,
  events,
  connection = disconnected,
  onSave,
  onOpenTask,
  onConnect,
  onSync,
  onDisconnect,
  calendarId,
  onCalendar,
  policies = [],
  demo = true,
  onRange,
}: {
  demo?: boolean;
  onRange?: (from: string, to: string) => void;
  tasks: Task[];
  events: CalendarEntry[];
  connection?: Connection;
  onSave: (event: CalendarEntry, clientId: string) => Promise<void>;
  onOpenTask: (task: Task) => void;
  onConnect?: () => Promise<void>;
  onSync?: () => Promise<void>;
  onDisconnect?: () => Promise<void>;
  calendarId?: string;
  onCalendar?: (id: string) => void;
  policies?: Policy[];
}) {
  const [date, setDate] = useState(todayPacific),
    [view, setView] = useState<"Month" | "Week" | "Day">("Month"),
    [editing, setEditing] = useState<CalendarEntry | null>(null),
    [setup, setSetup] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dates = visibleDates(date, view),
    dayTasks = tasks.filter((task) => task.dueDate?.slice(0, 10) === date),
    dayEvents = events.filter((event) => eventOnDate(event, date));
  const upcoming = tasks
    .filter(
      (task) =>
        task.dueDate &&
        task.dueDate.slice(0, 10) >= todayPacific() &&
        task.status !== "Completed",
    )
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    .slice(0, 5);
  const rangeStart = dates[0],
    rangeEnd = shiftDay(dates[dates.length - 1], 1);
  useEffect(() => {
    onRange?.(rangeStart, rangeEnd);
  }, [rangeStart, rangeEnd, onRange]);
  function move(delta: number) {
    if (view === "Month") {
      const value = new Date(`${date.slice(0, 7)}-01T12:00Z`);
      value.setUTCMonth(value.getUTCMonth() + delta);
      setDate(value.toISOString().slice(0, 10));
    } else setDate(shiftDay(date, delta * (view === "Week" ? 7 : 1)));
  }
  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="workspace-panel outlook-calendar" aria-label="Calendar">
      <div className="calendar-connection">
        <span role="status">{connection.message}</span>
        <div className="detail-tools">
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() =>
              connection.enabled && onConnect
                ? action(onConnect)
                : setSetup(true)
            }
          >
            {connection.connected ? "Reconnect Outlook" : "Connect Outlook"}
          </button>
          {connection.connected && onSync && (
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => action(onSync)}
            >
              Sync Now
            </button>
          )}
          {connection.connected && onDisconnect && (
            <button
              className="text-link"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Disconnect Outlook? Events and local links will be retained.",
                  )
                )
                  void action(onDisconnect);
              }}
            >
              Disconnect
            </button>
          )}
        </div>
      </div>
      {connection.connected && connection.calendars && onCalendar && (
        <Field label="Outlook calendar">
          <select
            value={calendarId}
            onChange={(e) => onCalendar(e.target.value)}
          >
            {connection.calendars.map((calendar) => (
              <option value={calendar.id} key={calendar.id}>
                {calendar.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="calendar-heading">
        <h2 aria-live="polite">
          {new Intl.DateTimeFormat("en-US", {
            month: "long",
            year: "numeric",
            ...(view === "Day" ? { day: "numeric" as const } : {}),
            timeZone: "UTC",
          }).format(new Date(`${date}T12:00Z`))}
        </h2>
        <div className="calendar-navigation">
          <button
            className="icon-btn"
            aria-label={`Previous ${view.toLowerCase()}`}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            className="btn secondary"
            onClick={() => setDate(todayPacific())}
          >
            Today
          </button>
          <button
            className="icon-btn"
            aria-label={`Next ${view.toLowerCase()}`}
            onClick={() => move(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </div>
      <div className="workspace-section-heading">
        <div
          className="jurisdiction-tabs"
          role="group"
          aria-label="Calendar view"
        >
          {(["Month", "Week", "Day"] as const).map((value) => (
            <button
              key={value}
              aria-pressed={view === value}
              onClick={() => setView(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <button
          className="btn primary"
          onClick={() =>
            setEditing({
              id: "",
              subject: "",
              startLocal: `${date}T09:00`,
              endLocal: `${date}T10:00`,
              allDay: false,
              kind: "Meeting",
              location: "",
              notes: "",
              sourceType: "manual",
              sourceId: "",
              syncStatus: connection.connected
                ? "Not synced"
                : "Demo · Browser only",
            })
          }
        >
          <Plus size={17} />
          Add Event
        </button>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {view !== "Day" && (
        <div className="calendar-weekdays" aria-hidden="true">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
      )}
      <div className={`calendar-grid calendar-view-${view.toLowerCase()}`}>
        {dates.map((day) => {
          const items = events.filter((event) => eventOnDate(event, day)),
            targets = tasks.filter(
              (task) => task.dueDate?.slice(0, 10) === day,
            );
          return (
            <button
              key={day}
              className={`calendar-day ${day === date ? "selected" : ""} ${day === todayPacific() ? "is-today" : ""}`}
              aria-pressed={day === date}
              aria-label={`${formatDate(day, true)}, ${items.length} events, ${targets.length} tasks`}
              onClick={() => setDate(day)}
            >
              <span>{Number(day.slice(8))}</span>
              {items.slice(0, 2).map((event) => (
                <span className="calendar-event-title" key={event.id}>
                  {event.subject}
                </span>
              ))}
              {items.length > 2 && <small>+{items.length - 2} events</small>}
              {targets.length > 0 && (
                <strong>
                  {targets.length} {targets.length === 1 ? "task" : "tasks"}
                </strong>
              )}
            </button>
          );
        })}
      </div>
      <div className="calendar-agenda">
        <h3>{formatDate(date, true)} · Pacific time</h3>
        {dayEvents.map((event) => (
          <button
            className="agenda-task"
            key={event.id}
            onClick={() => setEditing(event)}
          >
            <strong>{event.subject}</strong>
            <span>
              {event.allDay ? "All day" : event.startLocal.slice(11, 16)} ·{" "}
              {event.syncStatus}
            </span>
          </button>
        ))}
        {dayTasks
          .filter(
            (task) =>
              !dayEvents.some(
                (event) =>
                  event.sourceType === "task" && event.sourceId === task.id,
              ),
          )
          .map((task) => (
            <button
              className="agenda-task"
              key={task.id}
              onClick={() => onOpenTask(task)}
            >
              <strong>{task.title}</strong>
              <span>
                {task.dateType === "Verified statutory"
                  ? "Verified deadline"
                  : task.dateType === "Staff target"
                    ? "Staff target"
                    : "Date needs verification"}{" "}
                · {task.assignee || "Unassigned"}
              </span>
            </button>
          ))}
        {!dayTasks.length && !dayEvents.length && (
          <p className="workspace-empty">Nothing scheduled.</p>
        )}
      </div>
      <details className="simple-disclosure">
        <summary>Upcoming deadlines ({upcoming.length})</summary>
        {upcoming.map((task) => (
          <button
            className="agenda-task"
            key={task.id}
            onClick={() => onOpenTask(task)}
          >
            <strong>{task.title}</strong>
            <span>
              {formatDate(task.dueDate, true)} ·{" "}
              {task.dateType === "Verified statutory"
                ? "Verified deadline"
                : task.dateType === "Staff target"
                  ? "Staff target"
                  : "Date needs verification"}
            </span>
          </button>
        ))}
        {!upcoming.length && <p>No upcoming staff targets.</p>}
      </details>
      {setup && (
        <Modal title="Connect Outlook" onClose={() => setSetup(false)}>
          <div className="modal-body form-stack">
            <p>
              <strong>Outlook is not connected.</strong>{" "}
              {demo ? "This calendar is a demonstration. " : ""}
              {demo
                ? "Demo events save in this browser only."
                : "Real calendar access is disabled until IT setup is complete."}
            </p>
            <p>
              Microsoft app registration, a private employee workspace and City
              IT approval are required before enabling a real connection.
            </p>
            <button className="btn primary" onClick={() => setSetup(false)}>
              Got It
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <EventEditor
          event={editing}
          tasks={tasks}
          policies={policies}
          connected={connection.connected}
          demo={demo}
          canSave={demo || connection.connected}
          close={() => setEditing(null)}
          save={async (event, clientId) => {
            await onSave(event, clientId);
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}
function EventEditor({
  event,
  tasks,
  policies,
  connected,
  demo,
  canSave,
  close,
  save,
}: {
  event: CalendarEntry;
  tasks: Task[];
  policies: Policy[];
  connected: boolean;
  demo: boolean;
  canSave: boolean;
  close: () => void;
  save: (event: CalendarEntry, clientId: string) => Promise<void>;
}) {
  const [value, setValue] = useState(event),
    [clientId] = useState(() => crypto.randomUUID()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const readonly = value.sourceType === "outlook",
    link = safeOutlookLink(value.webLink);
  const sources = tasks.filter((task) => task.dateType === "Staff target"),
    deadlines = policies.filter(
      (policy) =>
        policy.verification === "Verified" &&
        policy.deadline &&
        !policy.archived,
    );
  return (
    <Modal
      title={
        readonly ? "Outlook Event" : event.id ? "Event Details" : "Add Event"
      }
      onClose={close}
    >
      <form
        className="modal-body form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const fields = calendarInput(value);
            await save({ ...value, ...fields }, clientId);
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          {connected
            ? "Pacific time · No invitations are sent."
            : demo
              ? "Demo event · Saved in this browser, not Outlook."
              : "Outlook setup required · No event saved."}
        </p>
        <fieldset
          disabled={readonly || busy}
          className="form-stack event-fields"
        >
          <Field label="Event title">
            <input
              required
              maxLength={240}
              value={value.subject}
              onChange={(e) => setValue({ ...value, subject: e.target.value })}
            />
          </Field>
          {!event.id && (
            <Field label="Link to">
              <select
                value={`${value.sourceType}:${value.sourceId}`}
                onChange={(e) => {
                  const [type, ...rest] = e.target.value.split(":"),
                    id = rest.join(":"),
                    task = tasks.find(
                      (task) => type === "task" && task.id === id,
                    ),
                    policy = policies.find(
                      (policy) => type === "policy" && policy.id === id,
                    ),
                    date =
                      task?.dueDate?.slice(0, 10) ||
                      policy?.deadline?.slice(0, 10) ||
                      value.startLocal.slice(0, 10);
                  setValue({
                    ...value,
                    sourceType: type,
                    sourceId: id,
                    subject: task?.title || policy?.title || value.subject,
                    kind:
                      type === "task"
                        ? "Task deadline"
                        : type === "policy"
                          ? "Policy deadline"
                          : "Meeting",
                    ...(type !== "manual"
                      ? {
                          allDay: true,
                          startLocal: `${date}T00:00`,
                          endLocal: `${shiftDay(date, 1)}T00:00`,
                        }
                      : {}),
                  });
                }}
              >
                <option value="manual:">Standalone event</option>
                {sources.map((task) => (
                  <option key={task.id} value={`task:${task.id}`}>
                    Task: {task.title}
                  </option>
                ))}
                {deadlines.map((policy) => (
                  <option key={policy.id} value={`policy:${policy.id}`}>
                    Verified deadline: {policy.title}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Event type">
            <select
              value={value.kind}
              onChange={(e) => setValue({ ...value, kind: e.target.value })}
            >
              {EVENT_KINDS.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
              {readonly && <option>Outlook event</option>}
            </select>
          </Field>
          <label className="calendar-checkbox">
            <input
              type="checkbox"
              checked={value.allDay}
              onChange={(e) => {
                const date = value.startLocal.slice(0, 10);
                setValue({
                  ...value,
                  allDay: e.target.checked,
                  startLocal: `${date}T${e.target.checked ? "00:00" : "09:00"}`,
                  endLocal: e.target.checked
                    ? `${shiftDay(date, 1)}T00:00`
                    : `${date}T10:00`,
                });
              }}
            />
            All day
          </label>
          <div className="form-grid">
            <Field label="Starts (Pacific)">
              <input
                required
                type="datetime-local"
                value={value.startLocal}
                onChange={(e) =>
                  setValue({ ...value, startLocal: e.target.value })
                }
              />
            </Field>
            <Field
              label={
                value.allDay ? "Ends (exclusive next date)" : "Ends (Pacific)"
              }
            >
              <input
                required
                type="datetime-local"
                value={value.endLocal}
                onChange={(e) =>
                  setValue({ ...value, endLocal: e.target.value })
                }
              />
            </Field>
          </div>
          <Field label="Location">
            <input
              maxLength={500}
              value={value.location}
              onChange={(e) => setValue({ ...value, location: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <textarea
              maxLength={4000}
              value={value.notes}
              onChange={(e) => setValue({ ...value, notes: e.target.value })}
            />
          </Field>
        </fieldset>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        {!canSave && <p>Connect Outlook before saving an employee event.</p>}
        <div className="detail-tools">
          {!readonly && (
            <button className="btn primary" disabled={busy || !canSave}>
              {busy
                ? "Saving…"
                : connected
                  ? "Save to Outlook"
                  : demo
                    ? "Save Demo Event"
                    : "Connect Outlook to Save"}
            </button>
          )}
          {link && (
            <a
              className="btn secondary"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Outlook
            </a>
          )}
          <button type="button" className="btn secondary" onClick={close}>
            Close
          </button>
        </div>
      </form>
    </Modal>
  );
}
export default function EmployeeCalendar({
  tasks,
  policies,
  onOpenTask,
  refreshTasks,
}: {
  tasks: Task[];
  policies: Policy[];
  onOpenTask: (task: Task) => void;
  refreshTasks: () => Promise<void>;
}) {
  const [connection, setConnection] = useState<Connection>({
      ...disconnected,
      message: "Checking Outlook…",
    }),
    [events, setEvents] = useState<CalendarEntry[]>([]),
    [calendarId, setCalendarId] = useState(""),
    [message, setMessage] = useState("");
  const [range, setRange] = useState({
    from: shiftDay(todayPacific(), -7),
    to: shiftDay(todayPacific(), 35),
  });
  const onRange = useCallback(
    (from: string, to: string) =>
      setRange((current) =>
        current.from === from && current.to === to ? current : { from, to },
      ),
    [],
  );
  async function status() {
    const result = await employeeRequest<Connection>("/api/outlook/status");
    setConnection(result);
    setCalendarId((id) =>
      result.calendars?.some((calendar) => calendar.id === id)
        ? id
        : result.calendars?.[0]?.id || "",
    );
  }
  async function load() {
    if (!connection.connected || !calendarId) return;
    const today = todayPacific(),
      result = await employeeRequest<{
        events: CalendarEntry[];
        truncated: boolean;
      }>(
        `/api/outlook/events?${new URLSearchParams({ calendarId, from: range.from, to: range.to })}`,
      );
    setEvents(result.events);
    if (result.truncated)
      setMessage(
        "More than 200 Outlook events exist in this range. Open Outlook to see all events.",
      );
  }
  useEffect(() => {
    status().catch((e) =>
      setConnection({ ...disconnected, message: e.message }),
    );
    const params = new URLSearchParams(window.location.search);
    if (params.get("outlook") === "failed")
      setMessage(
        "Outlook sign-in was not completed. Check the authorized account and IT setup, then retry.",
      );
  }, []);
  useEffect(() => {
    setEvents([]);
    load().catch((e) => setMessage(e.message));
  }, [calendarId, connection.connected, range.from, range.to]);
  return (
    <>
      {message && <p role="status">{message}</p>}
      <CalendarPanel
        demo={false}
        onRange={onRange}
        tasks={tasks}
        policies={policies}
        events={events}
        connection={connection}
        calendarId={calendarId}
        onCalendar={setCalendarId}
        onOpenTask={onOpenTask}
        onConnect={async () => {
          const result = await employeeRequest<{
            url: string;
          }>("/api/outlook/connect", {});
          const url = new URL(result.url);
          if (
            url.protocol !== "https:" ||
            url.hostname !== "login.microsoftonline.com"
          )
            throw new Error("Microsoft sign-in URL could not be validated.");
          window.location.assign(url.href);
        }}
        onDisconnect={async () => {
          const result = await employeeRequest<{
            message: string;
          }>("/api/outlook/disconnect", {});
          setEvents([]);
          setMessage(result.message);
          await status();
        }}
        onSync={async () => {
          const result = await employeeRequest<{
            message: string;
          }>("/api/outlook/sync", { calendarId });
          setMessage(result.message);
          await load();
          await refreshTasks();
        }}
        onSave={async (event, clientId) => {
          if (!connection.connected)
            throw new Error(
              "Outlook setup is required; employee events have not been saved.",
            );
          await employeeRequest("/api/outlook/events", {
            ...event,
            id: event.id || undefined,
            clientId,
            calendarId,
          });
          await load();
          await refreshTasks();
        }}
      />
    </>
  );
}
