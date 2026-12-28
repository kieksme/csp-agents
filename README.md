# csp-agents

MCP-Apps, Agents und Skills für **Claude** und **Codex** (CSP/Thinkport). Jede App liegt unter `apps/<name>` und hat eine eigene README mit One-Click-Install.

| App                                     | Zweck                                                                 | Install                                               |
| --------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------- |
| [it-issue-report](apps/it-issue-report) | IT-Probleme aus dem Chat an die interne IT melden (Skybridge MCP App) | [README](apps/it-issue-report/README.md#installation) |

## Struktur

```
apps/<name>/          MCP-App (TypeScript), README mit Install-Block, install.json
packages/install-links/  Generator für Install-Links und -Befehle (Cursor, VS Code, Claude, Codex)
plugins/<name>/       Claude-Plugin (Skill + .mcp.json), über .claude-plugin/marketplace.json installierbar
.claude/skills, .agents/skills   Skills für die Arbeit am Repo (Claude liest .claude, Codex .agents)
AGENTS.md             Regeln für Coding-Agents (Codex, Claude via CLAUDE.md)
```

## Neue App anlegen

1. `apps/<name>` mit `package.json` (`@csp-agents/<name>`), Skripten `build`, `test`, `typecheck` anlegen.
2. `install.json` (`name`, `plugin`, `url`) und in der README die Marker `<!-- install:start -->` / `<!-- install:end -->` setzen.
3. `pnpm readme` erzeugt den Install-Block. In CI prüft `pnpm readme:check`, dass er aktuell ist.
4. Eintrag in `release-please-config.json` und `.release-please-manifest.json`, optional Plugin unter `plugins/`.

## Entwicklung

Node.js 24+, pnpm 10.

```bash
pnpm install
pnpm lint && pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

Commits folgen [Conventional Commits](https://www.conventionalcommits.org/), Releases pro App über Release Please (Scope = App-Ordner).

## Install-Wege je Client

| Client                     | Weg                                                                        | Quelle                             |
| -------------------------- | -------------------------------------------------------------------------- | ---------------------------------- |
| Cursor                     | Button (`cursor.com/en/install-mcp`)                                       | Cursor-Doku, Link-Generator        |
| VS Code / Insiders         | Button (`vscode.dev/redirect` → `vscode:mcp/install`)                      | VS Code MCP-Doku, `code --add-mcp` |
| Claude Code                | `/plugin marketplace add` + `/plugin install`, alternativ `claude mcp add` | Claude-Code-Doku                   |
| Claude Desktop / claude.ai | Connector manuell per URL                                                  | UI                                 |
| Codex                      | `config.toml`-Snippet (`[mcp_servers.<name>]`)                             | Codex-Doku                         |

Für Claude und Codex gibt es nach aktuellem Stand keinen dokumentierten Install-Deeplink. Die READMEs nennen dort Befehl bzw. Snippet zum Kopieren, statt ein URL-Schema zu raten.

## Lizenz

GPL-3.0, siehe [LICENSE](LICENSE).

## Sicherheit

Keine Secrets, Tokens, Webhook-URLs oder echten Telefonnummern ins Repo. Konfiguration läuft über Umgebungsvariablen und das Secret-Management der Zielplattform.

## GitHub-Actions-Runner

Die Workflows verwenden die Organisationsgruppe `homelab-public` für CI, Builds und Releases. Die Gruppe stellt den Homelab-Runner `runner-kieksme` bereit und ist auch für öffentliche Repositories vorgesehen. Bereits getrennte interne Deploy-Jobs bleiben auf `homelab-private`; öffentliche PR-Jobs werden dieser privaten Gruppe nicht zugeordnet. Ein verfügbarer Runner in der jeweiligen Gruppe ist Voraussetzung für die Ausführung.
