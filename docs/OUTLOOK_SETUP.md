# Outlook Calendar setup — disabled pending authorization

The public free Render demonstration never connects to Microsoft, even if credentials are accidentally configured. Its Month/Week/Day calendar uses existing browser tasks and demo events saved in the same IndexedDB workspace. “Connect Outlook” explains setup; it does not report a connection. There is no additional paid service enabled by this change.

The private employee workspace contains the Microsoft Graph integration. Authorization, actual mailbox permissions and live synchronization have **not been tested with Microsoft**. The owner has no City-IT-approved Entra registration or authorized test account yet. Mock Graph tests cannot validate those external requirements.

## IT setup on a private staging workspace

1. Provision the existing authenticated employee workspace with HTTPS, restricted access and durable SQLite storage/backups. The public free demo is unsuitable for employee calendar records. No paid deployment or storage has been selected. Review `EMPLOYEE_WORKSPACE.md` for hosting requirements before choosing infrastructure.
2. With IT approval, register a **single-tenant Web application** in the authorized Microsoft Entra tenant. Use an authorized **non-City test mailbox first**. Require assignment to the application as appropriate. The connected Microsoft username must match the active employee account email in this application; personal accounts and tenant/account mismatches are rejected.
3. Register this exact Web redirect URI: `https://YOUR-PRIVATE-HOST/api/outlook/callback`. Set `APP_URL=https://YOUR-PRIVATE-HOST` with no path/query. The public `bakersfield-housing-policy-navigator.onrender.com` service must remain in demo mode.
4. Add only delegated Microsoft Graph `Calendars.ReadWrite`. MSAL requests the standard identity/refresh scopes for the authorization-code flow. Do not add application-wide calendar permissions. Obtain the consent required by the tenant's policy.
5. Configure server-side secrets: `OUTLOOK_TENANT_ID` (tenant GUID), `OUTLOOK_CLIENT_ID` (application GUID), `OUTLOOK_CLIENT_SECRET` (secret value, not ID), and `OUTLOOK_TOKEN_ENCRYPTION_KEY` (32 cryptographically random bytes encoded as base64). Generate the key using the IT secret manager or `openssl rand -base64 32` in a private terminal; never paste it into chat, source control or browser JavaScript. Back up the encryption key separately under IT controls; changing it requires reconnecting accounts.
6. Leave `OUTLOOK_ENABLED=false` and `OUTLOOK_IT_APPROVED=false` until IT permits testing in that private staging environment. Then set both to `true`. All public/demo flags must be false. The server rejects plain HTTP even on localhost for real Outlook authorization. The free public launcher forcibly disables Outlook and removes its credentials from the child process.
7. Run additive database migrations with a backup (`pnpm db:migrate`), generate Prisma, build, and start the private workspace. Migration 003 adds classification fields and calendar tables; it does not replace policies, tasks or source versions. Test migration/restore using copies first.
8. Sign in as an authorized editing employee, go to Tasks/Calendar, click **Connect Outlook**, and approve delegated access using the authorized test mailbox. A connection is saved only after token validation, tenant/email checks and a successful Graph calendar request. Tokens stay encrypted in the server database; the browser receives only connection state and permitted calendar data.

## Optional shared calendars

Keep `OUTLOOK_SHARED_CALENDARS=false` by default. If IT explicitly approves shared-calendar access, add delegated `Calendars.ReadWrite.Shared`, consent as required, set `OUTLOOK_SHARED_CALENDARS=true`, and place the exact approved calendar IDs in comma-separated `OUTLOOK_ALLOWED_SHARED_CALENDARS`. The mailbox must already have the necessary sharing rights. Only calendars returned by Graph with edit access and matching the employee owner or the IT allowlist can be selected. Arbitrary mailbox IDs/URLs are not accepted. Test sharing grants and revocation separately; this has not been externally verified. Duplicate protection is scoped to the employee/calendar/source link, not coordinated across different employees sharing a mailbox.

## Behavior and limits

- Month/Week/Day, Today, Add Event, manual **Sync Now**, connection status, upcoming staff targets and **Open in Outlook** are supported. Calendar fetches follow the visible date range (maximum 62 days). A warning appears if Outlook returns more than the first 200 events; open Outlook for the complete calendar. At most 100 linked events sync per request.
- This is **manual synchronization**, not a background subscription/webhook. A user must click Sync Now to pull linked Outlook changes or push staff task date changes. It runs only during an active authorized employee session. Real-time push requires additional approved infrastructure and testing.
- Events use Pacific civil times, including daylight-saving transitions. All-day end dates are exclusive. Spring-forward nonexistent times are rejected. The repeated fall-back hour uses Microsoft's time-zone interpretation; choose an unambiguous time for critical appointments.
- Events may link to staff-target tasks, scheduled reviews, meetings or reviewer-verified policy deadlines. Policy dates are never inferred from free text. Outlook cannot change an official verified deadline; such a change becomes a conflict for human review. Browser demo dates remain staff targets.
- Per-employee, per-calendar source keys and persisted Graph `transactionId` prevent duplicate create retries and repeated linked-task additions. A newly entered standalone event is intentionally a new event. After an uncertain create response, retry the original details before editing. No attendees are sent, so this interface does not send invitations.
- Remote changes are pulled into linked event records; linked staff task dates also update. Local staff task date changes are pushed on Sync Now. Changes on both sides produce a conflict instead of overwriting either side. A deleted or cancelled remote event is flagged and is not recreated. Removing a staff target or changing date verification requires review.
- Resolve conflicts by comparing the website task and the event opened in Outlook. Restore one side to the last agreed value before syncing, or ask IT to inspect the retained linked record; there is no automatic conflict override. Private event editing checks the remote version before updating.
- Disconnect deletes the encrypted connection cache and pending sign-in state. It retains local event links and leaves Outlook events untouched. Revoking consent in Microsoft may also be needed. Employee deactivation blocks subsequent access; apply IT retention/deletion policy to retained encrypted records and backups.
- SQLite and per-user process locks assume **one application process**. Before running multiple replicas, implement shared locking and centralized encrypted token-cache persistence. Do not expose this staging integration as production-ready before the external checklist below passes.

## Required external acceptance tests (pending)

Using the approved non-City mailbox, verify successful sign-in; cancel/deny consent; expired/replayed state; account/tenant mismatch; expired/revoked refresh token; denied calendar permissions; permitted/denied/revoked shared calendars; event read/create/update; repeated-create and lost-response retries; website→Outlook task-date change; Outlook→website event/task-date change; simultaneous changes; deleted/cancelled events; verified policy date protection; Pacific DST and all-day boundaries; reconnect without duplicates; disconnect; two employees' data isolation; and throttling/network failures. Confirm no secrets enter client bundles, browser storage, logs or screenshots.

Automated tests cover configuration gates, authenticated/public endpoint restrictions, encryption integrity and employee binding, civil-date validation, range generation, source filtering, mocked Graph failures, retry IDs, duplicate linked-task prevention, ownership, two-way linked-task date sync, conflicts and remote deletion. They do not establish that a real Microsoft connection works.

## Microsoft references

- [Authorization code flow and PKCE](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)
- [MSAL Node token acquisition](https://learn.microsoft.com/en-us/entra/msal/javascript/node/acquire-token-requests)
- [MSAL token caching](https://learn.microsoft.com/en-us/entra/msal/msal-acquire-cache-tokens)
- [Graph event resource and transactionId](https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0)
- [Create events and delegated permissions](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0)
- [Shared and delegated calendar access](https://learn.microsoft.com/en-us/graph/outlook-get-shared-events-calendars)
