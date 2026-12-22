import { timingSafeEqual } from "node:crypto";
import { type AuthInfo, customProvider, OAuthError, type OAuthProvider } from "skybridge/server";

/**
 * OAuth-Absicherung mit Microsoft Entra ID (Thinkport-Tenant).
 *
 * Policy (siehe README "Absicherung"):
 * - ENTRA_TENANT_ID + ENTRA_CLIENT_ID gesetzt -> OAuth aktiv: jede Anfrage an
 *   /mcp braucht ein gueltiges Entra-Access-Token (Signatur, Issuer, Audience),
 *   sonst HTTP 401 vor jedem Tool.
 * - Nichts gesetzt -> offen, ohne Login (Entra ist optional, z. B. solange keine
 *   App-Registrierung moeglich ist). Wird beim Start laut geloggt.
 * - AUTH_DISABLED=true -> ausdruecklich offen, hat Vorrang vor einer Entra-Config.
 * - Nur eine der beiden Entra-Variablen gesetzt -> Startabbruch (Fehlkonfiguration,
 *   sonst waere die App unbemerkt offen).
 * - MCP_STATIC_TOKEN gesetzt (mind. 32 Zeichen) -> statischer Bearer-Token fuer
 *   Server-zu-Server-Clients wie den CSP-Support-Chat (der nur einen festen Token
 *   senden kann, keinen OAuth-Flow). Der Absender ist dann der Dienst, nicht die
 *   Person. Zusammen mit Entra oder mit zu kurzem Token -> Startabbruch.
 *
 * Entra-Eigenheiten:
 * - Das App-Manifest der API-Registrierung braucht
 *   `requestedAccessTokenVersion: 2`, sonst sind Issuer/Audience der Tokens v1.
 * - Entra legt Scopes im Claim `scp` ab, Skybridge liest nur `scope`. Darum
 *   keine `requiredScopes`: Zugriff regelt die Audience-Bindung (Token ist fuer
 *   genau diese API) plus "Assignment required" in der Enterprise Application.
 */

const DEFAULT_AUTHORITY = "https://login.microsoftonline.com";
const DEFAULT_SCOPE_NAME = "access_as_user";

const MISCONFIGURED =
  "Auth falsch konfiguriert: ENTRA_TENANT_ID und ENTRA_CLIENT_ID muessen zusammen " +
  "gesetzt sein, MCP_STATIC_TOKEN braucht mind. 32 Zeichen und darf nicht mit Entra " +
  "kombiniert werden (siehe README, Abschnitt Absicherung).";

export type Env = Record<string, string | undefined>;

export type AuthMode = "entra" | "static" | "disabled" | "open" | "invalid";

export const STATIC_TOKEN_MIN_LENGTH = 32;

/** Reine Policy-Entscheidung, ohne Seiteneffekte (gut testbar). */
export function authMode(env: Env = process.env): AuthMode {
  if (env.AUTH_DISABLED?.trim().toLowerCase() === "true") return "disabled";
  const tenant = env.ENTRA_TENANT_ID?.trim();
  const client = env.ENTRA_CLIENT_ID?.trim();
  const staticToken = env.MCP_STATIC_TOKEN?.trim();
  if (staticToken) {
    // Zwei Verfahren gleichzeitig oder ein zu kurzer Token sind Fehlkonfiguration.
    if (tenant || client || staticToken.length < STATIC_TOKEN_MIN_LENGTH) return "invalid";
    return "static";
  }
  if (tenant && client) return "entra";
  if (tenant || client) return "invalid"; // halb konfiguriert
  return "open";
}

/**
 * Liefert den `oauth`-Provider fuer Skybridge, oder `undefined` wenn die App
 * offen laeuft. Bei ungueltiger Konfiguration wird erst beim App-Start
 * (`resolve`) abgebrochen, nicht beim Import: `skybridge build` importiert
 * server.ts mit NODE_ENV=production und darf nicht scheitern.
 */
export function buildOAuth(env: Env = process.env): OAuthProvider | undefined {
  const mode = authMode(env);

  if (mode === "disabled") {
    console.warn("WARNUNG: AUTH_DISABLED=true, der MCP-Endpoint ist ohne Login erreichbar.");
    return undefined;
  }
  if (mode === "open") {
    console.warn(
      "WARNUNG: Keine Entra-Konfiguration, der MCP-Endpoint ist ohne Login erreichbar " +
        "(ENTRA_TENANT_ID und ENTRA_CLIENT_ID setzen, um OAuth zu aktivieren).",
    );
    return undefined;
  }
  if (mode === "static") return undefined; // Absicherung ueber staticBearerMiddleware
  if (mode === "invalid") {
    return {
      resolve: () => Promise.reject(new Error(MISCONFIGURED)),
    } as OAuthProvider;
  }

  const tenant = (env.ENTRA_TENANT_ID as string).trim();
  const clientId = (env.ENTRA_CLIENT_ID as string).trim();
  const authority = (env.ENTRA_AUTHORITY?.trim() || DEFAULT_AUTHORITY).replace(/\/$/, "");
  const scopeName = env.ENTRA_SCOPE_NAME?.trim() || DEFAULT_SCOPE_NAME;

  return customProvider({
    issuer: `${authority}/${tenant}/v2.0`,
    // v2-Tokens tragen die Client-ID als aud; die api://-Form deckt v1-Tokens ab.
    audience: [clientId, `api://${clientId}`],
    // Ohne API-Scope stellt Entra ein Token fuer Microsoft Graph aus.
    scopes: [`api://${clientId}/${scopeName}`],
  });
}

/** Wer meldet? Wird aus dem verifizierten Token gelesen, nie aus Nutzereingaben. */
export type Reporter = {
  id?: string;
  name?: string;
  username?: string;
};

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

export function reporterFrom(
  authInfo: { extra?: Record<string, unknown> } | undefined,
): Reporter | undefined {
  const c = authInfo?.extra;
  if (!c) return undefined;
  const reporter: Reporter = {
    id: str(c.oid) ?? str(c.subject),
    name: str(c.name),
    username: str(c.preferred_username) ?? str(c.upn) ?? str(c.email),
  };
  return reporter.id || reporter.name || reporter.username ? reporter : undefined;
}

/**
 * Verifier fuer den statischen Bearer-Token (`MCP_STATIC_TOKEN`).
 * Konstantzeit-Vergleich ueber SHA-256-Laengennormalisierung ist hier nicht noetig:
 * `timingSafeEqual` laeuft erst nach dem Laengenvergleich, die Tokenlaenge ist kein Geheimnis.
 */
export function staticTokenVerifier(expected: string) {
  const want = Buffer.from(expected);
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const got = Buffer.from(token);
      if (got.length !== want.length || !timingSafeEqual(got, want)) {
        throw new OAuthError("invalid_token", "Ungueltiger Token");
      }
      return {
        token,
        clientId: "csp-chat",
        scopes: [],
        // Pflichtfeld fuer requireBearerAuth; der Token wird per Secret rotiert.
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        // Dienstidentitaet, keine Person (siehe reporterFrom).
        extra: { subject: "service:csp-chat", name: "CSP Support-Chat (Dienst)" },
      };
    },
  };
}

/** True, wenn die Anfragen von einem Dienst-Token stammen und keine Person identifizieren. */
export function isServiceReporter(reporter: Reporter | undefined): boolean {
  return reporter?.id?.startsWith("service:") === true;
}
