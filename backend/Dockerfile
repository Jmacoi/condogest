FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --create-home app && mkdir -p /app/staticfiles /app/media
COPY --chown=app:app . .
RUN DB_ENGINE=sqlite DEBUG=False SECRET_KEY=build-only-key python manage.py collectstatic --noinput \
    && chown -R app:app /app
USER app
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn config.wsgi:application --bind 0.0.0.0:${PORT:-8000} --workers ${WEB_CONCURRENCY:-2} --threads ${GUNICORN_THREADS:-2} --max-requests 1000 --max-requests-jitter 100 --preload --timeout 120"]
