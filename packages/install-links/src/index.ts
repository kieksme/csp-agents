/**
 * Baut Install-Links und -Befehle für einen Remote-MCP-Server (Streamable HTTP).
 *
 * Formate (Stand Dez 2026):
 * - Cursor:  https://cursor.com/en/install-mcp?name=<name>&config=<base64(JSON)>
 * - VS Code: https://vscode.dev/redirect?url=<enc("vscode:mcp/install?" + enc(JSON))>
 *   (GitHub rendert keine vscode:/cursor:-Links, daher die https-Weiterleitungen)
 * - Claude Code / Codex: kein Deeplink dokumentiert -> Befehl bzw. Config-Snippet.
 */

export interface McpApp {
  /** Server-Name, wird im Client angezeigt (kebab-case). */
  name: string;
  /** Remote-MCP-Endpunkt (Streamable HTTP), muss auf /mcp enden. */
  url: string;
}

export interface RepoConfig {
  /** GitHub-Slug, z. B. "kieksme/csp-agents". */
  repository: string;
  /** Marketplace-Name aus .claude-plugin/marketplace.json. */
  marketplace: string;
}

export function assertValidApp(app: McpApp): void {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(app.name)) {
    throw new Error(`Ungültiger App-Name: ${app.name}`);
  }
  const url = new URL(app.url);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error(`MCP-URL muss HTTPS sein: ${app.url}`);
  }
}

export function cursorLink(app: McpApp): string {
  assertValidApp(app);
  const config = Buffer.from(JSON.stringify({ url: app.url })).toString("base64");
  return `https://cursor.com/en/install-mcp?name=${encodeURIComponent(app.name)}&config=${encodeURIComponent(config)}`;
}

export function vscodeLink(app: McpApp, insiders = false): string {
  assertValidApp(app);
  const json = JSON.stringify({ name: app.name, type: "http", url: app.url });
  const scheme = insiders ? "vscode-insiders" : "vscode";
  const target = `${scheme}:mcp/install?${encodeURIComponent(json)}`;
  const host = insiders ? "insiders.vscode.dev" : "vscode.dev";
  return `https://${host}/redirect?url=${encodeURIComponent(target)}`;
}

export function claudeCodeCommand(app: McpApp): string {
  assertValidApp(app);
  return `claude mcp add --transport http ${app.name} ${app.url}`;
}

export function claudePluginCommands(plugin: string, repo: RepoConfig): string[] {
  return [
    `/plugin marketplace add ${repo.repository}`,
    `/plugin install ${plugin}@${repo.marketplace}`,
  ];
}

export function codexToml(app: McpApp): string {
  assertValidApp(app);
  return `[mcp_servers.${app.name}]\nurl = "${app.url}"`;
}

/** Markdown-Block, der zwischen den Markern der App-README steht. */
export function renderInstallBlock(app: McpApp, plugin: string, repo: RepoConfig): string {
  const cursorBadge = `[<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="In Cursor installieren" height="32">](${cursorLink(app)})`;
  const vscodeBadge = `[![In VS Code installieren](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](${vscodeLink(app)})`;
  const insidersBadge = `[![In VS Code Insiders installieren](https://img.shields.io/badge/VS_Code_Insiders-Install_Server-24bfa5?style=flat-square&logo=visualstudiocode&logoColor=white)](${vscodeLink(app, true)})`;
  return [
    `${cursorBadge} ${vscodeBadge} ${insidersBadge}`,
    "",
    "**Claude Code** (Plugin inkl. Skill):",
    "",
    "```text",
    ...claudePluginCommands(plugin, repo),
    "```",
    "",
    "**Claude Code** (nur MCP-Server):",
    "",
    "```bash",
    claudeCodeCommand(app),
    "```",
    "",
    "**Claude Desktop / claude.ai:** *Einstellungen → Connectors → Benutzerdefinierten Connector hinzufügen*, URL:",
    "",
    "```text",
    app.url,
    "```",
    "",
    "**Codex** (`~/.codex/config.toml`):",
    "",
    "```toml",
    codexToml(app),
    "```",
    "",
    "Anschließend `codex mcp login " + app.name + "` ausführen, falls der Server OAuth verlangt.",
  ].join("\n");
}
