from contextlib import asynccontextmanager
from datetime import datetime, timezone
from hashlib import md5
import json
import os
import re
import shutil
import threading

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import image_search
from groq_translator import GroqTranslator
from spacy_analyzer import SpacyAnalyzer
from tts_service import TTSService

USERIMAGES_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "userimages"))
os.makedirs(USERIMAGES_DIR, exist_ok=True)

CACHE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "cache"))
USER_DATA_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "user-data.json"))
_user_data_lock = threading.Lock()

# Initialize singletons
print("\n--- VOCABCURVE BACKEND STARTUP ---")
analyzer = None
translator = None
tts_service = None
try:
    print("[1/3] Loading SpaCy Analyzer...")
    analyzer = SpacyAnalyzer()
    print("[2/3] Initializing Groq Translator...")
    translator = GroqTranslator()
    print("[3/3] Initializing TTS Service (Edge-TTS Mode)...")
    tts_service = TTSService(USERIMAGES_DIR)
    print("--- BACKEND READY ---\n")
except Exception as e:
    print(f"!!! CRITICAL STARTUP ERROR: {e}")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    try:
        if translator is not None:
            translator.flush()
    except Exception:
        pass


app = FastAPI(title="VocabCurve NLP Backend", lifespan=lifespan)

# Allow all origins - this is a local-only backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.mount("/userimages", StaticFiles(directory=USERIMAGES_DIR), name="userimages")


