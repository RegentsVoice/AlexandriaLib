"""Bounded, per-user LRU cache for synthesized WAV files."""

import os
import re
import tempfile
import threading
from pathlib import Path
from typing import Optional

_ENTRY = re.compile(r"u([0-9]+)-[a-f0-9]{64}\.wav\Z")


def positive_env(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, str(default)))
        return value if value > 0 else default
    except ValueError:
        return default


class TtsCache:
    def __init__(self, directory: Path, per_user: int = 100, total: int = 400):
        if per_user < 1 or total < 1:
            raise ValueError("Cache limits must be positive")
        self.directory = directory
        self.per_user = per_user
        self.total = total
        self.lock = threading.Lock()
        directory.mkdir(parents=True, exist_ok=True)
        with self.lock:
            self._prune()

    def _path(self, user_id: str, key: str) -> Path:
        if not re.fullmatch(r"[0-9]+", user_id) or not re.fullmatch(r"[a-f0-9]{64}", key):
            raise ValueError("Invalid cache key")
        return self.directory / f"u{user_id}-{key}.wav"

    def get(self, user_id: str, key: str) -> Optional[bytes]:
        path = self._path(user_id, key)
        with self.lock:
            try:
                data = path.read_bytes()
            except OSError:
                return None
            try:
                os.utime(path, None)
            except OSError:
                pass
            return data

    def put(self, user_id: str, key: str, data: bytes) -> None:
        path = self._path(user_id, key)
        with self.lock:
            temp = None
            try:
                with tempfile.NamedTemporaryFile(dir=self.directory, suffix=".tmp", delete=False) as f:
                    temp = Path(f.name)
                    f.write(data)
                os.replace(temp, path)
                self._prune()
            finally:
                if temp is not None:
                    try:
                        temp.unlink(missing_ok=True)
                    except OSError:
                        pass

    def _prune(self) -> None:
        entries = []
        for path in self.directory.glob("*.wav"):
            try:
                entries.append((path.stat().st_mtime_ns, path))
            except OSError:
                continue
        entries.sort(key=lambda item: (item[0], item[1].name))
        counts = {}
        for _, path in reversed(entries):
            match = _ENTRY.fullmatch(path.name)
            if match:
                user = match.group(1)
                counts[user] = counts.get(user, 0) + 1
                if counts[user] > self.per_user:
                    try:
                        path.unlink()
                    except OSError:
                        pass
        remaining = []
        for entry in entries:
            if entry[1].exists():
                remaining.append(entry[1])
        for path in remaining[:max(0, len(remaining) - self.total)]:
            try:
                path.unlink()
            except OSError:
                pass
