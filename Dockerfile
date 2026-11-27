FROM node:24-bookworm-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run lint && npm test && npm run build

FROM ghcr.io/astral-sh/uv:0.11.7 AS uv
FROM python:3.12-slim-bookworm AS backend
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app/backend
ENV UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_DOWNLOADS=never PYTHONDONTWRITEBYTECODE=1
COPY backend/pyproject.toml backend/uv.lock ./
COPY backend/src ./src
RUN uv sync --locked --no-dev --no-editable

FROM backend AS test
COPY backend/tests ./tests
COPY frontend/openapi.json /app/frontend/openapi.json
RUN uv sync --locked --no-editable && /opt/venv/bin/python -m pytest

FROM python:3.12-slim-bookworm AS release
WORKDIR /app
ENV PATH="/opt/venv/bin:$PATH" KEI_HUB_WEB_DIR=/app/web PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY --from=backend /opt/venv /opt/venv
COPY --from=web /src/frontend/dist /app/web
USER 10001:10001
EXPOSE 8080
CMD ["uvicorn","kei_hub.api.app:app","--host","0.0.0.0","--port","8080"]
