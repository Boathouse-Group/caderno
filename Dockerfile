# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The pnpm version pinned in package.json (corepack cannot run this pnpm major).
RUN npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
RUN pnpm install --frozen-lockfile
COPY . .
# The Sentry release of this build (CI passes the commit) and, for the source map upload, the
# organization and project. The upload also needs the `sentry_auth_token` secret, mounted only
# for this step: without it (pull requests, self-hosted builds) nothing is uploaded. Only the
# client emits source maps (the build, with the token), the line after the build deletes them, and
# scripts/check-build.ts then fails the build if any map is left in build/ or if a client chunk
# holds Sentry's debug-ID snippet, so the image that every install runs has no map and no Sentry
# code but the lazy browser SDK.
ARG SENTRY_RELEASE SENTRY_ORG SENTRY_PROJECT
# The build loads the server code, which validates src/env.ts. These placeholders exist only
# during the build: none of these variables is inlined, and the real values are read at start.
RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN \
	DATABASE_URL=postgres://build@localhost/build ORIGIN=http://localhost \
	BETTER_AUTH_SECRET=build-time-placeholder-never-used-at-run \
	pnpm build && find build/client \( -name '*.map' -o -name '*.map.br' -o -name '*.map.gz' \) -delete \
	&& node scripts/check-build.ts build && pnpm prune --prod

FROM node:22-slim
WORKDIR /app
# BODY_SIZE_LIMIT: the zip import takes 50 MB, plus its form (adapter-node's default is 512K).
ENV NODE_ENV=production PORT=3000 SETTINGS_FILE=/data/settings.json BODY_SIZE_LIMIT=52M
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/package.json ./
# The scripts that run as they are, and every module they import (scripts/image-scripts.spec.ts
# checks the list).
COPY --from=build /app/scripts/start.ts /app/scripts/settings-file.ts /app/scripts/send-issue.ts /app/scripts/issue-file.ts \
	/app/scripts/delete-account.ts /app/scripts/account-deletion.ts /app/scripts/allow-list.ts \
	/app/scripts/stripe-cancel.ts /app/scripts/folder-lock-key.ts ./scripts/
# The settings file (setup wizard choices and the generated auth secret) lives in /data.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
# The commit this image was built from (CI passes it as SENTRY_RELEASE), shown in the Admin tab.
# Empty in a build without it: the tab then says the version is unknown.
ARG SENTRY_RELEASE
ENV APP_VERSION=${SENTRY_RELEASE}
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/start.ts"]
