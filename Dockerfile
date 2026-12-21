# Stage 1: Build React/Vite frontend with relative same-origin API base URL
FROM node:22.22.3-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

# Stage 2: Build NestJS backend and generate Prisma client
FROM node:22.22.3-bookworm-slim AS backend-build
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/prisma ./prisma
COPY backend/prisma.config.ts ./prisma.config.ts
COPY backend/tsconfig*.json backend/nest-cli.json ./
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" npm run prisma:generate
COPY backend/src ./src
RUN npm run build

# Stage 3: Runtime with Node 22, Python 3.12 forecast worker, backend, and frontend dist
FROM node:22.22.3-bookworm-slim AS runtime
COPY --from=ghcr.io/astral-sh/uv:0.7 /uv /bin/uv

WORKDIR /app/backend
ENV UV_PYTHON_INSTALL_DIR=/opt/python
COPY backend/forecast-worker/requirements.txt ./forecast-worker/requirements.txt
RUN uv venv /opt/venv --python 3.12 \
  && uv pip install --python /opt/venv/bin/python --no-cache -r ./forecast-worker/requirements.txt

COPY --from=backend-build /app/backend/node_modules ./node_modules
COPY --from=backend-build /app/backend/dist ./dist
COPY --from=backend-build /app/backend/prisma ./prisma
COPY --from=backend-build /app/backend/prisma.config.ts ./prisma.config.ts
COPY backend/package.json ./package.json
COPY backend/scripts ./scripts
COPY backend/forecast-worker ./forecast-worker
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV FRONTEND_DIST_PATH=/app/frontend/dist
ENV FORECAST_PYTHON_PATH=/opt/venv/bin/python

RUN chown -R node:node /app /opt/venv /opt/python
USER node

EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node scripts/seed-roles.mjs && node dist/main"]
