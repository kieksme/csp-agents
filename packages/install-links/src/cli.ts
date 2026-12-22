/**
 * Schreibt den Install-Block in apps/<app>/README.md (zwischen den Markern)
 * oder prüft mit --check, ob die READMEs aktuell sind.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderInstallBlock, type McpApp, type RepoConfig } from "./index.js";

const START = "<!-- install:start -->";
const END = "<!-- install:end -->";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

interface InstallManifest extends McpApp {
  plugin: string;
}

export function replaceBlock(readme: string, block: string): string {
  const s = readme.indexOf(START);
  const e = readme.indexOf(END);
  if (s === -1 || e === -1 || e < s) throw new Error(`Marker ${START} / ${END} fehlen`);
  return `${readme.slice(0, s + START.length)}\n${block}\n${readme.slice(e)}`;
}

function main(): void {
  const check = process.argv.includes("--check");
  const repo = JSON.parse(readFileSync(join(root, "csp-agents.config.json"), "utf8")) as RepoConfig;
  const appsDir = join(root, "apps");
  let stale = 0;
  for (const dir of readdirSync(appsDir)) {
    const manifestPath = join(appsDir, dir, "install.json");
    if (!existsSync(manifestPath)) continue;
    const app = JSON.parse(readFileSync(manifestPath, "utf8")) as InstallManifest;
    const readmePath = join(appsDir, dir, "README.md");
    const current = readFileSync(readmePath, "utf8");
    const next = replaceBlock(current, renderInstallBlock(app, app.plugin, repo));
    if (next === current) continue;
    if (check) {
      console.error(`${readmePath} ist veraltet, bitte "pnpm readme" ausführen`);
      stale++;
    } else {
      writeFileSync(readmePath, next);
      console.log(`aktualisiert: ${readmePath}`);
    }
  }
  if (stale) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
