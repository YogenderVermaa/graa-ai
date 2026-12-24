import asyncio
import logging
import threading
from typing import List, Optional

logger = logging.getLogger("embedding-service.local")


class LocalEmbeddingProvider:
    """Thread-safe local sentence-transformers embedding provider (default: all-MiniLM-L6-v2, 384-dim)."""

    def __init__(self, model_name: str, expected_dim: int = 384, device: str = "cpu"):
        self.model_name = model_name
        self.expected_dim = expected_dim
        self.device = device
        self._model = None
        self._lock = threading.Lock()
        self.load_error: Optional[str] = None

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def load(self) -> None:
        if self._model is not None:
            return
        with self._lock:
            if self._model is not None:
                return
            try:
                from sentence_transformers import SentenceTransformer

                logger.info("Loading local embedding model '%s' on device '%s'...", self.model_name, self.device)
                model = SentenceTransformer(self.model_name, device=self.device)
                self._model = model
                self.load_error = None
                logger.info("Loaded local embedding model '%s' successfully.", self.model_name)
            except Exception as exc:
                self.load_error = str(exc)
                logger.exception("Failed to load local embedding model '%s'", self.model_name)
                raise

    def _encode_sync(self, texts: List[str], normalize: bool = True) -> List[List[float]]:
        self.load()
        assert self._model is not None

        vectors = self._model.encode(
            texts,
            batch_size=32,
            normalize_embeddings=normalize,
            convert_to_numpy=True,
            show_progress_bar=False,
        )

        results: List[List[float]] = []
        for vec in vectors:
            arr = vec.tolist()
            if len(arr) > self.expected_dim:
                arr = arr[: self.expected_dim]
            elif len(arr) < self.expected_dim:
                raise RuntimeError(
                    f"Model '{self.model_name}' produced {len(arr)}-dim vectors, expected {self.expected_dim}."
                )
            results.append(arr)
        return results

    async def embed_batch(self, texts: List[str], normalize: bool = True) -> List[List[float]]:
        if not texts:
            return []
        return await asyncio.to_thread(self._encode_sync, texts, normalize)
