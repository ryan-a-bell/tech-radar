# Hosted tech-radar image — Cloud Run service AND Cloud Run Job (same image).
# Build from the REPO ROOT so the service can reuse the repo's own modules:
#   docker build -f service/deploy/gcp/Dockerfile -t tech-radar-service .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY service/requirements.txt service/requirements.txt
RUN pip install --no-cache-dir -r service/requirements.txt

# repo code the service imports (radar_core, learning_core, runner, scrapers,
# build_site) + the unchanged frontend + the seed content for `cli import`
COPY radar_core.py learning_core.py runner.py build_site.py build_learning.py ./
COPY scrapers/ scrapers/
COPY web/ web/
COPY content/tech/ content/tech/
COPY content/learning/ content/learning/
COPY service/ service/

RUN useradd --uid 10001 --no-create-home radar && chown -R radar /app
USER radar

# Cloud Run sets PORT. The discovery job overrides the command:
#   python -m service.discover --workspace default
CMD ["python", "-m", "service.api"]
