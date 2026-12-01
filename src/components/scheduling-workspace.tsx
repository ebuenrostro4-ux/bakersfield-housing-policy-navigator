"use client";
import { CalendarPanel } from "./calendar-panel";
import type { CalendarEntry } from "@/lib/calendar";
import { useMemo, useState, type ReactNode } from "react";
import {
  CalendarDays,
  Clock3,
  AlertCircle,
  CalendarOff,
  Plus,
} from "lucide-react";
import type { Task } from "@/lib/types";
import {
  filteredSchedule,
  schedulingMetrics,
  taskDate,
  type ScheduleFilters,
} from "@/lib/workspace-dashboard";
import { TASK_STATUSES, normalizeStatus } from "@/lib/task-progress";
import { WorkspaceMetric, WorkspaceTabs } from "./workspace-ui";
import { Field, formatDate } from "./ui";
const clearFilters: ScheduleFilters = {
  assignee: "all",
  status: "all",
  scope: "all",
  date: "",
};
export default function SchedulingWorkspace({
  tasks,
  initialView = "calendar",
  onCreate,
  onOpen,
  renderTask,
  events = [],
  onSaveEvent,
}: {
  events?: CalendarEntry[];
  onSaveEvent: (event: CalendarEntry, clientId: string) => Promise<void>;
  tasks: Task[];
  initialView?: "calendar" | "list";
  onCreate: (date?: string) => void;
  onOpen: (task: Task) => void;
  renderTask: (task: Task) => ReactNode;
}) {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Los_Angeles",
  });
  const [view, setView] = useState<string>(initialView),
    [filters, setFilters] = useState<ScheduleFilters>(clearFilters);
  const metrics = schedulingMetrics(tasks, today),
    filtered = useMemo(
      () => filteredSchedule(tasks, filters, today),
      [tasks, filters, today],
    );
  const dated = filtered.filter((task) => taskDate(task.dueDate)),
    undated = filtered.filter((task) => !taskDate(task.dueDate));
  const assignees = [
    ...new Set(tasks.map((task) => task.assignee.trim()).filter(Boolean)),
  ].sort();
  return (
    <div className="role-dashboard scheduling-dashboard">
      <header className="role-page-heading">
        <div>
          <span className="workspace-eyebrow">
            Assignments · Staff targets · Progress
          </span>
          <h1>Scheduling Workspace</h1>
          <p>
            Coordinate responsibilities, track deadlines, and keep
            implementation work on schedule.
          </p>
        </div>
        <button className="btn primary" onClick={() => onCreate()}>
          <Plus size={18} />
          Create Scheduled Task
        </button>
      </header>
      <div className="scheduling-metrics">
        <WorkspaceMetric
          icon={<CalendarDays size={22} />}
          title="Upcoming Tasks"
          value={metrics.upcoming}
        />
        <WorkspaceMetric
          icon={<Clock3 size={22} />}
          title="Overdue Tasks"
          value={metrics.overdue}
        />
        <WorkspaceMetric
          icon={<AlertCircle size={22} />}
          title="Blocked Tasks"
          value={metrics.blocked}
        />
        <WorkspaceMetric
          icon={<CalendarOff size={22} />}
          title="Unscheduled Tasks"
          value={metrics.unscheduled}
        />
      </div>
      <div className="schedule-toolbar workspace-panel">
        <WorkspaceTabs
          label="Schedule view"
          value={view}
          onChange={setView}
          tabs={[
            { value: "calendar", label: "Calendar View" },
            { value: "list", label: "List View" },
          ]}
        />
        <details className="schedule-filters">
          <summary>
            Filter tasks · {filtered.length} of {tasks.length} shown
          </summary>
          <div className="schedule-filter-grid">
            <Field label="Filter by assignee">
              <select
                value={filters.assignee}
                onChange={(e) =>
                  setFilters({ ...filters, assignee: e.target.value })
                }
              >
                <option value="all">All assignees</option>
                <option value="unassigned">Unassigned</option>
                {assignees.map((name) => (
                  <option key={name} value={`person:${name}`}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Filter by status">
              <select
                value={filters.status}
                onChange={(e) =>
                  setFilters({ ...filters, status: e.target.value })
                }
              >
                <option value="all">All statuses</option>
                {TASK_STATUSES.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </Field>
            <Field label="Filter by schedule">
              <select
                value={filters.scope}
                onChange={(e) =>
                  setFilters({ ...filters, scope: e.target.value })
                }
              >
                {[
                  ["all", "All dates"],
                  ["scheduled", "Scheduled"],
                  ["unscheduled", "Unscheduled"],
                  ["upcoming", "Upcoming open work"],
                  ["overdue", "Overdue open work"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Filter by target date">
              <input
                type="date"
                value={filters.date}
                onChange={(e) =>
                  setFilters({ ...filters, date: e.target.value })
                }
              />
            </Field>
          </div>
          <button
            className="text-link"
            onClick={() => setFilters({ ...clearFilters })}
          >
            Clear Filters
          </button>
        </details>
        <p className="schedule-date-note">
          Calendar dates are saved staff targets, not verified legal deadlines.
          Overview counts cover the workspace; filters apply below.
        </p>
      </div>
      {view === "calendar" ? (
        <>
          <div className="schedule-calendar-content">
            <CalendarPanel
              tasks={filtered}
              events={events}
              onSave={onSaveEvent}
              onOpenTask={onOpen}
            />
          </div>
        </>
      ) : (
        <section className="workspace-panel">
          <div className="workspace-section-heading">
            <h2>Scheduled Tasks</h2>
            <span>{dated.length} tasks</span>
          </div>
          {dated.length ? (
            <div className="schedule-task-grid">{dated.map(renderTask)}</div>
          ) : (
            <p className="workspace-empty">
              No scheduled tasks match these filters.
            </p>
          )}
        </section>
      )}
      <section className="workspace-panel">
        <div className="workspace-section-heading">
          <h2>Unscheduled Tasks</h2>
          <span>{undated.length} tasks</span>
        </div>
        {undated.length ? (
          <div className="schedule-task-grid">{undated.map(renderTask)}</div>
        ) : (
          <p className="workspace-empty">
            No unscheduled tasks match these filters.
          </p>
        )}
      </section>
    </div>
  );
}
