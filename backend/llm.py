"""
Free LLM provider abstraction.
All providers use the OpenAI-compatible chat completions API.

Supported (all 100% free, no credit card):
  groq       - Groq Cloud (llama-3.1-8b-instant) - fastest, 14k req/day free
  gemini     - Google Gemini Flash (gemini-2.0-flash) - 15 req/min free
  openrouter - OpenRouter free tier (meta-llama/llama-3.1-8b-instruct:free)
  ollama     - Local Ollama (llama3.2 or any installed model) - fully offline
"""

import httpx, json, os
from typing import AsyncGenerator

PROVIDERS = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "model": "llama-3.1-8b-instant",
        "name": "Groq (llama-3.1-8b) — free 14k req/day",
        "signup": "https://console.groq.com",
        "key_prefix": "gsk_",
        "key_hint": "gsk_...",
        "note": "Free forever. Get key at console.groq.com in 30 seconds."
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "model": "gemini-2.0-flash",
        "name": "Google Gemini Flash — free 15 req/min",
        "signup": "https://aistudio.google.com/apikey",
        "key_prefix": "AIza",
        "key_hint": "AIza...",
        "note": "Free tier. Get key at aistudio.google.com in 60 seconds."
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "model": "meta-llama/llama-3.1-8b-instruct:free",
        "name": "OpenRouter (llama-3.1-8b free)",
        "signup": "https://openrouter.ai/keys",
        "key_prefix": "sk-or-",
        "key_hint": "sk-or-v1-...",
        "note": "Free models available with no credits needed. Get key at openrouter.ai."
    },
    "ollama": {
        "base_url": "http://localhost:11434/v1",
        "model": "llama3.2",
        "name": "Ollama (local, fully offline)",
        "signup": "https://ollama.com",
        "key_prefix": "",
        "key_hint": "none needed",
        "note": "Runs locally. Install ollama + run: ollama pull llama3.2"
    }
}

class LLMProvider:
    def __init__(self, provider: str, api_key: str = "", model_override: str = ""):
        if provider not in PROVIDERS:
            raise ValueError(f"Unknown provider: {provider}. Choose from: {list(PROVIDERS.keys())}")
        self.config = PROVIDERS[provider]
        self.provider = provider
        self.api_key = api_key or os.environ.get("LLM_API_KEY", "ollama")
        self.model = model_override or self.config["model"]

    def _headers(self) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.provider == "ollama":
            headers["Authorization"] = "Bearer ollama"
        else:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.provider == "openrouter":
            headers["HTTP-Referer"] = "http://localhost:3001"
            headers["X-Title"] = "Dashboard Bot / SOC2 Collector"
        return headers

    async def chat(self, messages: list, system: str = "", max_tokens: int = 1024, tools: list = None, json_mode: bool = False) -> dict:
        """Single chat completion. Returns full response dict."""
        body = {
            "model": self.model,
            "max_tokens": max_tokens,
            "messages": ([{"role": "system", "content": system}] if system else []) + messages
        }
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        if json_mode and self.provider not in ("ollama",):
            body["response_format"] = {"type": "json_object"}

        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                f"{self.config['base_url']}/chat/completions",
                headers=self._headers(),
                json=body
            )

        if resp.status_code != 200:
            raise Exception(f"LLM API error ({self.provider}): {resp.status_code} {resp.text[:300]}")

        return resp.json()

    def extract_text(self, response: dict) -> str:
        """Extract text content from a chat completion response."""
        try:
            return response["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError):
            return ""

    def extract_tool_calls(self, response: dict) -> list:
        """Extract tool calls from a response (OpenAI-compatible format)."""
        try:
            return response["choices"][0]["message"].get("tool_calls", []) or []
        except (KeyError, IndexError):
            return []

    def stop_reason(self, response: dict) -> str:
        try:
            return response["choices"][0].get("finish_reason", "stop")
        except (KeyError, IndexError):
            return "stop"

    async def chat_with_tools(self, messages: list, system: str, tools: list, max_iters: int = 6):
        """
        Run an agentic tool-use loop.
        Yields dicts: {"type": "tool_call", "name": ..., "args": ..., "result": ...}
                      {"type": "text", "content": ...}
                      {"type": "done"}
        """
        msgs = list(messages)
        if system:
            msgs = [{"role": "system", "content": system}] + msgs

        for iteration in range(max_iters):
            body = {
                "model": self.model,
                "max_tokens": 1024,
                "messages": msgs,
                "tools": tools,
                "tool_choice": "auto"
            }
            if self.provider == "openrouter":
                body["headers"] = {"HTTP-Referer": "http://localhost:3001"}

            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    f"{self.config['base_url']}/chat/completions",
                    headers=self._headers(),
                    json=body
                )

            if resp.status_code != 200:
                yield {"type": "error", "content": f"API error: {resp.status_code} {resp.text[:200]}"}
                return

            data = resp.json()
            choice = data["choices"][0]
            finish = choice.get("finish_reason", "stop")
            msg = choice["message"]

            # Add assistant message to history
            msgs.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": msg.get("tool_calls", [])})

            # Yield any text
            if msg.get("content"):
                yield {"type": "text", "content": msg["content"]}

            if finish == "tool_calls" or msg.get("tool_calls"):
                tool_results = []
                for tc in msg.get("tool_calls", []):
                    fn = tc["function"]
                    args = json.loads(fn["arguments"])
                    yield {"type": "tool_call", "name": fn["name"], "args": args, "id": tc["id"]}
                    # Caller must send back results via send() — we use a callback pattern here
                    # Instead, we yield and the caller appends tool results
                    tool_results.append({"tool_call_id": tc["id"], "name": fn["name"], "args": args})

                yield {"type": "awaiting_tool_results", "calls": tool_results}
                return  # Caller resumes the generator with results

            if finish in ("stop", "end_turn", "length"):
                yield {"type": "done"}
                return

        yield {"type": "done"}
