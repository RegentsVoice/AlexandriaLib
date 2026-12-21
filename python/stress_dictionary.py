"""Offline lookup of the separately licensed Russian stress data."""
import gzip
import hashlib
import os
import re
import sqlite3
import tempfile
from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "assets" / "stress" / "ru-stress.tsv.gz"
VOWELS = frozenset("аеёиоуыэюя")
WORDS = re.compile(r"[А-Яа-яЁё+]+(?:[-‑][А-Яа-яЁё+]+)*")

AMBIGUOUS = frozenset(("замок мука атлас дорога острота орган ирис пила "
                       "стоит плачу руки ноги окна замки полки "
                       "кружки стрелки пропасть уже все").split())


class StressDictionary:
    def __init__(self, data: Path, cache: Path):
        self.connection = None
        self.version = "none"
        if not data.is_file():
            return
        digest = hashlib.sha256(data.read_bytes()).hexdigest()
        self.version = digest
        cache.mkdir(parents=True, exist_ok=True)
        database = cache / ("stress-" + digest + ".sqlite")
        if not database.exists():
            fd, name = tempfile.mkstemp(prefix="stress-", suffix=".tmp", dir=cache)
            os.close(fd)
            try:
                connection = sqlite3.connect(name)
                try:
                    connection.execute("CREATE TABLE words (word TEXT PRIMARY KEY, spoken TEXT NOT NULL) WITHOUT ROWID")
                    with gzip.open(data, "rt", encoding="utf-8") as source:
                        connection.executemany("INSERT OR REPLACE INTO words VALUES (?, ?)",
                                               (line.rstrip("\n").split("\t", 1) for line in source))
                    connection.commit()
                finally:
                    connection.close()
                try:
                    os.replace(name, database)
                except OSError:
                    if not database.exists():
                        raise
            finally:
                Path(name).unlink(missing_ok=True)
        self.connection = sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True, check_same_thread=False)

    @lru_cache(maxsize=50000)
    def lookup(self, word: str) -> str:
        if not self.connection:
            return word
        row = self.connection.execute("SELECT spoken FROM words WHERE word = ?", (word,)).fetchone()
        return row[0] if row else word

    def apply(self, text: str) -> str:
        def replace(match):
            word = match.group()
            lower = word.lower()
            
            if "+" in word or lower in AMBIGUOUS:
                return word
            if "ё" not in lower and sum(c in VOWELS for c in lower) < 2:
                return word
            spoken = self.lookup(lower)
            position = spoken.find("+")
            if position < 0:
                return word
            spelling = spoken.replace("+", "")
            if spelling == lower:
                return word[:position] + "+" + word[position:]
            
            if (position < len(lower) and lower[position] == "е" and
                    spelling == lower[:position] + "ё" + lower[position + 1:]):
                vowel = "Ё" if word[position].isupper() else "ё"
                return word[:position] + "+" + vowel + word[position + 1:]
            return word

        return WORDS.sub(replace, text)
