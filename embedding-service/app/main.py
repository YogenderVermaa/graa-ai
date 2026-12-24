import hmac
import logging
import os
from contextlib import asynccontextmanager
from typing import List, Optional, Tuple

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .providers.jina_provider import JinaEmbeddingProvider
from .providers.local_provider import LocalEmbeddingProvider
from .schemas import (
    EmbedBatchRequest,
    EmbedBatchResponse,
    EmbedRequest,
    EmbedResponse,
    HealthResponse,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("embedding-service")

local_provider = LocalEmbeddingProvider(
    model_name=settings.model_name,
    expected_dim=settings.embedding_dim,
    device=settings.device,
)
jina_provider = JinaEmbeddingProvider(
    api_url=settings.jina_api_url,
    model=settings.jina_model,
    keys=settings.jina_keys,
    expected_dim=settings.embedding_dim,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.provider == "local" and settings.preload_model:
        try:
            local_provider.load()
        except Exception as exc:
            logger.warning("Local model failed to preload at startup (%s). Will retry or use fallback.", exc)
    yield


app = FastAPI(
    title="Graa AI Embedding Microservice",
    description="Dedicated Python FastAPI microservice generating 384-dim semantic vectors using local sentence-transformers with optional Jina AI fallback.",
    version="1.0.0",
    lifespan=lifespan,
)

allow_origins = settings.cors_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins if allow_origins else [],
    allow_credentials=bool(allow_origins and "*" not in allow_origins),
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Key"],
)


def verify_api_key(x_api_key: Optional[str] = Header(default=None, alias="X-API-Key")) -> None:
    is_prod = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development")).lower() == "production"
    if not settings.api_key:
        if is_prod:
            raise HTTPException(
                status_code=503,
                detail="EMBEDDING_SERVICE_API_KEY must be configured in production.",
            )
        return
    if not x_api_key or not hmac.compare_digest(x_api_key, settings.api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key header.")


async def compute_embeddings(texts: List[str], normalize: bool = True) -> Tuple[List[List[float]], str, str]:
    clean_texts = [t.strip() for t in texts]
    if any(not t for t in clean_texts):
        raise HTTPException(status_code=400, detail="Input texts must not be empty.")

    if settings.provider == "jina":
        try:
            vectors = await jina_provider.embed_batch(clean_texts, normalize=normalize)
            return vectors, jina_provider.model, "jina"
        except Exception as jina_err:
            logger.warning("Primary Jina provider failed (%s); falling back to local model.", jina_err)
            vectors = await local_provider.embed_batch(clean_texts, normalize=normalize)
            return vectors, local_provider.model_name, "local"

    # Default: local sentence-transformers primary, optional Jina fallback
    try:
        vectors = await local_provider.embed_batch(clean_texts, normalize=normalize)
        return vectors, local_provider.model_name, "local"
    except Exception as local_err:
        if settings.enable_jina_fallback and jina_provider.is_configured:
            logger.warning("Local model failed (%s); falling back to Jina AI API.", local_err)
            vectors = await jina_provider.embed_batch(clean_texts, normalize=normalize)
            return vectors, jina_provider.model, "jina"
        raise HTTPException(
            status_code=503,
            detail=f"Embedding computation failed: {local_err}",
        ) from local_err


@app.get("/", response_model=HealthResponse)
@app.get("/health", response_model=HealthResponse)
def health_check():
    return HealthResponse(
        status="ok",
        service="graa-ai-embedding-service",
        provider=settings.provider,
        model=jina_provider.model if settings.provider == "jina" else local_provider.model_name,
        model_loaded=local_provider.is_loaded,
        dimension=settings.embedding_dim,
        jina_fallback_configured=jina_provider.is_configured,
        error=local_provider.load_error,
    )


@app.post("/embed", response_model=EmbedResponse, dependencies=[Depends(verify_api_key)])
async def embed_single(req: EmbedRequest):
    vectors, model, provider = await compute_embeddings([req.text], normalize=req.normalize)
    vec = vectors[0]
    return EmbedResponse(
        embedding=vec,
        dimension=len(vec),
        model=model,
        provider=provider,
    )


@app.post("/embed/batch", response_model=EmbedBatchResponse, dependencies=[Depends(verify_api_key)])
async def embed_batch(req: EmbedBatchRequest):
    vectors, model, provider = await compute_embeddings(req.texts, normalize=req.normalize)
    dim = len(vectors[0]) if vectors else settings.embedding_dim
    return EmbedBatchResponse(
        embeddings=vectors,
        count=len(vectors),
        dimension=dim,
        model=model,
        provider=provider,
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False)
