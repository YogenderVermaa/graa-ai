import os
import re
from dataclasses import dataclass, field
from typing import List
from dotenv import load_dotenv

load_dotenv()


def _collect_jina_keys() -> List[str]:
    found: List[str] = []
    patterns = (
        re.compile(r"^EMBEDDINGS?_API_KEY.*$", re.IGNORECASE),
        re.compile(r"^EMBEDDINGS?_KEY.*$", re.IGNORECASE),
        re.compile(r"^JINA_API_KEY.*$", re.IGNORECASE),
    )
    for k, v in os.environ.items():
        if not v or not v.strip():
            continue
        if any(p.match(k) for p in patterns):
            found.append(v.strip())
    # Deduplicate preserving order
    return list(dict.fromkeys(found))


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    host: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: int(os.getenv("PORT", "8001")))
    provider: str = field(default_factory=lambda: os.getenv("EMBEDDING_PROVIDER", "local").strip().lower())
    model_name: str = field(default_factory=lambda: os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"))
    embedding_dim: int = field(default_factory=lambda: int(os.getenv("EMBEDDING_DIM", "384")))
    device: str = field(default_factory=lambda: os.getenv("EMBEDDING_DEVICE", "cpu"))
    preload_model: bool = field(default_factory=lambda: _parse_bool(os.getenv("EMBEDDING_PRELOAD"), True))
    api_key: str = field(default_factory=lambda: os.getenv("EMBEDDING_SERVICE_API_KEY", "").strip())

    enable_jina_fallback: bool = field(default_factory=lambda: _parse_bool(os.getenv("ENABLE_JINA_FALLBACK"), True))
    jina_api_url: str = field(default_factory=lambda: os.getenv("JINA_API_URL", os.getenv("EMBEDDINGS_API_URL", "https://api.jina.ai/v1/embeddings")))
    jina_model: str = field(default_factory=lambda: os.getenv("JINA_MODEL", os.getenv("EMBEDDINGS_MODEL", "jina-embeddings-v3")))
    jina_keys: List[str] = field(default_factory=_collect_jina_keys)

    cors_origins: List[str] = field(
        default_factory=lambda: [
            o.strip()
            for o in os.getenv("CORS_ORIGINS", "http://localhost:4000,http://localhost:3000").split(",")
            if o.strip()
        ]
    )


settings = Settings()
