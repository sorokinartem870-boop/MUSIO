import json
import logging
import os
import time
from functools import lru_cache
from threading import Lock
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from yandex_music import Client

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("musio.catalog")

app = FastAPI(title="MUSIO Music Catalog", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://sorokinartem870-boop.github.io",
        "http://localhost:5500",
        "http://127.0.0.1:5500",
    ],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

_cache = {}
_cache_lock = Lock()

def cached(key, ttl, loader):
    now = time.monotonic()
    with _cache_lock:
        item = _cache.get(key)
        if item and item["expires"] > now:
            return item["value"]
    value = loader()
    with _cache_lock:
        _cache[key] = {"value": value, "expires": time.monotonic() + ttl}
    return value

def stale_cache(key):
    with _cache_lock:
        item = _cache.get(key)
        return item["value"] if item else None

@lru_cache(maxsize=1)
def get_client():
    token = os.getenv("YM_TOKEN", "").strip() or None
    return Client(token).init()

def http_json(url, timeout=12):
    req = Request(url, headers={
        "Accept": "application/json",
        "User-Agent": "MUSIO/2.0 (+https://sorokinartem870-boop.github.io/MUSIO/)",
    })
    with urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))

def cover_url(track):
    albums = getattr(track, "albums", None) or []
    if not albums:
        return ""
    cover = getattr(albums[0], "cover_uri", None)
    if not cover:
        return ""
    cover = cover.replace("%%", "600x600")
    return cover if cover.startswith(("https://", "http://")) else "https://" + cover.lstrip("/")

def serialize_track(track):
    artists = getattr(track, "artists", None) or []
    artist_names = [getattr(a, "name", "") for a in artists]
    album_list = getattr(track, "albums", None) or []
    album_name = getattr(album_list[0], "title", "") if album_list else ""
    track_id = str(getattr(track, "id", ""))
    album_id = str(getattr(album_list[0], "id", "")) if album_list else ""
    link = (
        f"https://music.yandex.ru/album/{album_id}/track/{track_id}"
        if album_id else f"https://music.yandex.ru/search?text={track_id}"
    )
    return {
        "id": f"yandex:{track_id}",
        "title": getattr(track, "title", None) or "Без названия",
        "artist": ", ".join(name for name in artist_names if name) or "Яндекс Музыка",
        "album": album_name or "",
        "duration": round((getattr(track, "duration_ms", 0) or 0) / 1000),
        "cover": cover_url(track),
        "source": "Яндекс Музыка",
        "sourceUrl": link,
        "audio": "",
    }

def apple_song(item, position=None):
    artwork = item.get("artwork") or {}
    cover = artwork.get("url") or item.get("artworkUrl100") or ""
    if "{w}" in cover:
        cover = cover.replace("{w}", "600").replace("{h}", "600")
    elif cover:
        cover = cover.replace("100x100bb", "600x600bb")
    return {
        "id": f"apple:{item.get('id') or item.get('trackId')}",
        "title": item.get("name") or item.get("trackName") or "Без названия",
        "artist": item.get("artistName") or "Неизвестный исполнитель",
        "album": item.get("albumName") or item.get("collectionName") or "",
        "duration": round((item.get("durationInMillis") or item.get("trackTimeMillis") or 0) / 1000),
        "cover": cover,
        "source": "Apple Music",
        "sourceUrl": item.get("url") or item.get("trackViewUrl") or "",
        "audio": ((item.get("previews") or [{}])[0].get("url") or item.get("previewUrl") or ""),
        "chartPosition": position,
    }

def apple_chart(region="ru", limit=50):
    url = f"https://rss.applemarketingtools.com/api/v2/{region}/music/most-played/{limit}/songs.json"
    payload = http_json(url)
    feed = payload.get("feed") or {}
    results = feed.get("results") or []
    return [apple_song(item, index + 1) for index, item in enumerate(results)]

def itunes_search(query, limit=30, country="ru"):
    params = urlencode({"term": query, "entity": "song", "country": country, "limit": limit})
    payload = http_json(f"https://itunes.apple.com/search?{params}")
    return [apple_song(item) for item in payload.get("results", []) if item.get("kind") == "song"]

def serialize_album(album):
    artists = getattr(album, "artists", None) or []
    names = [getattr(a, "name", "") for a in artists]
    cover = getattr(album, "cover_uri", None) or ""
    if cover:
        cover = cover.replace("%%", "600x600")
        if not cover.startswith(("https://", "http://")):
            cover = "https://" + cover.lstrip("/")
    album_id = str(getattr(album, "id", "") or "")
    return {
        "id": f"yandex-album:{album_id}",
        "title": getattr(album, "title", None) or "Без названия",
        "artist": ", ".join(n for n in names if n) or "Разные исполнители",
        "cover": cover,
        "releaseDate": getattr(album, "release_date", None) or "",
        "url": f"https://music.yandex.ru/album/{album_id}" if album_id else "https://music.yandex.ru/",
        "source": "Yandex Music",
    }

