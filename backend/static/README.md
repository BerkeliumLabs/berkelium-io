# Model & Cache Storage

This directory is **not** served over HTTP. It is used exclusively by the backend inference engine:

- `backend/static/models/`: Place your manually downloaded `.litertlm` model files here (e.g. `gemma-4-*.litertlm`).
  - The service **never** downloads models automatically.
  - Set `LITERT_MODEL_PATH` to choose a default model at startup, or leave it unset to load the first `.litertlm` file found (or load lazily by `model` ID in requests).
  - Optional `<model-id>.json` sidecar files may declare capabilities (e.g. `{"vision": true, "audio": true, "video": true, "reasoning": true, "tools": true}`).
- `backend/static/cache/`: Stores compiled LiteRT-LM artifacts (`cache_dir`). Safe to delete when upgrading models or `litert-lm-api`.
