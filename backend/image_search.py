import datetime
import hashlib
import html
import os
import re
import threading
import urllib.parse
from collections import OrderedDict

import requests
from requests.adapters import HTTPAdapter

_MURL_RE = re.compile(r'"murl"\s*:\s*"([^"]+)"', re.IGNORECASE)
_SEARCH_CACHE_MAX = 128
_search_cache: OrderedDict[tuple[str, int], list[str]] = OrderedDict()
_cache_lock = threading.Lock()

_session = requests.Session()
_session.mount("https://", HTTPAdapter(pool_connections=4, pool_maxsize=8))
_session.mount("http://", HTTPAdapter(pool_connections=2, pool_maxsize=4))

_SEARCH_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Cookie": "SRCHD=AF=NOFORM; SRCHHPGUSR=ADLT=OFF;",
}


def search_bing_images(query: str, max_results: int = 15):
    """Scrapes Bing Image Search for image URLs matching the query."""
    cache_key = (query.strip().lower(), max_results)
    with _cache_lock:
        cached = _search_cache.get(cache_key)
        if cached is not None:
            _search_cache.move_to_end(cache_key)
            return {"error": None, "images": list(cached)}

    search_escaped = urllib.parse.quote(query)
    url = f"https://www.bing.com/images/async?q={search_escaped}&first=1&count=35&adlt=off&mmasync=1"

    try:
        resp = _session.get(url, headers=_SEARCH_HEADERS, timeout=10)
        resp.raise_for_status()
        content = html.unescape(resp.text)
    except Exception as e:
        return {"error": str(e), "images": []}

    raw_urls = _MURL_RE.findall(content)

    images = []
    seen = set()
    for raw in raw_urls:
        decoded = urllib.parse.unquote(raw)
        if decoded not in seen and decoded.startswith("http"):
            seen.add(decoded)
            images.append(decoded)
            if len(images) >= max_results:
                break

    if images:
        with _cache_lock:
            _search_cache[cache_key] = images
            _search_cache.move_to_end(cache_key)
            while len(_search_cache) > _SEARCH_CACHE_MAX:
                _search_cache.popitem(last=False)

    return {"error": None, "images": images}


def save_image_from_url(src_url: str, word: str, lang: str, base_dir: str):
    """Downloads an image from a URL and saves it locally."""
    image_dir = os.path.join(base_dir, lang)
    os.makedirs(image_dir, exist_ok=True)

    now = datetime.datetime.now()
    timestamp = now.strftime("%Y%m%d_%H%M%S%f")[:-3]
    hash_part = hashlib.md5(word.encode("utf-8")).hexdigest()[:8]
    filename = f"{timestamp}_{hash_part}.jpg"
    destfile = os.path.join(image_dir, filename)
    tmpfile = destfile + ".part"

    try:
        resp = _session.get(
            src_url,
            headers={"User-Agent": _SEARCH_HEADERS["User-Agent"]},
            timeout=10,
            stream=True,
        )
        resp.raise_for_status()
        with open(tmpfile, "wb") as out_file:
            for chunk in resp.iter_content(chunk_size=32768):
                if chunk:
                    out_file.write(chunk)
        os.replace(tmpfile, destfile)

        return {
            "status": "success",
            "filename": filename,
            "url": f"/userimages/{lang}/{filename}",
            "absolute_path": os.path.abspath(destfile).replace("\\", "/"),
        }
    except Exception as e:
        try:
            if os.path.exists(tmpfile):
                os.remove(tmpfile)
        except OSError:
            pass
        return {"status": "error", "message": str(e)}
