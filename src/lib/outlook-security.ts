import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ApiError } from "./api";
export function outlookConfig(
  env: Record<string, string | undefined> = process.env,
) {
  const disabled =
    env.FREE_PUBLIC_PREVIEW === "true" ||
    env.PUBLIC_DEMO === "true" ||
    env.NEXT_PUBLIC_SHARED_DEMO === "true" ||
    env.DEMO_MODE === "true";
  if (
    disabled ||
    env.OUTLOOK_ENABLED !== "true" ||
    env.OUTLOOK_IT_APPROVED !== "true"
  )
    return null;
  const guid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let origin: URL;
  try {
    origin = new URL(env.APP_URL || "");
  } catch {
    return null;
  }
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    !guid.test(env.OUTLOOK_TENANT_ID || "") ||
    !guid.test(env.OUTLOOK_CLIENT_ID || "") ||
    !env.OUTLOOK_CLIENT_SECRET ||
    !/^[A-Za-z0-9+/]{43}=$/.test(env.OUTLOOK_TOKEN_ENCRYPTION_KEY || "")
  )
    return null;
  return {
    tenantId: env.OUTLOOK_TENANT_ID!,
    clientId: env.OUTLOOK_CLIENT_ID!,
    clientSecret: env.OUTLOOK_CLIENT_SECRET!,
    key: env.OUTLOOK_TOKEN_ENCRYPTION_KEY!,
    redirectUri: `${origin.origin}/api/outlook/callback`,
    scopes: [
      "https://graph.microsoft.com/Calendars.ReadWrite",
      ...(env.OUTLOOK_SHARED_CALENDARS === "true"
        ? ["https://graph.microsoft.com/Calendars.ReadWrite.Shared"]
        : []),
    ],
    sharedIds:
      env.OUTLOOK_SHARED_CALENDARS === "true"
        ? (env.OUTLOOK_ALLOWED_SHARED_CALENDARS || "")
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
        : [],
  };
}
export function requireOutlookConfig() {
  const config = outlookConfig();
  if (!config)
    throw new ApiError(
      503,
      "Outlook is disabled. A private workspace, City IT approval and Microsoft setup are required.",
    );
  return config;
}
export function encryptCache(value: string, userId: string, key: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  cipher.setAAD(Buffer.from(userId));
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((part) => part.toString("base64url"))
    .join(".");
}
export function decryptCache(value: string, userId: string, key: string) {
  const [iv, tag, data] = value
    .split(".")
    .map((part) => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key, "base64"),
    iv,
  );
  cipher.setAAD(Buffer.from(userId));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}
