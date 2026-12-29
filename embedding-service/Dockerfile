FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PORT=8001

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Pre-download default embedding model into the image layer for fast cold starts
ARG PRELOAD_MODEL=sentence-transformers/all-MiniLM-L6-v2
ENV EMBEDDING_MODEL=${PRELOAD_MODEL}
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('${PRELOAD_MODEL}')"

COPY app ./app

EXPOSE 8001

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
