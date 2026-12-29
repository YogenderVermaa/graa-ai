# Graa AI Embedding Microservice

Dedicated Python FastAPI microservice for generating 384-dimensional text embeddings used by the NestJS backend's pgvector RAG pipeline.

## Features
- **Primary provider**: Local `sentence-transformers` (`all-MiniLM-L6-v2`, 384-dim) — zero API cost.
- **Optional fallback**: Jina AI Embeddings API with multi-key rotation and cooldown tracking.
- **API endpoints**:
  - `GET /health` — service status, model load state, configured dimension, fallback availability
  - `POST /embed` — embed a single text `{ "text": "..." }`
  - `POST /embed/batch` — embed multiple texts `{ "texts": ["..."] }`
- Optional `X-API-Key` header protection via `EMBEDDING_SERVICE_API_KEY`.

## Local Setup

```bash
cd embedding-service
python -m venv .venv
.venv\Scripts\activate  # Windows
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```
