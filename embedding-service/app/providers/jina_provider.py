import asyncio
import logging
import time
from typing import Dict, List
import httpx

logger = logging.getLogger("embedding-service.jina")


class JinaEmbeddingProvider:
    """Optional Jina AI embeddings API fallback with multi-key rotation and cooldown tracking."""

    def __init__(self, api_url: str, model: str, keys: List[str], expected_dim: int = 384):
        self.api_url = api_url
        self.model = model
        self.keys = keys
        self.expected_dim = expected_dim
        self._cooldowns: Dict[str, float] = {}
        self._rr_index = 0

    @property
    def is_configured(self) -> bool:
        return len(self.keys) > 0

    def _is_healthy(self, key: str) -> bool:
        until = self._cooldowns.get(key)
        if not until:
            return True
        if time.time() > until:
            self._cooldowns.pop(key, None)
            return True
        return False

    def _mark_cooldown(self, key: str, seconds: float) -> None:
        self._cooldowns[key] = time.time() + seconds

    def _ordered_keys(self) -> List[str]:
        if len(self.keys) <= 1:
            return list(self.keys)
        self._rr_index = (self._rr_index + 1) % len(self.keys)
        rotated = [self.keys[(self._rr_index + i) % len(self.keys)] for i in range(len(self.keys))]
        return sorted(rotated, key=lambda k: 0 if self._is_healthy(k) else 1)

    async def embed_batch(self, texts: List[str], normalize: bool = True) -> List[List[float]]:
        if not self.is_configured:
            raise RuntimeError("No Jina API keys configured for fallback.")
        if not texts:
            return []

        last_error: Exception | None = None
        async with httpx.AsyncClient(timeout=30.0) as client:
            for round_idx in range(3):
                for key in self._ordered_keys():
                    if not self._is_healthy(key) and round_idx < 2:
                        continue
                    try:
                        res = await client.post(
                            self.api_url,
                            headers={
                                "Authorization": f"Bearer {key}",
                                "Content-Type": "application/json",
                            },
                            json={
                                "model": self.model,
                                "input": texts,
                                "dimensions": self.expected_dim,
                            },
                        )
                        if res.status_code == 200:
                            payload = res.json()
                            rows = sorted(payload.get("data", []), key=lambda r: r.get("index", 0))
                            vectors = [r["embedding"] for r in rows]
                            if len(vectors) != len(texts):
                                raise RuntimeError(f"Jina returned {len(vectors)} embeddings for {len(texts)} inputs.")
                            if normalize:
                                vectors = [_l2_normalize(v) for v in vectors]
                            return vectors

                        detail = res.text[:200]
                        last_error = RuntimeError(f"Jina API {res.status_code}: {detail}")
                        if res.status_code == 429:
                            self._mark_cooldown(key, 35)
                        elif res.status_code in (401, 403):
                            self._mark_cooldown(key, 300)
                        elif res.status_code >= 500:
                            self._mark_cooldown(key, 15)
                    except Exception as exc:
                        last_error = exc
                        self._mark_cooldown(key, 10)
                        logger.warning("Jina embedding request failed: %s", exc)

                if round_idx < 2:
                    await asyncio.sleep(1.0 * (round_idx + 1))

        raise last_error or RuntimeError("All Jina embedding API keys failed.")


def _l2_normalize(vec: List[float]) -> List[float]:
    norm = sum(x * x for x in vec) ** 0.5
    if norm == 0:
        return vec
    return [x / norm for x in vec]
