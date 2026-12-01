import {
  ConfidentialClientApplication,
  CryptoProvider,
} from "@azure/msal-node";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { db } from "./db";
import { ApiError, apiError } from "./api";
export function outlookError(error: unknown) {
  return apiError(
    error instanceof ApiError
      ? error
      : new ApiError(
          502,
          "Outlook could not complete the request. Your records are retained; try again or ask IT to check setup.",
        ),
  );
}
import { requireUser, tokenHash } from "./auth";
import { freePreviewEnabled } from "./free-preview";
import { requirePrivateWorkspace } from "./public-demo";
import {
  requireOutlookConfig,
  outlookConfig,
  encryptCache,
  decryptCache,
} from "./outlook-security";
import {
  calendarInput,
  graphEventBody,
  syncDecision,
  CALENDAR_ZONE,
  safeOutlookLink,
  type CalendarEntry,
} from "./calendar";
import type { CalendarEvent } from "@prisma/client";
import type { User } from "./types";
const oauthCookie = "navigator_outlook_state";
export { oauthCookie };
function client() {
  const c = requireOutlookConfig();
  return new ConfidentialClientApplication({
    auth: {
      clientId: c.clientId,
      authority: `https://login.microsoftonline.com/${c.tenantId}`,
      clientSecret: c.clientSecret,
    },
    system: {
      loggerOptions: { piiLoggingEnabled: false, loggerCallback: () => {} },
    },
  });
}
export async function outlookUser(request: Request, enabled = true) {
  if (freePreviewEnabled())
    throw new ApiError(
      403,
      "Outlook is unavailable on this public demonstration.",
    );
  requirePrivateWorkspace();
  const user = await requireUser(request);
  if (user.role === "VIEWER")
    throw new ApiError(
      403,
      "Calendar connections require an employee editing account.",
    );
  if (enabled) requireOutlookConfig();
  return user;
}
// This deployment uses one Node process and SQLite. Serialize a user's cache and linked-event writes.
const locks = new Map<string, Promise<unknown>>();
export async function outlookLock<T>(
  id: string,
  work: () => Promise<T>,
): Promise<T> {
  const previous = locks.get(id) || Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  locks.set(id, current);
  try {
    return await current;
  } finally {
    if (locks.get(id) === current) locks.delete(id);
  }
}
export async function beginOutlook(user: User) {
  const c = requireOutlookConfig(),
    app = client(),
    pkce = await new CryptoProvider().generatePkceCodes(),
    state = randomBytes(32).toString("hex"),
    nonce = randomBytes(32).toString("hex");
  await db.outlookAuthState.deleteMany({
    where: { OR: [{ userId: user.id }, { expiresAt: { lt: new Date() } }] },
  });
  await db.outlookAuthState.create({
    data: {
      id: tokenHash(state),
      userId: user.id,
      expiresAt: new Date(Date.now() + 600000),
      verifierCipher: encryptCache(
        JSON.stringify({ verifier: pkce.verifier, nonce }),
        user.id,
        c.key,
      ),
    },
  });
  const url = await app.getAuthCodeUrl({
    scopes: c.scopes,
    redirectUri: c.redirectUri,
    state,
    nonce,
    codeChallenge: pkce.challenge,
    codeChallengeMethod: "S256",
    loginHint: user.email,
    prompt: "select_account",
  });
  return { url, state };
}
export async function finishOutlook(
  user: User,
  state: string,
  cookie: string,
  code: string,
) {
  const c = requireOutlookConfig();
  if (
    !/^[a-f0-9]{64}$/.test(state) ||
    !/^[a-f0-9]{64}$/.test(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie)) ||
    !code ||
    code.length > 8000
  )
    throw new ApiError(
      400,
      "Outlook sign-in expired or could not be validated. Try again.",
    );
  const saved = await db.outlookAuthState.findUnique({
    where: { id: tokenHash(state) },
  });
  if (!saved || saved.userId !== user.id || saved.expiresAt < new Date())
    throw new ApiError(400, "Outlook sign-in expired. Try again.");
  const consumed = await db.outlookAuthState.deleteMany({
    where: { id: saved.id, userId: user.id },
  });
  if (consumed.count !== 1)
    throw new ApiError(400, "Outlook sign-in was already used. Try again.");
  try {
    const proof = JSON.parse(
        decryptCache(saved.verifierCipher, user.id, c.key),
      ),
      app = client();
    const result = await app.acquireTokenByCode({
      code,
      scopes: c.scopes,
      redirectUri: c.redirectUri,
      codeVerifier: proof.verifier,
    });
    const claims = result.idTokenClaims as Record<string, unknown>;
    if (
      !result.account ||
      result.tenantId.toLowerCase() !== c.tenantId.toLowerCase() ||
      claims.nonce !== proof.nonce ||
      result.account.username.toLowerCase() !== user.email.toLowerCase()
    )
      throw new Error("Account mismatch");
    // Only record a connection after an authorized Graph calendar request succeeds.
    await graph(
      result.accessToken,
      "/me/calendars?$select=id,name,canEdit,owner&$top=100",
    );
    await db.outlookConnection.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        tenantId: result.tenantId,
        accountId: result.account.homeAccountId,
        email: result.account.username,
        cacheCipher: encryptCache(
          app.getTokenCache().serialize(),
          user.id,
          c.key,
        ),
      },
      update: {
        tenantId: result.tenantId,
        accountId: result.account.homeAccountId,
        email: result.account.username,
        cacheCipher: encryptCache(
          app.getTokenCache().serialize(),
          user.id,
          c.key,
        ),
      },
    });
  } catch {
    throw new ApiError(
      400,
      "Microsoft sign-in could not be completed. Use the authorized account matching your employee email, or ask IT to check access.",
    );
  }
}
export async function outlookToken(user: User) {
  const c = requireOutlookConfig(),
    saved = await db.outlookConnection.findUnique({
      where: { userId: user.id },
    });
  if (
    !saved ||
    saved.tenantId.toLowerCase() !== c.tenantId.toLowerCase() ||
    saved.email.toLowerCase() !== user.email.toLowerCase()
  )
    throw new ApiError(409, "Connect your authorized Outlook account first.");
  try {
    const app = client();
    app
      .getTokenCache()
      .deserialize(decryptCache(saved.cacheCipher, user.id, c.key));
    const account = await app
      .getTokenCache()
      .getAccountByHomeId(saved.accountId);
    if (!account) throw new Error("Account unavailable");
    const result = await app.acquireTokenSilent({ account, scopes: c.scopes });
    await db.outlookConnection.update({
      where: { userId: user.id },
      data: {
        cacheCipher: encryptCache(
          app.getTokenCache().serialize(),
          user.id,
          c.key,
        ),
      },
    });
    return result.accessToken;
  } catch {
    throw new ApiError(
      401,
      "Outlook authorization needs renewal. Connect Outlook again.",
    );
  }
}
type GraphEvent = {
  id: string;
  subject: string;
  start: {
    dateTime: string;
    timeZone: string;
  };
  end: {
    dateTime: string;
    timeZone: string;
  };
  isAllDay: boolean;
  location?: {
    displayName?: string;
  };
  body?: {
    content?: string;
    contentType?: string;
  };
  webLink?: string;
  changeKey: string;
  "@odata.etag"?: string;
  isCancelled?: boolean;
};
export async function graph(
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
  etag?: string,
  transport: typeof fetch = fetch,
): Promise<any> {
  if (!path.startsWith("/me/") || path.includes("\\") || path.includes(".."))
    throw new ApiError(400, "Invalid calendar request.");
  let response: Response;
  try {
    response = await transport(`https://graph.microsoft.com/v1.0${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Prefer: `outlook.timezone="${CALENDAR_ZONE}", outlook.body-content-type="text"`,
        ...(etag ? { "If-Match": etag } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new ApiError(
      502,
      "Outlook did not respond. Your records are retained; try again.",
    );
  }
  if (!response.ok) {
    const status = response.status;
    throw new ApiError(
      status === 404
        ? 404
        : status === 409 || status === 412
          ? 409
          : status === 401
            ? 401
            : status === 403
              ? 403
              : 502,
      status === 404
        ? "The Outlook event or calendar is unavailable."
        : status === 409 || status === 412
          ? "Outlook changed during sync. Refresh and review the event before retrying."
          : status === 401
            ? "Reconnect Outlook to renew authorization."
            : status === 403
              ? "Microsoft denied calendar access. Ask IT to check delegated permissions and sharing."
              : status === 429
                ? "Outlook is busy. Wait before trying again."
                : "Outlook could not complete the request. Your records are retained.",
    );
  }
  if (response.status === 204) return null;
  return response.json();
}
export async function calendars(user: User, token: string) {
  const c = requireOutlookConfig(),
    response = await graph(
      token,
      "/me/calendars?$select=id,name,canEdit,owner&$top=100",
    );
  // No arbitrary mailbox URLs; shared calendar IDs must also be explicitly approved by IT.
  return (
    response.value as {
      id: string;
      name: string;
      canEdit: boolean;
      owner?: {
        address?: string;
      };
    }[]
  )
    .filter(
      (item) =>
        item.canEdit &&
        (item.owner?.address?.toLowerCase() === user.email.toLowerCase() ||
          c.sharedIds.includes(item.id)),
    )
    .map(({ id, name }) => ({ id, name }));
}
async function allowedCalendar(user: User, token: string, id: string) {
  if (!(await calendars(user, token)).some((c) => c.id === id))
    throw new ApiError(403, "Select an authorized, editable Outlook calendar.");
  return `/me/calendars/${encodeURIComponent(id)}`;
}
const fingerprint = (
  event: Pick<
    CalendarEntry,
    "subject" | "startLocal" | "endLocal" | "allDay" | "location" | "notes"
  >,
) =>
  createHash("sha256")
    .update(JSON.stringify(graphEventBody(event)))
    .digest("hex");
function remoteFields(event: GraphEvent) {
  if (
    event.start.timeZone !== CALENDAR_ZONE ||
    event.end.timeZone !== CALENDAR_ZONE
  )
    throw new ApiError(
      409,
      "This event uses an unsupported time zone. Review it in Outlook.",
    );
  if (event.body?.contentType?.toLowerCase() === "html")
    throw new ApiError(
      409,
      "Review this event's formatted notes in Outlook before linking it.",
    );
  return {
    subject: event.subject,
    startLocal: event.start.dateTime.slice(0, 16),
    endLocal: event.end.dateTime.slice(0, 16),
    allDay: event.isAllDay,
    location: event.location?.displayName || "",
    notes: event.body?.content || "",
  };
}
function publicEvent(event: CalendarEvent): CalendarEntry {
  return {
    id: event.id,
    subject: event.subject,
    startLocal: event.startLocal,
    endLocal: event.endLocal,
    allDay: event.allDay,
    kind: event.kind,
    location: event.location,
    notes: event.notes,
    sourceType: event.sourceType,
    sourceId: event.sourceId,
    syncStatus: event.syncStatus,
    webLink: safeOutlookLink(event.webLink),
  };
}
export async function listEvents(
  user: User,
  calendarId: string,
  from: string,
  to: string,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
    !(
      new Date(`${to}T00:00Z`).getTime() > new Date(`${from}T00:00Z`).getTime()
    ) ||
    new Date(`${to}T00:00Z`).getTime() - new Date(`${from}T00:00Z`).getTime() >
      62 * 86400000
  )
    throw new ApiError(400, "Choose a calendar range of at most 62 days.");
  const token = await outlookToken(user),
    path = await allowedCalendar(user, token, calendarId);
  // Pad UTC bounds to include every Pacific civil date, including DST transitions.
  const params = new URLSearchParams({
    startDateTime: `${from}T00:00:00-08:00`,
    endDateTime: `${to}T23:59:59-07:00`,
    $top: "200",
    $select:
      "id,subject,start,end,isAllDay,location,webLink,changeKey,isCancelled",
  });
  const remote = await graph(token, `${path}/calendarView?${params}`),
    local = await db.calendarEvent.findMany({
      where: { userId: user.id, calendarId },
    });
  const linked = new Set(local.map((item) => item.outlookEventId));
  return {
    events: [
      ...local.map(publicEvent),
      ...remote.value
        .filter(
          (event: GraphEvent) => !linked.has(event.id) && !event.isCancelled,
        )
        .map((event: GraphEvent) => ({
          id: `outlook:${event.id}`,
          subject: event.subject,
          startLocal: event.start.dateTime.slice(0, 16),
          endLocal: event.end.dateTime.slice(0, 16),
          allDay: event.isAllDay,
          kind: "Outlook event",
          location: event.location?.displayName || "",
          notes: "",
          sourceType: "outlook",
          sourceId: "",
          syncStatus: "Outlook · read only here",
          webLink: safeOutlookLink(event.webLink),
        })),
    ],
    truncated: !!remote["@odata.nextLink"],
  };
}
export type OutlookIO = {
  authorize: (
    user: User,
    calendarId: string,
  ) => Promise<{
    token: string;
    path: string;
  }>;
  request: typeof graph;
};
const liveIO: OutlookIO = {
  authorize: async (user, calendarId) => {
    const token = await outlookToken(user);
    return { token, path: await allowedCalendar(user, token, calendarId) };
  },
  request: graph,
};
export async function saveEvent(
  user: User,
  body: Record<string, unknown>,
  io: OutlookIO = liveIO,
) {
  let fields;
  try {
    fields = calendarInput(body);
  } catch (e) {
    throw new ApiError(400, (e as Error).message);
  }
  const calendarId = typeof body.calendarId === "string" ? body.calendarId : "",
    { token, path } = await io.authorize(user, calendarId);
  const sourceType =
      body.sourceType === "task"
        ? "task"
        : body.sourceType === "policy"
          ? "policy"
          : "manual",
    sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
  if (sourceType === "task") {
    const task = await db.task.findUnique({
      where: { id: sourceId },
      include: { policy: true },
    });
    if (
      !task ||
      task.policy?.archived ||
      task.policy?.sample ||
      task.dateType !== "Staff target"
    )
      throw new ApiError(
        400,
        "Select an active staff-target task. Verified statutory dates cannot be changed through Outlook.",
      );
  }
  if (sourceType === "policy") {
    const policy = await db.policy.findUnique({ where: { id: sourceId } });
    if (
      !policy ||
      policy.archived ||
      policy.sample ||
      policy.verification !== "Verified" ||
      !policy.deadline ||
      policy.deadline.toISOString().slice(0, 10) !==
        fields.startLocal.slice(0, 10)
    )
      throw new ApiError(
        400,
        "A policy deadline must match its reviewer-verified source date.",
      );
  }
  const manualId =
    typeof body.clientId === "string" &&
    /^[a-zA-Z0-9-]{8,100}$/.test(body.clientId)
      ? body.clientId
      : "";
  if (sourceType === "manual" && !body.id && !manualId)
    throw new ApiError(400, "An event retry identifier is required.");
  let existing = body.id
    ? await db.calendarEvent.findFirst({
        where: { id: String(body.id), userId: user.id, calendarId },
      })
    : await db.calendarEvent.findUnique({
        where: {
          userId_calendarId_sourceKey: {
            userId: user.id,
            calendarId,
            sourceKey: `${sourceType}:${sourceType === "manual" ? manualId : sourceId}`,
          },
        },
      });
  if (body.id && !existing) throw new ApiError(404, "Linked event not found.");
  if (
    existing &&
    (existing.sourceType !== sourceType || existing.sourceId !== sourceId)
  )
    throw new ApiError(400, "An event's source link cannot be changed.");
  if (
    existing &&
    !existing.outlookEventId &&
    fingerprint(existing) !== fingerprint(fields)
  )
    throw new ApiError(
      409,
      "An earlier create attempt is pending. Retry its original details before making changes.",
    );
  // Store the transaction ID before Graph, so a retry after a lost response reuses it.
  let row =
    existing ||
    (await db.calendarEvent.create({
      data: {
        ...fields,
        userId: user.id,
        calendarId,
        sourceType,
        sourceId,
        sourceKey: `${sourceType}:${sourceType === "manual" ? manualId : sourceId}`,
        transactionId: randomUUID(),
      },
    }));
  if (existing && !body.id && existing.outlookEventId)
    return publicEvent(existing);
  if (row.outlookEventId) {
    const remote: GraphEvent = await io.request(
      token,
      `${path}/events/${encodeURIComponent(row.outlookEventId)}`,
    );
    if (remote.changeKey !== row.changeKey)
      throw new ApiError(
        409,
        "This event changed in Outlook. Sync and review it before editing.",
      );
    await db.calendarEvent.update({
      where: { id: row.id },
      data: { ...fields, syncStatus: "Pending sync" },
    });
    const updated: GraphEvent = await io.request(
      token,
      `${path}/events/${encodeURIComponent(row.outlookEventId)}`,
      "PATCH",
      graphEventBody(fields),
      remote["@odata.etag"],
    );
    row = await db.calendarEvent.update({
      where: { id: row.id },
      data: {
        ...fields,
        changeKey: updated.changeKey,
        syncedFingerprint: fingerprint(fields),
        syncStatus: "Synced",
        webLink: safeOutlookLink(updated.webLink),
        lastSyncedAt: new Date(),
      },
    });
  } else {
    const remote: GraphEvent = await io.request(
      token,
      `${path}/events`,
      "POST",
      { ...graphEventBody(fields), transactionId: row.transactionId },
    );
    row = await db.calendarEvent.update({
      where: { id: row.id },
      data: {
        ...fields,
        outlookEventId: remote.id,
        changeKey: remote.changeKey,
        syncedFingerprint: fingerprint(fields),
        syncStatus: "Synced",
        webLink: safeOutlookLink(remote.webLink),
        lastSyncedAt: new Date(),
      },
    });
  }
  if (sourceType === "task")
    await db.task.updateMany({
      where: { id: sourceId, dateType: "Staff target" },
      data: { dueDate: new Date(`${row.startLocal.slice(0, 10)}T00:00Z`) },
    });
  return publicEvent(row);
}
export async function syncEvents(
  user: User,
  calendarId: string,
  io: OutlookIO = liveIO,
) {
  const { token, path } = await io.authorize(user, calendarId),
    rows = await db.calendarEvent.findMany({
      where: { userId: user.id, calendarId, outlookEventId: { not: null } },
      take: 101,
    });
  if (rows.length > 100)
    throw new ApiError(
      400,
      "This calendar has more than 100 linked events. Ask IT to configure a larger sync job.",
    );
  let conflicts = 0;
  for (const row of rows) {
    try {
      const remote: GraphEvent = await io.request(
        token,
        `${path}/events/${encodeURIComponent(row.outlookEventId!)}`,
      );
      if (remote.isCancelled) {
        await db.calendarEvent.update({
          where: { id: row.id },
          data: { syncStatus: "Cancelled in Outlook" },
        });
        continue;
      }
      let local = {
        subject: row.subject,
        startLocal: row.startLocal,
        endLocal: row.endLocal,
        allDay: row.allDay,
        location: row.location,
        notes: row.notes,
      };
      if (row.sourceType === "task") {
        const task = await db.task.findUnique({ where: { id: row.sourceId } });
        if (!task || !task.dueDate || task.dateType !== "Staff target")
          throw new ApiError(409, "Linked task needs review.");
        if (
          task.dueDate &&
          task.dueDate.toISOString().slice(0, 10) !==
            row.startLocal.slice(0, 10)
        ) {
          local = {
            ...local,
            startLocal: `${task.dueDate.toISOString().slice(0, 10)}${row.startLocal.slice(10)}`,
            endLocal: `${task.dueDate.toISOString().slice(0, 10)}${row.endLocal.slice(10)}`,
          };
          const span =
            new Date(`${row.endLocal}Z`).getTime() -
            new Date(`${row.startLocal}Z`).getTime();
          local.endLocal = new Date(
            new Date(`${local.startLocal}Z`).getTime() + span,
          )
            .toISOString()
            .slice(0, 16);
        }
      }
      if (row.sourceType === "policy") {
        const policy = await db.policy.findUnique({
          where: { id: row.sourceId },
        });
        if (
          !policy ||
          policy.verification !== "Verified" ||
          policy.deadline?.toISOString().slice(0, 10) !==
            row.startLocal.slice(0, 10)
        )
          throw new ApiError(409, "Policy date needs renewed review.");
      }
      const decision = syncDecision(
        fingerprint(local) !== row.syncedFingerprint,
        remote.changeKey !== row.changeKey,
      );
      if (decision === "conflict")
        throw new ApiError(409, "Both sides changed.");
      if (decision === "pull") {
        const fields = remoteFields(remote);
        try {
          calendarInput({ ...fields, kind: row.kind });
        } catch {
          throw new ApiError(
            409,
            "The Outlook event needs date or notes review.",
          );
        }
        if (
          row.sourceType === "policy" &&
          fields.startLocal.slice(0, 10) !== row.startLocal.slice(0, 10)
        )
          throw new ApiError(
            409,
            "Outlook cannot change a verified policy deadline.",
          );
        await db.$transaction(async (tx) => {
          await tx.calendarEvent.update({
            where: { id: row.id },
            data: {
              ...fields,
              changeKey: remote.changeKey,
              syncedFingerprint: fingerprint(fields),
              syncStatus: "Synced",
              webLink: safeOutlookLink(remote.webLink),
              lastSyncedAt: new Date(),
            },
          });
          if (row.sourceType === "task")
            await tx.task.updateMany({
              where: { id: row.sourceId, dateType: "Staff target" },
              data: {
                dueDate: new Date(`${fields.startLocal.slice(0, 10)}T00:00Z`),
              },
            });
        });
      } else if (decision === "push") {
        try {
          calendarInput({ ...local, kind: row.kind });
        } catch {
          throw new ApiError(
            409,
            "The staff target falls outside supported Pacific event times.",
          );
        }
        const updated: GraphEvent = await io.request(
          token,
          `${path}/events/${encodeURIComponent(row.outlookEventId!)}`,
          "PATCH",
          graphEventBody(local),
          remote["@odata.etag"],
        );
        await db.calendarEvent.update({
          where: { id: row.id },
          data: {
            ...local,
            changeKey: updated.changeKey,
            syncedFingerprint: fingerprint(local),
            syncStatus: "Synced",
            lastSyncedAt: new Date(),
          },
        });
      } else
        await db.calendarEvent.update({
          where: { id: row.id },
          data: { syncStatus: "Synced", lastSyncedAt: new Date() },
        });
    } catch (e) {
      if (e instanceof ApiError && [404, 409].includes(e.status)) {
        conflicts++;
        await db.calendarEvent.update({
          where: { id: row.id },
          data: {
            syncStatus:
              e.status === 404
                ? "Deleted or unavailable in Outlook"
                : "Conflict · review in Outlook",
          },
        });
      } else throw e;
    }
  }
  return {
    message: conflicts
      ? `Sync finished with ${conflicts} event(s) needing review. No conflicting dates were overwritten.`
      : "Linked events synchronized.",
    conflicts,
  };
}
export async function outlookStatus(user: User) {
  const config = outlookConfig();
  if (!config)
    return {
      enabled: false,
      connected: false,
      message: "Setup required · Outlook disabled",
    };
  const saved = await db.outlookConnection.findUnique({
    where: { userId: user.id },
    select: { email: true },
  });
  if (!saved)
    return {
      enabled: true,
      connected: false,
      message: "Outlook not connected",
    };
  const token = await outlookToken(user);
  return {
    enabled: true,
    connected: true,
    email: saved.email,
    calendars: await calendars(user, token),
    message: "Outlook connected · Sync is manual",
  };
}