def apple_new_releases(limit=30, region="ru"):
    url = f"https://rss.applemarketingtools.com/api/v2/{region}/music/new-releases/{limit}/albums.json"
    payload = http_json(url)
    feed = payload.get("feed") or {}
    items = feed.get("results") or []
    return [{
        "id": f"apple-album:{item.get('id')}",
        "title": item.get("name") or "Без названия",
        "artist": item.get("artistName") or "Неизвестный исполнитель",
        "cover": (item.get("artwork") or {}).get("url", "").replace("{w}", "600").replace("{h}", "600"),
        "releaseDate": item.get("releaseDate") or "",
        "url": item.get("url") or "https://music.apple.com/ru/new",
        "source": "Apple Music",
    } for item in items]

def yandex_releases(limit):
    client = get_client()
    collections = client.new_releases() or []
    album_ids = []
    for group in collections:
        ids = getattr(group, "new_releases", None) or []
        album_ids.extend(str(value) for value in ids)
    album_ids = list(dict.fromkeys(album_ids))[:limit]
    if not album_ids:
        return []
    albums = client.albums(album_ids) or []
    return [serialize_album(album) for album in albums if album and not getattr(album, "error", None)]

@app.get("/")
def root():
    return {"ok": True, "service": "musio-music-catalog", "version": app.version, "docs": "/docs"}

@app.get("/health")
def health():
    return {"ok": True, "service": "musio-music-catalog", "version": app.version, "yandex_token_configured": bool(os.getenv("YM_TOKEN", "").strip())}

@app.get("/api/yandex/chart")
async def yandex_chart(
    limit: int = Query(default=50, ge=1, le=100),
    region: str = Query(default="world", pattern="^(world|russia)$"),
):
    key = f"chart:{region}:{limit}"
    def load():
        try:
            info = get_client().chart(region)
            chart = getattr(info, "chart", None)
            entries = getattr(chart, "tracks", None) or []
            results = []
            for entry in entries:
                track = getattr(entry, "track", None)
                if track is not None:
                    item = serialize_track(track)
                    item["chartPosition"] = getattr(getattr(entry, "chart", None), "position", None)
                    results.append(item)
                if len(results) >= limit:
                    break
            if results:
                return {"title": getattr(chart, "title", None) or ("Чарт России" if region == "russia" else "Мировой чарт"), "results": results, "provider": "yandex"}
            raise RuntimeError("Yandex chart returned no tracks")
        except Exception as exc:
            logger.warning("Yandex chart failed (%s): %s", region, type(exc).__name__)
            if region == "russia":
                try:
                    return {"title": "Популярное в России", "results": apple_chart("ru", limit), "provider": "apple-fallback"}
                except Exception:
                    logger.exception("Russian chart fallback failed")
            raise
    try:
        return await run_in_threadpool(lambda: cached(key, 300, load))
    except Exception as exc:
        old = stale_cache(key)
        if old:
            return {**old, "stale": True}
        logger.exception("Chart endpoint failed (%s)", region)
        raise HTTPException(status_code=502, detail="Чарт временно недоступен. Попробуйте ещё раз.") from exc

@app.get("/api/yandex/search")
async def search_tracks(
    q: str = Query(min_length=2, max_length=120),
    limit: int = Query(default=30, ge=1, le=50),
):
    query = " ".join(q.split())
    key = f"search:{query.casefold()}:{limit}"
    def load():
        results = []
        try:
            result = get_client().search(query, type_="track", page=0)
            section = getattr(result, "tracks", None)
            results.extend(serialize_track(track) for track in (getattr(section, "results", None) or []))
        except Exception as exc:
            logger.warning("Yandex search failed: %s", type(exc).__name__)
        if len(results) < limit:
            try:
                results.extend(itunes_search(query, limit - len(results), "ru"))
            except Exception:
                logger.exception("iTunes search fallback failed")
        unique = []
        seen = set()
        for item in results:
            item_id = item.get("id")
            if item_id and item_id not in seen:
                seen.add(item_id)
                unique.append(item)
        return {"results": unique[:limit], "provider": "yandex+itunes" if any(x["id"].startswith("yandex:") for x in unique) else "itunes"}
    try:
        return await run_in_threadpool(lambda: cached(key, 120, load))
    except Exception as exc:
        old = stale_cache(key)
        if old:
            return {**old, "stale": True}
        logger.exception("Search endpoint failed")
        raise HTTPException(status_code=502, detail="Поиск временно недоступен. Попробуйте ещё раз.") from exc

@app.get("/api/music/new-releases")
async def new_releases(limit: int = Query(default=30, ge=1, le=50), region: str = Query(default="ru", pattern="^(ru|us|gb)$")):
    key = f"releases:{region}:{limit}"
    def load():
        try:
            results = yandex_releases(limit)
            if results:
                return {"title": "Новые релизы", "results": results, "provider": "yandex"}
        except Exception as exc:
            logger.warning("Yandex new releases failed: %s", type(exc).__name__)
        results = apple_new_releases(limit, region)
        return {"title": "Свежие релизы", "results": results, "provider": "apple"}
    try:
        return await run_in_threadpool(lambda: cached(key, 1800, load))
    except Exception as exc:
        old = stale_cache(key)
        if old:
            return {**old, "stale": True}
        logger.exception("New releases endpoint failed")
        raise HTTPException(status_code=502, detail="Новые релизы временно недоступны.") from exc
