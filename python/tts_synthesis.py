"""Helpers for retrying Silero synthesis without dropping text."""


def split_text(text: str, limit: int = 400) -> list[str]:
    if limit < 2:
        raise ValueError("limit must be at least 2")
    parts = []
    remaining = text.strip()
    while remaining:
        if len(remaining) <= limit:
            parts.append(remaining)
            break
        cut = max(remaining.rfind(" ", 0, limit + 1), remaining.rfind("\n", 0, limit + 1))
        if cut < limit // 2:
            cut = limit
        parts.append(remaining[:cut].strip())
        remaining = remaining[cut:].lstrip()
    return parts


def apply_with_fallback(model, stressed, plain, speaker, sample_rate, use_stress=True):
    try:
        return [model.apply_tts(
            text=stressed, speaker=speaker, sample_rate=sample_rate,
            put_accent=not use_stress, put_yo=True, put_stress_homo=False, put_yo_homo=False,
        )]
    except Exception as error:
        print("apply_tts failed:", type(error).__name__, repr(error)[:300], "retry plain", flush=True)

    return [
        model.apply_tts(
            text=part, speaker=speaker, sample_rate=sample_rate,
            put_accent=True, put_yo=True,
        )
        for part in split_text(plain)
    ]
