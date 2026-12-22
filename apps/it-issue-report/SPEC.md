# IT-Problem melden (Thinkport)

## Value Proposition

IT-Probleme und -Bedarfe bei der internen IT melden, ohne ein separates Formular manuell auszufüllen. Zielgruppe: Mitarbeitende von Thinkport. Schmerz heute: Das Formular "Auftrag an die interne IT bei Thinkport" wird von Hand ausgefüllt, obwohl Kategorie, Betreff und Beschreibung meist schon im Chat besprochen wurden.

**Core action**: Formular zur IT-Meldung, aus dem Chat-Kontext vorbefüllt, per POST abschicken.

## Why LLM?

**Conversational win**: "Leg mir bitte ein Teams-Team für R+V an" → das Formular ist bereits ausgefüllt.
**LLM adds**: Extraktion von Kategorie, Betreff, Dringlichkeit und Problembeschreibung (Was/Warum/Wer/Wann/Wo/Auswirkung) aus dem Gesprächsverlauf.
**What LLM lacks**: Zugriff auf das IT-Ticketsystem / den Endpunkt der IT.

## UI Overview

**First view**: Formular (Inline-Card) mit den Feldern der Vorlage, vorbefüllt durch das LLM. Nutzer prüft/korrigiert.
**Interaktion**: Felder bearbeiten, "Absenden" (Primär-CTA). Pflichtfelder werden validiert.
**End state**: Bestätigung "Meldung gesendet" (oder Fehlermeldung mit Möglichkeit zum erneuten Senden).

## Product Context

- **Endpoint**: beliebige HTTP(S)-URL, konfigurierbar über Umgebungsvariable `ISSUE_WEBHOOK_URL` (Server-Konfiguration, nicht im View sichtbar).
- **Auth (optional)**: `ISSUE_WEBHOOK_AUTH_TOKEN` → wird als `Authorization: Bearer …` gesendet.
- **Auth der App selbst**: OAuth mit Microsoft Entra ID (Thinkport-Tenant). `/mcp` verlangt ein gültiges Token, sobald `ENTRA_TENANT_ID` + `ENTRA_CLIENT_ID` gesetzt sind. **Optional:** ohne Konfiguration läuft die App offen (Entscheidung, solange kein Admin-Zugriff für die App-Registrierung besteht), nur Rate-Limit schützt. Siehe README „Absicherung". Der Absender (`reporter`) kommt aus dem verifizierten Token. IP-Allowlisting ist ungeeignet, da der Connector von Anthropic-/OpenAI-Servern aus zugreift. **Offen:** echter Entra-Login-Test (Risiko `resource`-Parameter), Fallback DCR-fähiger IdP.
- **Auth für Server-zu-Server-Clients**: `MCP_STATIC_TOKEN` (mind. 32 Zeichen) schützt `/mcp` mit einem statischen Bearer, gedacht für den CSP-Support-Chat (Allowlist der Tools dort: `report-it-issue`, `submit-it-issue`; `confirm-it-issue` nie freigeben, der Chat unterstützt `ui/message` nicht). Reporter ist die Dienstidentität `service:csp-chat`. Kombination mit Entra ist verboten. **Offen:** Nutzeridentität per Token-Exchange (bräuchte ein Upstream-Feature im CSP).
- **Missbrauchsschutz** (da keine App-Auth): Server-Validierung, Rate-Limit (`ISSUE_RATE_LIMIT_PER_MINUTE`, Default 10/min, in-memory pro Prozess), Idempotenz, Logs ohne Ticket-Inhalt.
- **Constraints**: Screenshot-Upload (Frage 5 der Vorlage) ist nicht Teil dieser Version.

## Deployment

