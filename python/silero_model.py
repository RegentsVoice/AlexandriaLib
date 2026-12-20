"""Download the pinned Silero revision during setup and load it locally at runtime."""

from pathlib import Path

SILERO_REVISION = "e382298387332f2bf461fe6eadfde99104611b0c"


def load_silero(local_only=False):
    import torch

    if local_only:
        model_path = (Path(torch.hub.get_dir()) /
                      f"snakers4_silero-models_{SILERO_REVISION}" /
                      "src" / "silero" / "model" / "v5_5_ru.pt")
        if not model_path.is_file():
            raise FileNotFoundError(
                f"Silero model missing: {model_path}. Run npm run setup with internet access."
            )
        importer = torch.package.PackageImporter(str(model_path))
        return importer.load_pickle("tts_models", "model"), None

    return torch.hub.load(
        repo_or_dir=f"snakers4/silero-models:{SILERO_REVISION}",
        model="silero_tts",
        language="ru",
        speaker="v5_5_ru",
        trust_repo=True,
        # The exact upstream revision is pinned above. Avoid GitHub API
        # requests for branch validation on every fresh installation.
        skip_validation=True,
    )
