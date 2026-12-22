# AGENTS.md

Monorepo (pnpm-Workspaces, TypeScript) für MCP-Apps, Agents und Skills. Gilt für Codex und Claude (`CLAUDE.md` verweist hierher).

## Befehle

- `pnpm install`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`
- `pnpm readme`: Install-Blöcke in den App-READMEs neu erzeugen (aus `apps/*/install.json`). Nie von Hand in den Markern editieren.

## Regeln

- Nur pnpm, kein npm/yarn. TypeScript, strikt.
- Neue Funktion bekommt Tests, Linter muss grün sein.
- Conventional Commits (`feat(it-issue-report): ...`), Release Please erzeugt Releases.
- Keine Secrets, Webhook-URLs, echten Telefonnummern oder Kundendaten in Code, Tests, Doku.
- Install-Links nur in `packages/install-links` bauen. Keine URL-Schemata erfinden: nur dokumentierte Formate.
- Apps in `apps/<name>`, Claude-Plugins in `plugins/<name>`. Schreibende Tools nie ans Modell freigeben, die Nutzerin bzw. der Nutzer bestätigt.
- `apps/it-issue-report` ist eine Skybridge-App: vor Änderungen den Skill `chatgpt-app-builder` (`.claude/skills` bzw. `.agents/skills`) lesen und `apps/it-issue-report/SPEC.md` aktuell halten.
