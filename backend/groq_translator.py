"""
Translation via the Groq Cloud API (OpenAI-compatible chat completions).

Replaces the previous local NLLB-200 / transformers pipeline: no model download,
no torch, no multi-gigabyte cache — just a fast hosted LLM call.

Configuration (backend/.env or real environment variables):
    GROQ_API_KEY   required
    GROQ_MODEL     optional, defaults to openai/gpt-oss-120b
"""
import json
import os
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

import requests
from requests.adapters import HTTPAdapter

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-120b"
REQUEST_TIMEOUT = 30
CACHE_SIZE = 20000

# Translations are deterministic enough to be worth keeping across restarts:
# a warm cache turns a ~600 ms API round trip into a dict lookup.
CACHE_PATH = os.path.join(os.path.dirname(__file__), "..", "cache", "translation-cache.json")
CACHE_FLUSH_EVERY = 25

# Concurrent workers for multi-sentence / multi-chunk requests.
BATCH_WORKERS = 4
# Number of short dictionary words packed into a single LLM prompt in translate_many.
# Packing 25 words into 1 prompt avoids hitting Groq's 30 RPM free-tier limit
# when translating 60-100 words on a vocabulary page or Anki export.
WORDS_PER_LLM_CHUNK = 25

# The gpt-oss models are reasoning models: max_tokens covers the (hidden)
# reasoning tokens too, so the budget has to stay well above the visible
# answer length or the content comes back empty.
WORD_TOKEN_BUDGET = 512
SENTENCE_TOKEN_BUDGET_BASE = 1024
SENTENCE_TOKEN_BUDGET_MAX = 4096

LANGUAGE_NAMES = {
    "en": "English",
    "es": "Spanish",
    "de": "German",
    "ru": "Russian",
    "pl": "Polish",
    "fr": "French",
    "it": "Italian",
    "pt": "Portuguese",
    "nl": "Dutch",
    "uk": "Ukrainian",
    "cs": "Czech",
    "tr": "Turkish",
    "sv": "Swedish",
    "ja": "Japanese",
    "zh": "Chinese",
    "ko": "Korean",
    "ar": "Arabic",
    "he": "Hebrew",
    "hi": "Hindi",
}

LEGACY_CODES = {
    "eng_Latn": "en",
    "spa_Latn": "es",
    "deu_Latn": "de",
    "rus_Cyrl": "ru",
    "pol_Latn": "pl",
    "fra_Latn": "fr",
    "ita_Latn": "it",
    "por_Latn": "pt",
    "nld_Latn": "nl",
    "ukr_Cyrl": "uk",
    "ces_Latn": "cs",
    "tur_Latn": "tr",
    "swe_Latn": "sv",
    "jpn_Jpan": "ja",
    "zho_Hans": "zh",
    "kor_Hang": "ko",
    "arb_Arab": "ar",
    "heb_Hebr": "he",
    "hin_Deva": "hi",
}

VERBOSE_TO_ISO = {name.lower(): iso for iso, name in LANGUAGE_NAMES.items()}

ENV_PATH = os.path.join(os.path.dirname(__file__), ".env")

THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", flags=re.DOTALL)
LEADING_LABEL_RE = re.compile(r"^[A-Za-zА-Яа-я ]{0,20}:\s*")
CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", flags=re.IGNORECASE)


def _write_dotenv(updates: dict):
    """Persist keys into backend/.env, keeping any other lines and comments intact."""
    lines = []
    if os.path.exists(ENV_PATH):
        with open(ENV_PATH, "r", encoding="utf-8") as fh:
            lines = fh.read().splitlines()

    remaining = dict(updates)
    out = []
    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in remaining:
                out.append(f"{key}={remaining.pop(key)}")
                continue
        out.append(line)

    for key, value in remaining.items():
        out.append(f"{key}={value}")

    with open(ENV_PATH, "w", encoding="utf-8") as fh:
        fh.write("\n".join(out).rstrip("\n") + "\n")


