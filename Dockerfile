FROM python:3.11-slim

WORKDIR /app
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY brain /app/brain
COPY migrations /app/migrations
COPY alembic.ini /app/alembic.ini
COPY examples /app/examples
COPY templates /app/templates
COPY scripts /app/scripts

EXPOSE 8000
CMD ["python", "-m", "uvicorn", "brain.platform.api:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
