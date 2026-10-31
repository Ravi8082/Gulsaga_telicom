# Build from the repository root: docker build -f apps/web/Dockerfile .
# next.config.ts does not enable output: "standalone", so the runtime image keeps
# node_modules and the .next build directory instead of a trimmed server bundle.
FROM node:22-alpine AS build
WORKDIR /repo

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
RUN npm ci

COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web
ENV NEXT_TELEMETRY_DISABLED=1
# The browser-facing API base is inlined into the bundle at build time, and next.config.ts derives
# the CSP connect-src from the same value. Pass --build-arg NEXT_PUBLIC_API_URL=… for anything real.
ARG NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN npm run build -w @vaani/shared && npm run build -w @vaani/web

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
WORKDIR /repo

COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /repo/packages/shared/dist ./packages/shared/dist
COPY --from=build /repo/apps/web/package.json ./apps/web/package.json
COPY --from=build /repo/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=build /repo/apps/web/tsconfig.json ./apps/web/tsconfig.json
COPY --from=build /repo/apps/web/.next ./apps/web/.next
COPY --from=build /repo/apps/web/src ./apps/web/src

USER node
EXPOSE 3000
WORKDIR /repo/apps/web

CMD ["node", "../../node_modules/next/dist/bin/next", "start", "-p", "3000"]