@app.middleware("http")
async def cache_static_media(request: Request, call_next):
    """
    Generated images and audio are content-addressed (timestamp/hash in the
    filename), so they never change once written.
    """
    response = await call_next(request)
    if request.url.path.startswith("/userimages/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


class AnalyzeRequest(BaseModel):
    text: str
    lang: str


class TranslateRequest(BaseModel):
    sentence: str
    src_lang: str
    tgt_lang: str
    is_word: bool = False


class TranslateBatchRequest(BaseModel):
    sentences: list[str]
    src_lang: str
    tgt_lang: str
    is_word: bool = False


class LookupRequest(BaseModel):
    words: list[str]
    lang: str


class TranslateConfigRequest(BaseModel):
    api_key: str | None = None
    model: str | None = None


class SynonymsRequest(BaseModel):
    word: str
    lang: str
    top_n: int = 5
    target_lang: str | None = None


class ImageSearchRequest(BaseModel):
    word: str
    lang: str


class ImageSaveRequest(BaseModel):
    url: str
    word: str
    lang: str


class TTSRequest(BaseModel):
    text: str
    stem: str
    lang: str
    context: bool = False
    voice: str | None = None


class AddWordRequest(BaseModel):
    text: str
    lang: str


_DICT_LANG_MAP = {
    "spa_Latn": "spanish", "es": "spanish", "spanish": "spanish",
    "eng_Latn": "english", "en": "english", "english": "english",
    "deu_Latn": "german",  "de": "german",  "german": "german",
    "rus_Cyrl": "russian", "ru": "russian", "russian": "russian",
    "pol_Latn": "polish",  "pl": "polish",  "polish": "polish",
}


def get_dict_lang(lang_code: str) -> str:
    return _DICT_LANG_MAP.get(lang_code, "english")


@app.get("/api/status")
def api_status():
    return {
        "status": "online",
        "version": "1.2.0",
        "userimages_dir": USERIMAGES_DIR.replace("\\", "/"),
    }


@app.post("/api/lookup")
def api_lookup(req: LookupRequest):
    try:
        result = analyzer.lookup_words(req.words, req.lang)
        return {"status": "success", "data": result}
    except Exception as e:
        return {"status": "error", "message": f"Internal server error: {e}"}


@app.post("/api/analyze")
def api_analyze(req: AnalyzeRequest):
    try:
        result = analyzer.analyze(req.text, req.lang)
        return {"status": "success", "data": result}
    except ValueError as e:
        return {"status": "error", "message": str(e)}
    except Exception as e:
        return {"status": "error", "message": f"Internal server error: {e}"}


MAX_BATCH_ITEMS = 150


@app.post("/api/translate")
def api_translate(req: TranslateRequest):
    try:
        result = translator.translate(
            req.sentence, req.src_lang, req.tgt_lang, is_word=req.is_word
        )
        if result.startswith("Error:"):
            return {"status": "error", "message": result}
        return {"status": "success", "translation": result}
    except Exception as e:
        return {"status": "error", "message": f"Internal server error: {e}"}


@app.post("/api/translate/batch")
def api_translate_batch(req: TranslateBatchRequest):
    """Translate many words or sentences in one request."""
    try:
        items = req.sentences[:MAX_BATCH_ITEMS]
        results = translator.translate_many(
            items, req.src_lang, req.tgt_lang, is_word=req.is_word
        )
        translations = ["" if (r or "").startswith("Error:") else r for r in results]
        return {"status": "success", "translations": translations}
    except Exception as e:
        return {"status": "error", "message": f"Internal server error: {e}"}


@app.get("/api/translate/config")
def api_translate_config_get():
    try:
        return {"status": "success", **translator.get_config()}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.post("/api/translate/config")
def api_translate_config_set(req: TranslateConfigRequest):
    try:
        config = translator.set_config(api_key=req.api_key, model=req.model)
        return {"status": "success", **config}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.post("/api/synonyms")
def api_synonyms(req: SynonymsRequest):
    try:
        result = analyzer.find_synonyms(req.word, req.lang, req.top_n, req.target_lang)
        return {"status": "success", "synonyms": result}
    except ValueError as e:
        return {"status": "error", "message": str(e)}
    except Exception as e:
        return {"status": "error", "message": f"Internal server error: {e}"}


@app.post("/api/images/search")
def api_images_search(req: ImageSearchRequest):
    try:
        query = f"{req.word} {req.lang}"
        return image_search.search_bing_images(query, max_results=15)
    except Exception as e:
        return {"error": str(e), "images": []}


@app.post("/api/images/save")
def api_images_save(req: ImageSaveRequest):
    try:
        return image_search.save_image_from_url(req.url, req.word, req.lang, USERIMAGES_DIR)
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.post("/api/tts")
async def api_tts(req: TTSRequest):
    try:
        voice_hash = md5(req.voice.encode("utf-8")).hexdigest()[:4] if req.voice else ""
        safe_stem = "".join(c for c in req.stem if c.isalnum() or c in ("-", "_")) or "clip"

        if req.context:
            text_hash = md5(req.text.encode("utf-8")).hexdigest()[:8]
            filename = (
                f"{safe_stem}_ctx_{text_hash}_{voice_hash}.wav"
                if voice_hash
                else f"{safe_stem}_ctx_{text_hash}.wav"
            )
        else:
            filename = f"{safe_stem}_{voice_hash}.wav" if voice_hash else f"{safe_stem}.wav"

        saved_filename = await tts_service.generate_audio_async(
            req.text, req.lang, filename, voice_override=req.voice
        )

        return {"status": "success", "filename": saved_filename}
    except ImportError:
        return {"status": "error", "message": "edge-tts package not installed. Run 'pip install edge-tts'"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


_PRESERVED_CACHE_FILES = {"translation-cache.json", "terminal_log.txt"}


@app.post("/api/cache/clear-texts")
def api_clear_text_cache():
    """Clear analyzed text cache (JSON/MD files, comparison, morphology, uploads, temp configs)."""
    try:
        removed = 0
        if os.path.exists(CACHE_DIR):
            for f in os.listdir(CACHE_DIR):
                if f in _PRESERVED_CACHE_FILES:
                    continue
                fp = os.path.join(CACHE_DIR, f)
                if os.path.isfile(fp):
                    try:
                        os.remove(fp)
                        removed += 1
                    except OSError:
                        pass
                elif os.path.isdir(fp) and f == "uploads":
                    shutil.rmtree(fp, ignore_errors=True)
                    os.makedirs(fp, exist_ok=True)
                    removed += 1

        pub_comp = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "web", "public", "comparison.json")
        )
        if os.path.exists(pub_comp):
            try:
                os.remove(pub_comp)
                removed += 1
            except OSError:
                pass

        root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
        for f in os.listdir(root_dir):
            if f.startswith("temp-config-") and f.endswith(".yaml"):
                try:
                    os.remove(os.path.join(root_dir, f))
                    removed += 1
                except OSError:
                    pass

        return {"status": "success", "removed": removed}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.post("/api/cache/clear-media")