def _load_dotenv():
    """Minimal .env reader so the backend needs no extra dependency."""
    if not os.path.exists(ENV_PATH):
        return
    try:
        with open(ENV_PATH, "r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = value
    except Exception as e:
        print(f"  [WARN] Could not read backend/.env: {e}")


class GroqTranslator:
    def __init__(self):
        _load_dotenv()
        self.api_key = os.environ.get("GROQ_API_KEY", "").strip()
        self.model = os.environ.get("GROQ_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
        self._cache = OrderedDict()
        self._supports_reasoning_effort = True

        self._lock = threading.Lock()
        self._inflight = {}
        self._dirty = 0

        self._session = requests.Session()
        adapter = HTTPAdapter(pool_connections=4, pool_maxsize=BATCH_WORKERS * 2)
        self._session.mount("https://", adapter)
        self._pool = ThreadPoolExecutor(max_workers=BATCH_WORKERS)

        self._load_disk_cache()

        if self.api_key:
            print(f"  [OK] Groq translator ready (model: {self.model}).")
        else:
            print("  [WARN] GROQ_API_KEY is not set - translation will return an error.")
            print("         Add it to backend/.env (see backend/.env.example).")

    # ------------------------------------------------------------- disk cache

    def _load_disk_cache(self):
        try:
            if not os.path.exists(CACHE_PATH):
                return
            with open(CACHE_PATH, "r", encoding="utf-8") as fh:
                stored = json.load(fh)
            for key, value in stored.items():
                # Key format: "model src tgt text" — maxsplit=3 preserves spaces in sentences!
                parts = key.split(" ", 3)
                if len(parts) == 4:
                    self._cache[tuple(parts)] = value
            while len(self._cache) > CACHE_SIZE:
                self._cache.popitem(last=False)
            print(f"  [OK] Loaded {len(self._cache)} cached translations.")
        except Exception as e:
            print(f"  [WARN] Could not read the translation cache: {e}")

    def _flush_disk_cache(self):
        try:
            os.makedirs(os.path.dirname(CACHE_PATH), exist_ok=True)
            with self._lock:
                snapshot = {" ".join(k): v for k, v in self._cache.items()}
                self._dirty = 0
            tmp = CACHE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(snapshot, fh, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, CACHE_PATH)
        except Exception as e:
            print(f"  [WARN] Could not write the translation cache: {e}")

    def flush(self):
        """Persist anything still only held in memory (called on shutdown)."""
        if self._dirty:
            self._flush_disk_cache()
        try:
            self._pool.shutdown(wait=False)
        except Exception:
            pass

    # --------------------------------------------------------- configuration

    def get_config(self) -> dict:
        key = self.api_key
        if key:
            preview = f"{key[:6]}...{key[-4:]}" if len(key) > 12 else "*" * len(key)
        else:
            preview = ""
        return {
            "configured": bool(key),
            "key_preview": preview,
            "model": self.model,
            "default_model": DEFAULT_MODEL,
        }

    def set_config(self, api_key=None, model=None) -> dict:
        updates = {}

        if api_key is not None:
            api_key = api_key.strip()
            self.api_key = api_key
            os.environ["GROQ_API_KEY"] = api_key
            updates["GROQ_API_KEY"] = api_key

        if model is not None:
            model = model.strip() or DEFAULT_MODEL
            if model != self.model:
                with self._lock:
                    self._cache.clear()
                    self._dirty = 0
                try:
                    if os.path.exists(CACHE_PATH):
                        os.remove(CACHE_PATH)
                except OSError:
                    pass
            self.model = model
            os.environ["GROQ_MODEL"] = model
            updates["GROQ_MODEL"] = model
            self._supports_reasoning_effort = True

        if updates:
            _write_dotenv(updates)

        return self.get_config()

    # ---------------------------------------------------------------- helpers

    def _get_iso(self, lang: str) -> str:
        if not lang:
            return ""
        lang = lang.strip()
        if lang in LEGACY_CODES:
            return LEGACY_CODES[lang]
        lowered = lang.lower()
        if len(lowered) == 2:
            return lowered
        return VERBOSE_TO_ISO.get(lowered, lowered)

    def _language_name(self, iso: str) -> str:
        return LANGUAGE_NAMES.get(iso, iso)

    def _clean_text(self, text: str) -> str:
        if not text:
            return ""
        text = text.strip()
        if text.startswith("--"):
            text = text[2:].strip()
        if text.startswith("—"):
            text = text[1:].strip()
        return text

    def _clean_output(self, text: str, is_single_word: bool) -> str:
        """Strip chatty LLM wrappers around a translation."""
        result = (text or "").strip()
        result = THINK_BLOCK_RE.sub("", result).strip()
        if result.startswith("<think>"):
            return ""

        result = LEADING_LABEL_RE.sub("", result, count=1)
        result = result.strip().strip('"').strip("'").strip("«»").strip()

        if is_single_word:
            result = result.splitlines()[0].strip() if result else ""
            result = result.rstrip(".").strip()

        return result.strip()

    def _cache_get(self, key):
        with self._lock:
            if key in self._cache:
                self._cache.move_to_end(key)
                return self._cache[key]
        return None

    def _cache_put(self, key, value):
        with self._lock:
            self._cache[key] = value
            self._cache.move_to_end(key)
            while len(self._cache) > CACHE_SIZE:
                self._cache.popitem(last=False)
            self._dirty += 1
            should_flush = self._dirty >= CACHE_FLUSH_EVERY
        if should_flush:
            self._flush_disk_cache()

    def _cache_put_many(self, pairs):
        if not pairs:
            return
        with self._lock:
            for key, value in pairs:
                self._cache[key] = value
                self._cache.move_to_end(key)
            while len(self._cache) > CACHE_SIZE:
                self._cache.popitem(last=False)
            self._dirty += len(pairs)
            should_flush = self._dirty >= CACHE_FLUSH_EVERY
        if should_flush:
            self._flush_disk_cache()

    def _build_messages(self, text: str, src_name: str, tgt_name: str, is_single_word: bool):
        if is_single_word:
            system = (
                f"You are a bilingual {src_name}-{tgt_name} dictionary. "
                f"The user gives you a {src_name} dictionary headword or lemma. "
                f"Reply with its most common {tgt_name} translation and nothing else: "
                "no explanation, no transliteration, no punctuation, no quotes. "
                "For verbs give the infinitive, for nouns the nominative singular. "
                "At most three words."
            )
        else:
            system = (
                f"You are a professional {src_name}-to-{tgt_name} translator. "
                f"Translate the user's {src_name} text into natural {tgt_name}. "
                "Preserve the meaning, tone and sentence structure. "
                "Reply with the translation only - no notes, no explanations, "
                "no quotes around it, no original text."
            )
        return [
            {"role": "system", "content": system},
            {"role": "user", "content": text},
        ]

    def _request(self, messages, max_tokens: int) -> str:
        """POST to Groq, retrying transient/429 failures with backoff."""
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
            "max_tokens": max_tokens,
        }
        if self._supports_reasoning_effort:
            payload["reasoning_effort"] = "low"

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        last_error = None
        for attempt in range(3):
            try:
                response = self._session.post(
                    GROQ_API_URL, json=payload, headers=headers, timeout=REQUEST_TIMEOUT
                )
                if response.status_code == 200:
                    data = response.json()
                    return data["choices"][0]["message"].get("content") or ""

                body = response.text[:300]

                if (
                    response.status_code == 400
                    and "reasoning_effort" in body
                    and "reasoning_effort" in payload
                ):
                    print("  [INFO] Model rejects reasoning_effort - retrying without it.")
                    self._supports_reasoning_effort = False
                    payload.pop("reasoning_effort", None)
                    last_error = f"Groq API 400: {body}"
                    continue

                if response.status_code == 429 or response.status_code >= 500:
                    last_error = f"Groq API {response.status_code}: {body}"
                    retry_after = response.headers.get("Retry-After")
                    try:
                        delay = min(float(retry_after), 8.0) if retry_after else (0.8 * (2 ** attempt))
                    except ValueError:
                        delay = 0.8 * (2 ** attempt)
                    if attempt < 2:
                        time.sleep(delay)
                    continue

                raise RuntimeError(f"Groq API {response.status_code}: {body}")
            except requests.RequestException as e:
                last_error = f"Network error talking to Groq: {e}"
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))

        raise RuntimeError(last_error or "Unknown Groq API error")

    # ------------------------------------------------------------------- API

    def translate(self, text: str, src_lang: str, tgt_lang: str, is_word: bool = False) -> str:
        src_iso = self._get_iso(src_lang)
        tgt_iso = self._get_iso(tgt_lang)

        if src_iso == tgt_iso:
            return text

        cleaned_text = self._clean_text(text)
        if not cleaned_text:
            return ""

        if not self.api_key:
            return "Error: GROQ_API_KEY is not configured on the backend (see backend/.env.example)"

        cache_key = (self.model, src_iso, tgt_iso, cleaned_text)
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        with self._lock:
            event = self._inflight.get(cache_key)
            owner = event is None
            if owner:
                event = threading.Event()
                self._inflight[cache_key] = event

        if not owner:
            event.wait(timeout=REQUEST_TIMEOUT + 5)
            cached = self._cache_get(cache_key)
            if cached is not None:
                return cached

        src_name = self._language_name(src_iso)
        tgt_name = self._language_name(tgt_iso)
        is_single_word = bool(is_word) or (len(cleaned_text.split()) == 1)

        try:
            messages = self._build_messages(cleaned_text, src_name, tgt_name, is_single_word)
            if is_single_word:
                max_tokens = WORD_TOKEN_BUDGET
            else:
                max_tokens = min(
                    SENTENCE_TOKEN_BUDGET_MAX,
                    SENTENCE_TOKEN_BUDGET_BASE + len(cleaned_text),
                )
            raw = self._request(messages, max_tokens)
            result = self._clean_output(raw, is_single_word)

            if not result:
                return "Error: Groq returned an empty translation"

            self._cache_put(cache_key, result)
            return result
        except Exception as e:
            return f"Error: {e}"
        finally:
            if owner:
                with self._lock:
                    self._inflight.pop(cache_key, None)
                event.set()

    def _translate_word_chunk(self, words: list[str], src_iso: str, tgt_iso: str) -> dict[str, str]:
        """
        Translate up to WORDS_PER_LLM_CHUNK dictionary words in a single LLM request.
        Falls back to individual calls if the model returns malformed JSON.
        """
        src_name = self._language_name(src_iso)
        tgt_name = self._language_name(tgt_iso)
        system = (
            f"You are a bilingual {src_name}-{tgt_name} dictionary. "
            f"The user gives a JSON array of {len(words)} {src_name} words/lemmas. "
            f"Reply ONLY with a valid JSON array of {len(words)} strings containing "
            f"the most common {tgt_name} translation for each item in the exact same order. "
            "For verbs give the infinitive, for nouns the nominative singular, at most three words per item. "
            "No markdown fences, no commentary."
        )
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(words, ensure_ascii=False)},
        ]
        max_tokens = min(SENTENCE_TOKEN_BUDGET_MAX, 512 + len(words) * 24)

        try:
            raw = self._request(messages, max_tokens)
            cleaned = THINK_BLOCK_RE.sub("", (raw or "").strip()).strip()
            cleaned = CODE_FENCE_RE.sub("", cleaned).strip()
            # Extract JSON array even if model added stray text around it
            start = cleaned.find("[")
            end = cleaned.rfind("]")
            if start != -1 and end > start:
                cleaned = cleaned[start : end + 1]
            parsed = json.loads(cleaned)
            if isinstance(parsed, list) and len(parsed) == len(words):
                out = {}
                to_cache = []
                for w, tr in zip(words, parsed):
                    val = self._clean_output(str(tr or ""), is_single_word=True)
                    if val:
                        out[w] = val
                        to_cache.append(((self.model, src_iso, tgt_iso, w), val))
                self._cache_put_many(to_cache)
                if len(out) == len(words):
                    return out
        except Exception:
            pass

        # Fallback for any missing items in the chunk
        out = {}
        for w in words:
            hit = self._cache_get((self.model, src_iso, tgt_iso, w))
            out[w] = hit if hit is not None else self.translate(w, src_iso, tgt_iso, is_word=True)
        return out

    def translate_many(self, texts, src_lang: str, tgt_lang: str, is_word: bool = False):
        """
        Translate a list of texts, reusing the cache, pooled connections, and
        multi-word prompt batching for vocabulary lists.
        """
        if not texts:
            return []

        src_iso = self._get_iso(src_lang)
        tgt_iso = self._get_iso(tgt_lang)

        results = [None] * len(texts)
        todo = []

        for i, text in enumerate(texts):
            cleaned = self._clean_text(text)
            if not cleaned:
                results[i] = ""
                continue
            if src_iso == tgt_iso:
                results[i] = text
                continue
            if not self.api_key:
                results[i] = "Error: GROQ_API_KEY is not configured on the backend (see backend/.env.example)"
                continue
            hit = self._cache_get((self.model, src_iso, tgt_iso, cleaned))
            if hit is not None:
                results[i] = hit
            else:
                todo.append(i)

        if not todo:
            return results

        unique: dict[str, list[int]] = {}
        for i in todo:
            unique.setdefault(self._clean_text(texts[i]), []).append(i)

        unique_texts = list(unique.keys())
        all_short_words = is_word or all(len(t.split()) <= 2 and len(t) <= 40 for t in unique_texts)

        if all_short_words and len(unique_texts) >= 3:
            chunks = [
                unique_texts[i : i + WORDS_PER_LLM_CHUNK]
                for i in range(0, len(unique_texts), WORDS_PER_LLM_CHUNK)
            ]
            futures = [
                self._pool.submit(self._translate_word_chunk, chunk, src_iso, tgt_iso)
                for chunk in chunks
            ]
            for future in futures:
                chunk_map = future.result()
                for w, val in chunk_map.items():
                    for idx in unique.get(w, ()):
                        results[idx] = val
            return results

        futures = {
            self._pool.submit(self.translate, text, src_lang, tgt_lang, is_word): text
            for text in unique_texts
        }
        for future, text in futures.items():
            try:
                value = future.result()
            except Exception as e:
                value = f"Error: {e}"
            for i in unique[text]:
                results[i] = value

        return results
