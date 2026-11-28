import os
from functools import lru_cache

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from yandex_music import Client

app = FastAPI(title="MUSIO Yandex Music Bridge", version="1.1.0")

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

@lru_cache(maxsize=1)
def get_client():
    # Keep any account token only in the hosting provider's secret environment.
    # No token is required for basic public search; account features are not exposed here.
    token = os.getenv("YM_TOKEN", "").strip() or None
    return Client(token).init()

def cover_url(track):
    albums = getattr(track, "albums", None) or []
    if not albums:
        return ""
    cover = getattr(albums[0], "cover_uri", None)
    if not cover:
        return ""
    cover = cover.replace("%%", "300x300")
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

@app.get("/")
def root():
    return {"ok": True, "service": "musio-yandex-bridge", "docs": "/docs"}

@app.get("/health")
def health():
    return {"ok": True, "service": "musio-yandex-bridge"}

@app.get("/api/yandex/chart")
async def yandex_chart(limit: int = Query(default=50, ge=1, le=100), region: str = Query(default="world", pattern="^(world|russia)$")):
    try:
        info = await run_in_threadpool(lambda: get_client().chart(region))
        chart = getattr(info, "chart", None)
        entries = getattr(chart, "tracks", None) or []
        results = []
        for entry in entries:
            track = getattr(entry, "track", None)
            if track is not None:
                item = serialize_track(track)
                position = getattr(getattr(entry, "chart", None), "position", None)
                item["chartPosition"] = position
                results.append(item)
            if len(results) >= limit:
                break
        return {"title": getattr(chart, "title", None) or ("Чарт России" if region == "russia" else "Мировой чарт Яндекс Музыки"), "results": results}
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Не удалось получить чарт Яндекс Музыки.") from exc

@app.get("/api/yandex/search")
async def search_tracks(q: str = Query(min_length=2, max_length=120), limit: int = Query(default=30, ge=1, le=50)):
    try:
        result = await run_in_threadpool(lambda: get_client().search(q, type_="track", page=0))
        section = getattr(result, "tracks", None)
        items = getattr(section, "results", None) or []
        return {"results": [serialize_track(track) for track in items[:limit]]}
    except Exception as exc:
        # Do not expose upstream request details or secrets to the browser.
        raise HTTPException(status_code=502, detail="Не удалось получить результаты Яндекс Музыки.") from exc
