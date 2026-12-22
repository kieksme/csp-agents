import type { Reporter } from "./auth.js";
import type { Category, Urgency } from "./shared.js";

/**
 * Server-side logic for `submit-it-issue`, kept free of MCP/Skybridge imports
 * so it can be unit-tested with a mocked `fetch`.
 *
 * Safeguards (no auth on the app itself, so the webhook must be protected):
 * - sliding-window rate limit (in-memory, per process)
 * - idempotency: a `submissionId` that already succeeded is not sent again;
 *   the id is also forwarded as `Idempotency-Key` header + `id` payload field
 *   so the receiver can de-duplicate as well
 * - one retry on network errors / 5xx (safe because of the idempotency key);
 *   timeouts are NOT retried, the first attempt may still have arrived
 * - structured logs WITHOUT ticket content or reporter identity (no PII in logs)
 */

export type IssueInput = {
  submissionId: string;
  category: Category;
  categoryDetail?: string;
  subject: string;
  urgency: Urgency;
  description: string;
  contact?: string;
  /** Aus dem verifizierten OAuth-Token, nicht aus Nutzereingaben. */
  reporter?: Reporter;
};

export type SubmitResult = {
  success: boolean;
  status: number | null;
  duplicate?: boolean;
  message: string;
};

export type SubmitDeps = {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: (entry: Record<string, unknown>) => void;
};

export const SUBMIT_TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 2;
const RATE_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT = 10;
const SEEN_TTL_MS = 60 * 60_000;
const SEEN_MAX = 1000;

const sentAt = new Map<string, number>(); // submissionId -> timestamp (succeeded)
let attempts: number[] = []; // timestamps of recent submissions (rate limit)

/** Test helper: reset process-wide state. */
export function resetSubmitState(): void {
  sentAt.clear();
  attempts = [];
}

export function getWebhookUrl(env: NodeJS.ProcessEnv = process.env): URL | null {
  const raw = env.ISSUE_WEBHOOK_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function rateLimit(env: NodeJS.ProcessEnv): number {
  const parsed = Number.parseInt(env.ISSUE_RATE_LIMIT_PER_MINUTE ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RATE_LIMIT;
}

function fail(
  status: number | null,
  message: string,
  log: NonNullable<SubmitDeps["log"]>,
  id: string,
  reason: string,
): SubmitResult {
  log({ event: "it-issue.failed", id, reason, status });
  return { success: false, status, message };
}

export async function submitIssue(input: IssueInput, deps: SubmitDeps = {}): Promise<SubmitResult> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((entry) => console.info(JSON.stringify(entry)));
  const id = input.submissionId;

  const url = getWebhookUrl(env);
  if (!url) {
    return fail(
      null,
      "Kein gültiger Endpunkt konfiguriert (ISSUE_WEBHOOK_URL).",
      log,
      id,
      "no-endpoint",
    );
  }

  const t = now();

  // Idempotency: already delivered -> report success, do not POST again.
  for (const [key, ts] of sentAt) {
    if (t - ts > SEEN_TTL_MS) sentAt.delete(key);
  }
  if (sentAt.has(id)) {
    log({ event: "it-issue.duplicate", id });
    return {
      success: true,
      status: null,
      duplicate: true,
      message: "Diese Meldung wurde bereits gesendet.",
    };
  }

  // Rate limit (sliding window).
  attempts = attempts.filter((ts) => t - ts < RATE_WINDOW_MS);
  if (attempts.length >= rateLimit(env)) {
    return fail(
      null,
      "Zu viele Meldungen in kurzer Zeit. Bitte in einer Minute erneut versuchen.",
      log,
      id,
      "rate-limited",
    );
  }
  attempts.push(t);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Idempotency-Key": id,
  };
  const token = env.ISSUE_WEBHOOK_AUTH_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  const { submissionId: _omit, ...fields } = input;
  const body = JSON.stringify({
    id,
    ...fields,
    submittedAt: new Date(t).toISOString(),
    source: "chatgpt-mcp-app",
  });

  let lastStatus: number | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await doFetch(url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      });
      lastStatus = response.status;

      if (response.ok) {
        sentAt.set(id, t);
        if (sentAt.size > SEEN_MAX) {
          const oldest = sentAt.keys().next().value;
          if (oldest !== undefined) sentAt.delete(oldest);
        }
        log({ event: "it-issue.sent", id, status: response.status, attempt });
        return {
          success: true,
          status: response.status,
          message: "IT-Meldung gesendet.",
        };
      }

      // 5xx may be transient -> retry; 4xx is final.
      if (response.status >= 500 && attempt < MAX_ATTEMPTS) continue;
      return fail(
        response.status,
        `Der Endpunkt hat mit HTTP ${response.status} geantwortet.`,
        log,
        id,
        "http-error",
      );
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        return fail(null, "Zeitüberschreitung beim Senden.", log, id, "timeout");
      }
      if (attempt < MAX_ATTEMPTS) continue;
      return fail(lastStatus, "Der Endpunkt ist nicht erreichbar.", log, id, "network");
    }
  }

  // Unreachable, keeps the compiler happy.
  return fail(lastStatus, "Unbekannter Fehler.", log, id, "unknown");
}
