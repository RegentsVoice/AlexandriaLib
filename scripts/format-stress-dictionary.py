"""Convert the attributed upstream Russian stress table to +vowel TSV.

Usage: python scripts/format-stress-dictionary.py ru-stress-dict.gz ru-yo-dict.gz
"""
import gzip
import hashlib
import sys
from pathlib import Path

SOURCE_SHA256 = "adf32b9cd1059597a14519a8f9348f9dc53e9dfb79e0e42989e884e108f41185"
YO_SHA256 = "4ecd5a0f29d7b528a1e4a85d62d4a376eb48834654fa76356924a542094c6d74"
VOWELS = frozenset("аеёиоуыэюя")
ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "assets" / "stress" / "ru-stress.tsv.gz"


def convert(source: Path, yo_source: Path) -> int:
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected upstream SHA-256")
    if hashlib.sha256(yo_source.read_bytes()).hexdigest() != YO_SHA256:
        raise ValueError("Unexpected ё dictionary SHA-256")
    with gzip.open(yo_source, "rt", encoding="utf-8") as src:
        yo_positions = {word: {int(p) - 1 for p in position.split(",")}
                        for word, position in (line.rstrip("\n").split("\t") for line in src)}
    DEST.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with gzip.open(source, "rt", encoding="utf-8") as src, DEST.open("wb") as raw:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as compressed:
            for line in src:
                word, position = line.rstrip("\n").split("\t")
                index = int(position) - 1
                if not 0 <= index < len(word) or word[index] not in VOWELS:
                    continue
                spelling = word
                if index in yo_positions.get(word, ()) and word[index] == "е":
                    spelling = word[:index] + "ё" + word[index + 1:]
                spoken = spelling[:index] + "+" + spelling[index:]
                compressed.write((word + "\t" + spoken + "\n").encode("utf-8"))
                count += 1
    return count


if __name__ == "__main__":
    print("Converted entries:", convert(Path(sys.argv[1]), Path(sys.argv[2])))
