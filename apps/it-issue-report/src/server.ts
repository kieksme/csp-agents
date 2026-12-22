import { requireBearerAuth, Skybridge } from "skybridge/server";
import { z } from "zod";
import { authMode, buildOAuth, reporterFrom, staticTokenVerifier } from "./auth.js";
import { CATEGORIES, LIMITS, URGENCIES } from "./shared.js";
import { getWebhookUrl, submitIssue } from "./submit.js";

/**
 * Configuration (environment variables):
 * - ISSUE_WEBHOOK_URL            Target of the POST request (http/https). Required to submit.
 * - ISSUE_WEBHOOK_AUTH_TOKEN     Optional, sent as `Authorization: Bearer <token>`.
 * - ISSUE_RATE_LIMIT_PER_MINUTE  Optional, max. submissions per minute (default 10).
 * - WIDGET_DOMAIN                Origin the widget is served from in production.
 * - MCP_STATIC_TOKEN            Statischer Bearer-Token (mind. 32 Zeichen) fuer Server-zu-Server-
 *   Clients wie den CSP-Support-Chat. Nicht mit Entra kombinierbar (siehe ./auth.ts).
 * - ENTRA_TENANT_ID, ENTRA_CLIENT_ID  Entra-ID-OAuth fuer /mcp (siehe ./auth.ts).
 *   Optional. Ohne beides laeuft die App offen (ohne Login), siehe ./auth.ts.
 *
 * The POST runs server-side: the URL/token never reach the view, and no
 * CORS/CSP configuration is needed for the target. See ./submit.ts.
 */

// Prefill (report-it-issue): lenient, the LLM may only know parts of it.
const prefillFields = {
  category: z.enum(CATEGORIES).describe("Kategorie des Bedarfs."),
  categoryDetail: z
    .string()
    .max(LIMITS.categoryDetail)
    .describe('Details zur Kategorie als Stichwort, z. B. "Teams".'),
  subject: z.string().max(LIMITS.subject).describe("Betreff: Kurzbeschreibung des Problems."),
  urgency: z.enum(URGENCIES).describe("Dringlichkeit."),
  description: z
    .string()
    .max(LIMITS.description)
    .describe("Problembeschreibung: Was? Warum? Wer? Wann? Wo? Welche Auswirkung?"),
};

// Submit (submit-it-issue): strict, validated on the server.
const submitFields = {
  submissionId: z.uuid().describe("Client-generierte ID, macht das Absenden idempotent."),
  category: prefillFields.category,
  categoryDetail: z
    .string()
    .trim()
    .max(LIMITS.categoryDetail)
    .optional()
    .describe(prefillFields.categoryDetail.description ?? ""),
  subject: z.string().trim().min(1).max(LIMITS.subject),
  urgency: prefillFields.urgency,
  description: z.string().trim().min(1).max(LIMITS.description),
  contact: z
    .email()
    .max(LIMITS.contact)
    .optional()
    .describe("Optionale Kontakt-E-Mail der meldenden Person."),
};

/**
 * Gemeinsamer Handler fuer `submit-it-issue` (nur App) und `confirm-it-issue`
 * (Fallback ueber den Chat): gleiche Validierung, gleiche Idempotenz.
 */
const submitHandler = async (
  input: z.infer<z.ZodObject<typeof submitFields>>,
  extra?: { http?: { authInfo?: unknown } },
) => {
  // Absender aus dem verifizierten Token (nicht vom Nutzer faelschbar).
  const reporter = reporterFrom(
    extra?.http?.authInfo as { extra?: Record<string, unknown> } | undefined,
  );
  const result = await submitIssue({ ...input, reporter });
  return {
    structuredContent: {
      success: result.success,
      status: result.status,
      duplicate: result.duplicate ?? false,
    },
    content: [{ type: "text" as const, text: result.message }],
    isError: !result.success,
  };
};