- **Alpic** (Projekt `it-issue-report`) und **AKS** (GitOps in `tp-operation-cluster`, siehe README „Deployment"). Die frühere Azure-Container-Apps-Variante ist entfallen.
- Azure: Subscription „Operation" (Thinkport-Tenant), Region `germanywestcentral`, Resource Group `rg-it-issue-report`.

## Annahmen (bitte prüfen)

- Kategorien (aus dem Original-Formular): `Hardware`, `Zugänge/ Accounts`, `Lizenzen`, `Störungen`, `Sonstiges` + Freitextfeld "Details zur Kategorie" (z. B. "Teams").
- Dringlichkeit: `Niedrig`, `Medium`, `Hoch`, `Kritisch`; Default `Medium`.
- Das POST erfolgt serverseitig (kein CORS/CSP-Thema, URL und Token bleiben geheim).
- Längenlimits (Annahme, an Zielsystem anpassen): Betreff 200, Kategorie-Details 200, Beschreibung 5000, Kontakt 254 Zeichen.
- Der Empfänger kann `id` / `Idempotency-Key` zur Deduplizierung nutzen; Annahme: er ignoriert unbekannte Felder.
- `WIDGET_DOMAIN` muss für Prod gesetzt werden (Default ist ein Platzhalter).

## UX Flows

Problem melden:

1. Nutzer beschreibt im Chat ein IT-Problem/einen Bedarf.
2. LLM öffnet das Formular mit vorbefüllten Feldern.
3. Nutzer prüft/ergänzt und sendet ab.
4. Bestätigung (oder Fehler) im Formular.

## Tools and Views

**View: report-it-issue**

- **Input** (vom LLM aus dem Chat abgeleitet, alle optional): `{ category, categoryDetail, subject, urgency, description }`. `contact` wird nur vom Nutzer im Formular erfasst.
- **Output** (`structuredContent`): `{ prefilled: {...}, endpointConfigured: boolean }`
- **Behavior**: Formularzustand per `useViewState`; Absenden ruft Tool `submit-it-issue`. `submissionId` (UUID) und `submitted` werden im View-State persistiert: Reload/Re-Mount erzeugt kein Duplikat-Ticket.
- **Fallback (Chat-Absenden)**: Kann der Host keine Tool-Aufrufe aus der View ausführen (Transportfehler, z. B. „IPC not available for MCP tool call" im Claude-Desktop-Code-Tab), erscheint der Button „Über den Chat absenden". Er schickt per `useSendFollowUpMessage` eine Nutzernachricht mit den geprüften Werten (inkl. `submissionId`) und der Bitte, `confirm-it-issue` aufzurufen. Gleiche `submissionId` wie der Hauptweg, daher idempotent.

**Tool: submit-it-issue**

- **Input**: `{ submissionId (uuid), category, categoryDetail?, subject, urgency, description, contact? (E-Mail) }`; `subject`/`description` nicht leer, alle Felder längenbegrenzt.
- **Visibility**: nur App (für das Modell unsichtbar).
- **Behavior**: `POST ISSUE_WEBHOOK_URL` mit JSON-Body, Timeout 10 s pro Versuch. Ein Retry bei Netzwerkfehler/5xx, keiner bei Timeout oder 4xx. Bereits erfolgreich gesendete `submissionId` wird nicht erneut gesendet.
- **Output**: `{ success, status, duplicate }`; Fehler (URL fehlt, HTTP ≠ 2xx, Timeout, Rate-Limit) als `isError: true`.

**Tool: confirm-it-issue** (Fallback)

- **Input/Output/Behavior**: identisch zu `submit-it-issue` (gemeinsamer Handler, gleiche Validierung und Idempotenz).
- **Visibility**: auch für das Modell sichtbar. Das ist eine bewusste Lockerung der App-only-Regel: Die Tool-Beschreibung verlangt, es nur nach der Nutzernachricht aus dem Button „Über den Chat absenden" und mit genau deren Werten aufzurufen. Die Absicherung ist vertraglich (Beschreibung, Host-Freigabe für nicht-readOnly-Tools), nicht technisch erzwungen. Trade-off: Ein Modell könnte es theoretisch ohne Klick aufrufen; der Hauptweg bleibt deshalb App-only.

### POST-Payload

```json
{
  "id": "6f1c1d2e-5b7a-4c3e-9a1b-2d3e4f5a6b7c",
  "category": "Sonstiges",
  "categoryDetail": "Teams",
  "subject": "Projekt Team für R+V anlegen",
  "urgency": "Medium",
  "description": "Bitte für R+V ein Teams Team anlegen. …",
  "contact": "vorname.nachname@example.test",
  "submittedAt": "2026-12-03T10:00:00.000Z",
  "source": "chatgpt-mcp-app"
}
```
