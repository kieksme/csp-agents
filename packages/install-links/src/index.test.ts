import { describe, expect, it } from "vitest";
import {
  claudeCodeCommand,
  claudePluginCommands,
  codexToml,
  cursorLink,
  renderInstallBlock,
  vscodeLink,
} from "./index.js";
import { replaceBlock } from "./cli.js";

const app = { name: "demo-app", url: "https://mcp.example.com/mcp" };
const repo = { repository: "acme/csp-agents", marketplace: "csp-agents" };

describe("install links", () => {
  it("baut den Cursor-Link mit base64-Config (erst base64, dann URL-Encoding)", () => {
    const link = new URL(cursorLink(app));
    expect(link.origin + link.pathname).toBe("https://cursor.com/en/install-mcp");
    expect(link.searchParams.get("name")).toBe("demo-app");
    const decoded = Buffer.from(link.searchParams.get("config")!, "base64").toString();
    expect(JSON.parse(decoded)).toEqual({ url: app.url });
  });

  it("baut den VS-Code-Link als vscode.dev-Weiterleitung", () => {
    const link = new URL(vscodeLink(app));
    expect(link.host).toBe("vscode.dev");
    const target = link.searchParams.get("url")!;
    expect(target.startsWith("vscode:mcp/install?")).toBe(true);
    const json = decodeURIComponent(target.slice("vscode:mcp/install?".length));
    expect(JSON.parse(json)).toEqual({ name: "demo-app", type: "http", url: app.url });
  });

  it("nutzt für Insiders Host und Scheme von Insiders", () => {
    const link = new URL(vscodeLink(app, true));
    expect(link.host).toBe("insiders.vscode.dev");
    expect(link.searchParams.get("url")).toMatch(/^vscode-insiders:mcp\/install\?/);
  });

  it("erzeugt Befehle für Claude Code und Codex", () => {
    expect(claudeCodeCommand(app)).toBe(
      "claude mcp add --transport http demo-app https://mcp.example.com/mcp",
    );
    expect(claudePluginCommands("demo-plugin", repo)).toEqual([
      "/plugin marketplace add acme/csp-agents",
      "/plugin install demo-plugin@csp-agents",
    ]);
    expect(codexToml(app)).toBe('[mcp_servers.demo-app]\nurl = "https://mcp.example.com/mcp"');
  });

  it("lehnt unsichere URLs und ungültige Namen ab", () => {
    expect(() => cursorLink({ ...app, url: "http://evil.example.com/mcp" })).toThrow();
    expect(() => cursorLink({ ...app, name: "Bad Name" })).toThrow();
    expect(() => cursorLink({ ...app, url: "http://localhost:3000/mcp" })).not.toThrow();
  });

  it("ersetzt nur den Block zwischen den Markern", () => {
    const readme = "# T\n<!-- install:start -->\nalt\n<!-- install:end -->\nRest";
    const out = replaceBlock(readme, renderInstallBlock(app, "demo-plugin", repo));
    expect(out.startsWith("# T\n<!-- install:start -->\n")).toBe(true);
    expect(out.endsWith("<!-- install:end -->\nRest")).toBe(true);
    expect(out).not.toContain("alt\n");
    expect(replaceBlock(out, renderInstallBlock(app, "demo-plugin", repo))).toBe(out);
  });
});