def api_clear_media_cache():
    """Clear all downloaded images and generated audio from userimages/."""
    try:
        removed = 0
        if os.path.exists(USERIMAGES_DIR):
            for lang_dir in os.listdir(USERIMAGES_DIR):
                lang_path = os.path.join(USERIMAGES_DIR, lang_dir)
                if os.path.isdir(lang_path):
                    count = len(os.listdir(lang_path))
                    shutil.rmtree(lang_path, ignore_errors=True)
                    os.makedirs(lang_path, exist_ok=True)
                    removed += count
        return {"status": "success", "removed": removed}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@app.get("/api/user-data/words")
def api_get_words(lang: str):
    """Get tracked and known words from user-data.json for a language."""
    try:
        dict_lang = get_dict_lang(lang)
        with _user_data_lock:
            if not os.path.exists(USER_DATA_PATH):
                return {"status": "success", "trackedWords": [], "knownWords": []}
            with open(USER_DATA_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)

        vocab = data.get("vocabularies", {}).get(dict_lang, {})
        return {
            "status": "success",
            "trackedWords": vocab.get("trackedWords", []),
            "knownWords": vocab.get("knownWords", []),
        }
    except Exception as e:
        return {"status": "error", "message": str(e)}


_WORD_SPLIT_RE = re.compile(r"[\w'-]+")


@app.post("/api/user-data/add")
def api_add_word(req: AddWordRequest):
    """Add a word (or phrase broken into words) to trackedWords in user-data.json."""
    try:
        dict_lang = get_dict_lang(req.lang)
        words = [w.lower() for w in _WORD_SPLIT_RE.findall(req.text)]
        if not words:
            return {"status": "success", "message": "No valid words found"}

        with _user_data_lock:
            data = {}
            if os.path.exists(USER_DATA_PATH):
                with open(USER_DATA_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)

            if "vocabularies" not in data:
                data["vocabularies"] = {}
            if dict_lang not in data["vocabularies"]:
                data["vocabularies"][dict_lang] = {
                    "knownWords": [],
                    "ignoredWords": [],
                    "trackedWords": [],
                    "importedWords": [],
                    "wordDates": {},
                    "wordMetadata": {},
                }

            vocab = data["vocabularies"][dict_lang]
            tracked = vocab.get("trackedWords", [])
            tracked_set = set(tracked)
            dates = vocab.get("wordDates", {})

            now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            added_count = 0

            is_active_lang = data.get("targetLanguage") == dict_lang
            root_tracked = data.setdefault("trackedWords", []) if is_active_lang else None
            root_tracked_set = set(root_tracked) if root_tracked is not None else None
            root_dates = data.setdefault("wordDates", {}) if is_active_lang else None

            for w in words:
                if w not in tracked_set:
                    tracked.append(w)
                    tracked_set.add(w)
                    dates[w] = now
                    added_count += 1

                    if is_active_lang and w not in root_tracked_set:
                        root_tracked.append(w)
                        root_tracked_set.add(w)
                        root_dates[w] = now

            vocab["trackedWords"] = tracked
            vocab["wordDates"] = dates

            if added_count:
                tmp_path = f"{USER_DATA_PATH}.{threading.get_ident()}.tmp"
                with open(tmp_path, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2, ensure_ascii=False)
                os.replace(tmp_path, USER_DATA_PATH)

        return {"status": "success", "added": added_count, "words": words}
    except Exception as e:
        return {"status": "error", "message": str(e)}
