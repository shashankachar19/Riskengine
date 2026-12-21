# Build from repository root:
#   docker build -f backend/Dockerfile -t riskengine-api .
# Run locally (cloud or mock mode, no Ollama required):
#   docker run --rm -p 8080:8080 -e LLM_PROVIDER=mock riskengine-api

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app \
    PORT=8080

WORKDIR /app

# Install Python dependencies cleanly from requirements.txt
COPY backend/requirements.txt ./backend/requirements.txt
RUN python -m pip install --upgrade pip && \
    pip install -r backend/requirements.txt

# Copy only backend runtime code, Alembic migrations, and offline GraphML networks
# (excludes local backend/.venv and local SQLite dev databases)
COPY backend/alembic.ini ./backend/alembic.ini
COPY backend/alembic ./backend/alembic
COPY backend/app ./backend/app
COPY backend/scripts ./backend/scripts

EXPOSE 8080

# Apply database migrations cleanly before starting uvicorn for Cloud Run / Render / Railway
CMD ["sh", "-c", "alembic -c backend/alembic.ini upgrade head && exec uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --forwarded-allow-ips='*'"]
