from __future__ import annotations

import os

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("RUST_LOG", "error")
os.environ.setdefault("HF_XET_LOG_LEVEL", "error")

_DEPRECATED = ("local_dir_use_symlinks",)


def _strip_kwargs(kwargs: dict) -> dict:
    for k in _DEPRECATED:
        kwargs.pop(k, None)
    return kwargs


def apply() -> None:
    try:
        import huggingface_hub as hub
    except ImportError:
        return

    if os.name == "nt":
        # Windows can allow a probe link yet reject a later cache link with
        # WinError 1314. Ask Hugging Face to use its copy/move fallback.
        from huggingface_hub import file_download

        file_download.are_symlinks_supported = lambda cache_dir=None: False

    for name in ("hf_hub_download", "snapshot_download", "try_to_load_from_cache"):
        fn = getattr(hub, name, None)
        if not callable(fn) or getattr(fn, "_al_patched", False):
            continue

        def _wrap(orig):
            def wrapped(*args, **kwargs):
                return orig(*args, **_strip_kwargs(kwargs))

            wrapped._al_patched = True
            return wrapped

        setattr(hub, name, _wrap(fn))

    try:
        from huggingface_hub import file_download as fd

        for name in ("hf_hub_download", "snapshot_download"):
            fn = getattr(fd, name, None)
            if not callable(fn) or getattr(fn, "_al_patched", False):
                continue

            def _wrap2(orig):
                def wrapped(*args, **kwargs):
                    return orig(*args, **_strip_kwargs(kwargs))

                wrapped._al_patched = True
                return wrapped

            setattr(fd, name, _wrap2(fn))
            if hasattr(hub, name):
                setattr(hub, name, getattr(fd, name))
    except Exception:
        pass


apply()
