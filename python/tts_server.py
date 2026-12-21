import os
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
import io
import hashlib
import re
import threading
from pathlib import Path
from typing import Optional

import hf_compat
from tts_cache import TtsCache, positive_env
from tts_synthesis import apply_with_fallback
from tts_text import normalize_for_tts
from stress_dictionary import DATA as STRESS_DATA, StressDictionary
from silero_model import load_silero

import torch
import soundfile as sf
import numpy as np
from fastapi import FastAPI, HTTPException, Header
from fastapi.responses import Response
from pydantic import BaseModel, Field
from ruaccent import RUAccent

CACHE_DIR = Path(__file__).parent / "cache"
tts_cache = TtsCache(
    CACHE_DIR,
    per_user=positive_env("TTS_CACHE_MAX_FILES_PER_USER", 100),
    total=positive_env("TTS_CACHE_MAX_FILES", 400),
)
model_lock = threading.Lock()

print("Russian stress dictionary (local)...", flush=True)
try:
    stress_dictionary = StressDictionary(STRESS_DATA, CACHE_DIR / "stress")
    print("Stress dictionary ready" if stress_dictionary.connection else "Stress dictionary not installed", flush=True)
except Exception as error:
    print("Stress dictionary unavailable:", str(error)[:300], flush=True)
    stress_dictionary = None

SAMPLE_RATE = 48000
AVAILABLE_SPEAKERS = ["xenia", "aidar", "eugene", "kseniya", "baya"]


print("RUAccent (local)...", flush=True)
accentizer = None
try:
    accentizer = RUAccent()
    accentizer.load(
        omograph_model_size="turbo3.1",
        use_dictionary=True,
        device="CPU",
    )
    print("RUAccent ok", flush=True)
except Exception as error:
    accentizer = None
    print("RUAccent unavailable; using Silero stress:", repr(error)[:300], flush=True)
print("Silero TTS...", flush=True)
device = torch.device("cpu")
model, _ = load_silero(local_only=True)
model.to(device)
print("Silero ok", flush=True)

app = FastAPI(title="AlexandriaLib TTS", version="1.0.0")

class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    speaker: str = Field(default="xenia")
    speed: float = Field(default=1.0, ge=0.5, le=2.0)

def get_cache_key(text: str, speaker: str, speed: float, user_id: str) -> str:
    dictionary_version = stress_dictionary.version if stress_dictionary else "none"
    raw = f"tts-text-v3|{dictionary_version}|{user_id}|{text}|{speaker}|{speed:.2f}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def synthesize(text: str, speaker: str = "xenia", speed: float = 1.0) -> bytes:
    if speaker not in AVAILABLE_SPEAKERS:
        raise ValueError(f"Неизвестный голос. Доступны: {AVAILABLE_SPEAKERS}")

    text = normalize_for_tts(text or "")
    if not text:
        raise ValueError("Пустой текст")

    protected = []
    def _protect_plus(m):
        protected.append(m.group(0))
        return "ПРОТ" + str(len(protected) - 1) + "Х"

    text_for_acc = re.sub(r"\S*\+\S*", _protect_plus, text)
    use_stress = accentizer is not None
    try:
        text_with_stress = accentizer.process_all(text_for_acc) if use_stress else text_for_acc
    except Exception as e:
        print("RUAccent error:", e)
        text_with_stress = text_for_acc
        use_stress = False

    if not (text_with_stress or "").strip():
        text_with_stress = text_for_acc

    for i, p in enumerate(protected):
        text_with_stress = text_with_stress.replace("ПРОТ" + str(i) + "Х", p)
        text_with_stress = text_with_stress.replace("прот" + str(i) + "х", p)

    if stress_dictionary:
        text_with_stress = stress_dictionary.apply(text_with_stress)

    chunks = apply_with_fallback(model, text_with_stress, text, speaker, SAMPLE_RATE,
                                 use_stress=use_stress)
    arrays = [a.detach().cpu().numpy() if torch.is_tensor(a) else np.asarray(a) for a in chunks]
    audio_np = np.concatenate(arrays) if len(arrays) > 1 else arrays[0]

    if abs(speed - 1.0) > 0.01:
        from scipy import signal
        new_length = int(len(audio_np) / speed)
        audio_np = signal.resample(audio_np, new_length)

    buf = io.BytesIO()
    sf.write(buf, audio_np, SAMPLE_RATE, format="WAV")
    buf.seek(0)
    return buf.read()

@app.get("/health")
async def health():
    return {
        "status": "ok",
        "speakers": AVAILABLE_SPEAKERS,
        "sample_rate": SAMPLE_RATE,
        "accentizer": accentizer is not None,
    }

@app.post("/tts")
def tts(req: TTSRequest, x_alexandria_user: Optional[str] = Header(default=None)):
    if not x_alexandria_user or not x_alexandria_user.isdecimal():
        raise HTTPException(status_code=401, detail="User required")
    normalized = normalize_for_tts(req.text)
    if not normalized:
        raise HTTPException(status_code=400, detail="Пустой текст")
    cache_key = get_cache_key(normalized, req.speaker, req.speed, x_alexandria_user)
    data = tts_cache.get(x_alexandria_user, cache_key)
    if data is not None:
        return Response(
            content=data,
            media_type="audio/wav",
            headers={"X-Cache": "HIT", "Content-Disposition": "inline; filename=tts.wav"},
        )



    with model_lock:
        data = tts_cache.get(x_alexandria_user, cache_key)
        if data is not None:
            return Response(content=data, media_type="audio/wav", headers={"X-Cache": "HIT"})
        try:
            data = synthesize(normalized, req.speaker, req.speed)
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))
        try:
            tts_cache.put(x_alexandria_user, cache_key, data)
        except OSError as e:
            print("TTS cache write failed:", e, flush=True)

    return Response(
        content=data,
        media_type="audio/wav",
        headers={"X-Cache": "MISS", "Content-Disposition": "inline; filename=tts.wav"},
    )

@app.get("/speakers")
async def speakers():
    return {"speakers": AVAILABLE_SPEAKERS}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="info")
