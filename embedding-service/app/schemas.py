from typing import List, Optional
from pydantic import BaseModel, Field


class EmbedRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=50_000, description="Single text string to embed")
    normalize: bool = Field(default=True, description="Whether to L2-normalize the output vector")


class EmbedBatchRequest(BaseModel):
    texts: List[str] = Field(..., min_length=1, max_length=256, description="List of texts to embed in one batch")
    normalize: bool = Field(default=True, description="Whether to L2-normalize output vectors")


class EmbedResponse(BaseModel):
    embedding: List[float]
    dimension: int
    model: str
    provider: str


class EmbedBatchResponse(BaseModel):
    embeddings: List[List[float]]
    count: int
    dimension: int
    model: str
    provider: str


class HealthResponse(BaseModel):
    status: str
    service: str
    provider: str
    model: str
    model_loaded: bool
    dimension: int
    jina_fallback_configured: bool
    error: Optional[str] = None
