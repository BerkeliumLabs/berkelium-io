# OpenAI-Compatible Proxy

When `litert-lm serve` is running through Berkelium IO, the Rust HTTP proxy exposes OpenAI-compatible endpoints locally (default `http://127.0.0.1:9379/v1`).

All requests routed through the proxy — whether from the built-in **Chat** / **Embeddings** views or external tools — are automatically recorded in **Analytics** (`prompt_tokens`, `completion_tokens`, `total_tokens`, latency, and model ID).

## Supported Endpoints

| Endpoint | Method | Description |
| --- | --- | --- |
| `/v1/models` | `GET` | List available local `.litertlm` models |
| `/v1/chat/completions` | `POST` | Chat completions (supports streaming) |
| `/v1/embeddings` | `POST` | Generate vector embeddings |

## Example: `curl`

```sh
curl http://127.0.0.1:9379/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "your-local-model",
    "messages": [
      { "role": "user", "content": "Hello from Berkelium IO" }
    ]
  }'
```

## Example: OpenAI Python SDK

Point any OpenAI-compatible client at `http://127.0.0.1:9379/v1`:

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:9379/v1",
    api_key="local",  # any non-empty string
)

response = client.chat.completions.create(
    model="your-local-model",
    messages=[{"role": "user", "content": "Summarize local inference."}],
)
print(response.choices[0].message.content)
```
