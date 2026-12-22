# Dockerfile für die Skybridge-MCP-App (Monorepo).
# Build-Kontext ist das Repo-Root:
#   docker build -f apps/it-issue-report/Dockerfile -t it-issue-report .

# Build-Stage: Workspace installieren, App bauen, Prod-Abhängigkeiten isolieren.
FROM node:26-slim AS build
WORKDIR /repo
RUN npm install --global corepack && corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/it-issue-report/package.json apps/it-issue-report/
COPY packages/install-links/package.json packages/install-links/
# Bewusst ohne BuildKit-Cache-Mounts: läuft so auch mit dem klassischen Builder
# (z. B. Azure Container Registry Tasks).
RUN pnpm install --frozen-lockfile

COPY apps/it-issue-report apps/it-issue-report
RUN pnpm --filter @csp-agents/it-issue-report build \
 && pnpm --filter @csp-agents/it-issue-report --prod deploy --legacy /out

# Runtime-Stage: nur Build-Artefakte und Prod-Abhängigkeiten, läuft als non-root.
FROM node:26-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

USER node

COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/package.json ./package.json

EXPOSE 3000

# Liveness: der Server muss TCP-Verbindungen annehmen (keine eigene Health-Route).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('net').connect(3000,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"

# Server direkt starten statt über `pnpm start`: jede Wrapper-Schicht kann SIGTERM
# schlucken und so das geordnete Herunterfahren auf k8s verzögern.
CMD ["node", "dist/__entry.js"]
