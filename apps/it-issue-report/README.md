# IT-Problem melden (Skybridge MCP App)

MCP App / ChatGPT-Plugin auf Basis von [Skybridge](https://docs.skybridge.tech): Das LLM befüllt das Formular „Auftrag an die interne IT bei Thinkport" aus dem Chat vor, die Nutzerin bzw. der Nutzer prüft und sendet ab. Anforderungen und Entscheidungen: [SPEC.md](SPEC.md).

## Installation

Bis zum Umzug auf das Thinkport-Hosting zeigen alle Links auf die bestehende Alpic-Instanz (Wert in [`install.json`](install.json)). Nach einer URL-Änderung `pnpm readme` im Repo-Root ausführen.

<!-- prettier-ignore-start -->
<!-- install:start -->
[<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="In Cursor installieren" height="32">](https://cursor.com/en/install-mcp?name=it-issue-report&config=eyJ1cmwiOiJodHRwczovL2l0LWlzc3VlLXJlcG9ydC1lOGNlNmY5MS5hbHBpYy5saXZlL21jcCJ9) [![In VS Code installieren](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522it-issue-report%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fit-issue-report-e8ce6f91.alpic.live%252Fmcp%2522%257D) [![In VS Code Insiders installieren](https://img.shields.io/badge/VS_Code_Insiders-Install_Server-24bfa5?style=flat-square&logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522it-issue-report%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fit-issue-report-e8ce6f91.alpic.live%252Fmcp%2522%257D)

**Claude Code** (Plugin inkl. Skill):

```text
/plugin marketplace add kieksme/csp-agents
/plugin install it-issue-report@csp-agents
```

**Claude Code** (nur MCP-Server):

```bash
claude mcp add --transport http it-issue-report https://it-issue-report-e8ce6f91.alpic.live/mcp
```

**Claude Desktop / claude.ai:** *Einstellungen → Connectors → Benutzerdefinierten Connector hinzufügen*, URL:

```text
https://it-issue-report-e8ce6f91.alpic.live/mcp
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.it-issue-report]
url = "https://it-issue-report-e8ce6f91.alpic.live/mcp"
```

Anschließend `codex mcp login it-issue-report` ausführen, falls der Server OAuth verlangt.
<!-- install:end -->
<!-- prettier-ignore-end -->

## Entwicklung

Voraussetzungen: Node.js 24+, pnpm.

```bash
pnpm install
pnpm dev            # MCP-Server http://localhost:3000/mcp + DevTools http://localhost:3000
pnpm dev:tunnel     # zusätzlich per Tunnel für ChatGPT/Claude erreichbar
pnpm test           # Unit-Tests (src/**/*.test.ts)
pnpm typecheck      # TypeScript
pnpm evals          # Modell-Szenarien (live, braucht ANTHROPIC_API_KEY in .env)
```

```
├── src/
│   ├── index.ts          # Entry point
│   ├── server.ts         # Tools (report-it-issue, submit-it-issue)
│   ├── submit.ts         # POST-Logik: Rate-Limit, Idempotenz, Retry, Logging
│   ├── shared.ts         # Kategorien, Dringlichkeiten, Längenlimits (Server + View)
│   ├── views/            # React-View (report-it-issue.tsx)
│   └── helpers.ts        # Typisierte Skybridge-Hooks
├── evals/                # Modell-getriebene Szenarien
├── install.json          # Name/URL für die Install-Links (README-Block)
├── Dockerfile            # Multi-Stage, non-root, Healthcheck (Build-Kontext: Repo-Root)
└── alpic.json            # Deployment-Config
```

## IT-Problem melden: Konfiguration

Die App stellt das Formular "Auftrag an die interne IT bei Thinkport" bereit (Tool `report-it-issue`). Das LLM befüllt die Felder aus dem Chat vor, der Nutzer prüft und sendet ab. Das Absenden löst serverseitig einen `POST` mit JSON-Body aus (Tool `submit-it-issue`, für das Modell unsichtbar).

| Variable                              | Pflicht  | Beschreibung                                                                                                                                                                                                                                                            |
| ------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ISSUE_WEBHOOK_URL`                   | ja       | Ziel-URL (http/https) des POST-Requests                                                                                                                                                                                                                                 |
| `ISSUE_WEBHOOK_AUTH_TOKEN`            | nein     | Wird als `Authorization: Bearer …` mitgesendet                                                                                                                                                                                                                          |
| `ISSUE_RATE_LIMIT_PER_MINUTE`         | nein     | Max. Meldungen pro Minute (Default `10`, pro Prozess)                                                                                                                                                                                                                   |
| `ENTRA_TENANT_ID` / `ENTRA_CLIENT_ID` | nein     | Aktiviert Entra-ID-OAuth (Tenant-ID und Client-ID der API-Registrierung). Beide zusammen setzen, sonst Startabbruch. Ohne beide läuft die App offen                                                                                                                     |
| `MCP_STATIC_TOKEN`                    | nein     | Statischer Bearer-Token (mind. 32 Zeichen) für Server-zu-Server-Clients wie den CSP-Support-Chat, der nur einen festen Token senden kann. Nicht mit Entra kombinierbar (Startabbruch). Der `reporter` ist dann der Dienst, die Person gibt ihren Kontakt im Formular an |
| `AUTH_DISABLED`                       | nein     | `true` = ausdrücklich ohne Login (hat Vorrang vor Entra)                                                                                                                                                                                                                |
| `WIDGET_DOMAIN`                       | für Prod | Origin, von der das Widget ausgeliefert wird (Default: Platzhalter)                                                                                                                                                                                                     |

```bash
ISSUE_WEBHOOK_URL=https://it.example.com/api/issues pnpm dev
```

Details und Annahmen: siehe [SPEC.md](SPEC.md). Secrets nie ins Repository, sondern über das Secret-Management der Zielplattform setzen.

### Sicherheit

- **Login mit Microsoft Entra ID (OAuth), optional.** Ist `ENTRA_TENANT_ID` + `ENTRA_CLIENT_ID` gesetzt, braucht jede Anfrage an `/mcp` ein gültiges Entra-Token (Signatur, Issuer, Audience), sonst HTTP 401 vor jedem Tool. Ohne diese Konfiguration läuft die App **offen, ohne Login**: jeder mit der URL kann Meldungen auslösen (Webhook-Spam), nur durch das Rate-Limit gebremst. Das ist ein bewusster Zwischenstand, solange keine Entra-Registrierung möglich ist. Nur eine der beiden Variablen zu setzen führt zum Startabbruch. Einrichtung: Abschnitt „Absicherung (Entra ID)".
- **Statischer Token (`MCP_STATIC_TOKEN`)** für den CSP-Chat: `/mcp` verlangt `Authorization: Bearer <token>` (Konstantzeit-Vergleich, sonst HTTP 401). Token aus dem Secret-Management, nie im Repo, regelmäßig rotieren. Trade-off: kein Nutzerbezug und kein Audit pro Person, Entra pro Nutzer wäre sauberer, braucht aber einen Client mit OAuth-Flow.
- Der Absender der Meldung (`reporter`: id, name, username) kommt aus dem **verifizierten Token** und nicht aus Nutzereingaben. Er steht im Webhook-Payload, aber nie in den Logs.
- Schutzmaßnahmen im Code: Server-Validierung (Pflichtfelder, Längenlimits), Rate-Limit, Idempotenz über `submissionId` (auch als `Idempotency-Key`-Header und `id` im Payload für den Empfänger), ein Retry bei Netzwerkfehlern/5xx.
- Logs enthalten nur Event, ID und Status, nie Ticket-Inhalt oder Kontaktdaten.
- Das Rate-Limit und die Duplikat-Erkennung leben im Arbeitsspeicher. Bei mehreren Instanzen gilt beides pro Instanz; dann ist ein gemeinsamer Store (z. B. Redis) nötig.

## Container-Image (Betrieb im Cluster)

Der Workflow `.github/workflows/image.yml` baut bei jedem Push auf `main`, der die App betrifft, das Image
`ghcr.io/kieksme/it-issue-report:sha-<commit>` und schreibt den Digest in die Job-Zusammenfassung. Das Cluster-Repo
pinnt das Image per Digest. Das Paket bleibt privat, gelesen wird es mit dem bestehenden Pull-Secret `ghcr-read`.
Die App läuft dort als Sidecar des Chat-Pods und ist per `MCP_STATIC_TOKEN` abgesichert (siehe Abschnitt Sicherheit).

## Absicherung (Entra ID)

Warum OAuth und kein IP-Allowlisting: Die Requests des Claude-/ChatGPT-Connectors kommen von Anthropic- bzw. OpenAI-Servern, nicht aus Thinkports Netz. Eine Allowlist würde den Connector aussperren oder wäre wirkungslos.

**Einmalig durch einen Entra-Admin** (Entra Admin Center, Thinkport-Tenant):

1. **App-Registrierung** anlegen, Name z. B. `IT-Problem melden (MCP)`, _Accounts in this organizational directory only_ (Single-Tenant). Redirect-URIs (Typ _Web_): `https://claude.ai/api/mcp/auth_callback` und `https://claude.com/api/mcp/auth_callback`. Für ChatGPT zusätzlich die in der ChatGPT-Connector-Doku genannte Callback-URL, bitte dort prüfen.
2. **Expose an API:** Application-ID-URI `api://<client-id>` übernehmen und einen Scope `access_as_user` anlegen (_Admins and users_).
3. **Manifest:** `api.requestedAccessTokenVersion` auf `2` setzen. Sonst haben die Tokens v1-Issuer und die Prüfung schlägt fehl.
4. **Certificates & secrets:** Client-Secret erzeugen. Es wird nur im Connector eingetragen, nie in der App oder im Repo.
5. **Enterprise applications → App → Properties:** _Assignment required_ = **Yes**, dann die berechtigten Nutzer bzw. eine Gruppe zuweisen. Das ist die eigentliche Zugriffsbeschränkung (die Audience-Prüfung allein lässt jeden Tenant-Nutzer mit einem Token für diese API durch).
6. Falls im Token `preferred_username` fehlt: unter _Token configuration_ die optionalen Claims `upn`/`email` für Access-Tokens ergänzen.

**Rollout** (Azure): `ENTRA_TENANT_ID` und `ENTRA_CLIENT_ID` in der Umgebung setzen, im Deployment-Manifest bzw. bei Alpic im Environment (beides keine Secrets).

**Connector in Claude:** _Add custom connector_ → URL `…/mcp` → _Advanced settings_ → OAuth-Client-ID (= `ENTRA_CLIENT_ID`) und das Secret aus Schritt 4 eintragen. Entra unterstützt kein Dynamic Client Registration, daher die manuelle Eingabe.

**Bekannte Risiken / Trade-offs:**

- **`resource`-Parameter:** MCP-Clients senden `resource=<Server-URL>`. Der Entra-v2-Endpoint lehnt das teils ab (`AADSTS9010010`, wenn die Ressource nicht zum Scope passt). Lokal getestet ist alles bis auf den echten Entra-Login (Mock-IdP, siehe unten). Tritt der Fehler auf, ist die Alternative ein DCR-fähiger IdP (z. B. Auth0 oder WorkOS, `customProvider` bzw. branded Provider in `src/auth.ts` tauschen).
- **Scopes:** Entra legt Scopes in `scp` ab, Skybridge liest `scope`. Deshalb keine `requiredScopes`, der Zugriff wird über Audience und _Assignment required_ gesteuert.
- **Laufzeit:** Die App holt beim Start die Entra-Discovery. Ist Entra nicht erreichbar, startet sie nicht (bewusst kein Fallback auf „offen").

## Deployment

Betrieben wird die App als Container im AKS (GitOps in `tp-operation-cluster`, Komponente `components/mcp-it-issue`, bis zur Freigabe inaktiv). Das Image entsteht aus dem Repo-Root:

```bash
docker build -f apps/it-issue-report/Dockerfile -t it-issue-report .
```

Die frühere Azure-Container-Apps-Variante (Bicep, `azure:deploy`) wurde beim Umzug in dieses Repo nicht übernommen, sie bleibt in der Historie von `example-mcpapp-skybridge`. Alpic-Deployment: `alpic.json` und `pnpm dlx alpic deploy`.