const skybridge = new Skybridge({
  name: "it-issue-report",
  version: "0.3.0",
  // Jede Anfrage an /mcp braucht ein gueltiges Entra-Token (401 sonst).
  oauth: buildOAuth(),
  handler: (server) =>
    server
      .registerTool(
        {
          name: "report-it-issue",
          description:
            "Open the form 'Auftrag an die interne IT bei Thinkport' to report an IT problem or request. " +
            "Pre-fill every field you can infer from the conversation (category, subject, urgency, description); " +
            "omit fields you cannot infer. The user reviews the form and submits it themselves.",
          inputSchema: {
            category: prefillFields.category.optional(),
            categoryDetail: prefillFields.categoryDetail.optional(),
            subject: prefillFields.subject.optional(),
            urgency: prefillFields.urgency.optional(),
            description: prefillFields.description.optional(),
          },
          annotations: {
            title: "IT-Problem melden",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
          _meta: {
            "openai/toolInvocation/invoking": "Formular wird vorbereitet…",
            "openai/toolInvocation/invoked": "Formular bereit.",
          },
          view: {
            component: "report-it-issue",
            // Set WIDGET_DOMAIN to the URL your widget is served from in production.
            domain: process.env.WIDGET_DOMAIN?.trim() || "https://skybridge.tech",
            description: "Formular zur Meldung eines IT-Problems",
          },
          openai: { entrypoints: [{ type: "global" }] },
        },
        async () => ({
          // Prefill values arrive in the view as `input`; no need to echo them.
          structuredContent: { endpointConfigured: getWebhookUrl() !== null },
          content: [
            {
              type: "text",
              text: "Das Formular wird angezeigt. Der Nutzer prüft die vorbefüllten Felder und sendet es selbst ab.",
            },
          ],
          isError: false,
        }),
      )
      .registerTool(
        {
          name: "submit-it-issue",
          description:
            "Sends the IT issue form via POST to the configured endpoint. Called by the form view only.",
          inputSchema: submitFields,
          annotations: {
            title: "IT-Meldung absenden",
            readOnlyHint: false,
            destructiveHint: false,
            // Idempotent thanks to `submissionId`.
            idempotentHint: true,
            // Reaches an external system outside the user's account.
            openWorldHint: true,
          },
          _meta: {
            // App-only: hidden from the model so only the user can submit.
            ui: { visibility: ["app"] },
            "openai/widgetAccessible": true,
          },
        },
        submitHandler,
      )
      .registerTool(
        {
          name: "confirm-it-issue",
          description:
            "Fallback fuer Hosts, in denen das Formular nicht selbst absenden kann (Fehler 'IPC not available'). " +
            "Sends the IT issue via POST to the configured endpoint. " +
            "Call ONLY when the user explicitly asked to submit via the form's button 'Über den Chat absenden' " +
            "(their message contains the final ticket values and starts with 'Bitte sende diese IT-Meldung ab'). " +
            "Use exactly the values from that message, change nothing, never call it on your own initiative " +
            "and never to submit a ticket the user did not confirm.",
          inputSchema: submitFields,
          annotations: {
            title: "IT-Meldung per Chat absenden",
            readOnlyHint: false,
            destructiveHint: false,
            // Idempotent thanks to `submissionId` (same ID as the form's own path).
            idempotentHint: true,
            openWorldHint: true,
          },
        },
        submitHandler,
      ),
});

// Statischer Dienst-Token (z. B. CSP-Support-Chat): Bearer-Pruefung auf /mcp.
// Bei Fehlkonfiguration bricht buildOAuth() beim Start ab, hier wird nichts gemountet.
export const app =
  authMode() === "static"
    ? skybridge.use(
        "/mcp",
        requireBearerAuth({
          verifier: staticTokenVerifier((process.env.MCP_STATIC_TOKEN as string).trim()),
        }),
      )
    : skybridge;

export type AppType = typeof app;
