import asyncio
import hmac
import os
import tempfile
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import assets, demo
from .models import SearchResult, Source, SourceResult
from .providers import Bika, Jm, provider

app = FastAPI(title="墨合 Moko Gateway", version="0.1.0")
_slots = asyncio.Semaphore(8)


@app.middleware("http")
async def authorize(request: Request, call_next):
    expected = os.environ.get("MOKO_API_TOKEN", "")
    if (expected and request.url.path.startswith("/api/") and not request.url.path.startswith("/api/assets/")
            and request.method != "OPTIONS"):
        if not hmac.compare_digest(request.headers.get("Authorization", ""), "Bearer " + expected):
            return JSONResponse({"detail": "网关访问密钥不正确，请检查连接设置"}, 401)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/demo/"):
        response.headers["Cache-Control"] = "no-store"
    return response


async def run(call):
    async with _slots:
        try:
            return await asyncio.to_thread(call)
        except HTTPException:
            raise
        except Exception:
            # Upstream exception strings can contain tokens, URLs or response bodies.
            raise HTTPException(502, "来源请求失败，请稍后重试或检查网络与账号状态") from None


@app.get("/health")
def health():
    return {"status": "ok", "version": "0.1.0"}


@app.get("/api/search", response_model=SearchResult)
async def search(q: str = Query("", max_length=200), sources: str = "jm,bika,nhentai",
                 page: int = Query(1, ge=1, le=500), sort: Literal["latest", "popular"] = "latest",
                 mode: Literal["demo", "live"] = "demo", x_bika_token: str = Header("")):
    selected = list(dict.fromkeys(sources.split(",")))
    if not selected or any(s not in ("jm", "bika", "nhentai") for s in selected):
        raise HTTPException(422, "来源参数不正确")

    async def one(source):
        try:
            data = demo.search(source, q, page) if mode == "demo" else await run(lambda: provider(source, x_bika_token).search(q, page, sort))
            return SourceResult(source=source, items=data.items, has_more=data.has_more)
        except HTTPException as error:
            return SourceResult(source=source, error=error.detail)

    return SearchResult(results=await asyncio.gather(*(one(s) for s in selected)), page=page, mode=mode)


@app.get("/api/comics/{source}/{comic_id}")
async def detail(source: Source, comic_id: str, mode: Literal["demo", "live"] = "demo", x_bika_token: str = Header("")):
    return demo.detail(source, comic_id) if mode == "demo" else await run(lambda: provider(source, x_bika_token).detail(comic_id))


@app.get("/api/comics/{source}/{comic_id}/chapters/{chapter_id}")
async def pages(source: Source, comic_id: str, chapter_id: str, mode: Literal["demo", "live"] = "demo", x_bika_token: str = Header("")):
    if mode == "demo":
        data = demo.detail(source, comic_id)
        if chapter_id not in {c.id for c in data.chapters}:
            raise HTTPException(404, "章节不存在")
        return {"pages": [f"/api/demo/page/{int(comic_id[5:]) * 16 + (int(chapter_id) - 1) * 8 + i}" for i in range(8)]}
    return {"pages": await run(lambda: provider(source, x_bika_token).pages(comic_id, chapter_id))}


class Login(BaseModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


@app.post("/api/bika/login")
async def login(body: Login):
    return {"token": await run(lambda: Bika().login(body.email, body.password))}


@app.get("/api/demo/{kind}/{index}")
def demo_image(kind: Literal["cover", "page"], index: int):
    if not 0 <= index <= 10000:
        raise HTTPException(404)
    return Response(demo.artwork(index, kind == "page"), media_type="image/svg+xml")


def load_asset(source: str, url: str, scramble: str):
    if source == "jm":
        # The SDK restores JM's shuffled image strips before delivering the page.
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "page.png"
            Jm.client().download_image(url, str(target), scramble_id=scramble or None, decode_image=bool(scramble))
            if target.stat().st_size > 25 * 1024 * 1024:
                raise HTTPException(413, "图片过大")
            return target.read_bytes(), "image/png"
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        with client.stream("GET", url, headers={"Referer": "https://nhentai.net/" if source == "nhentai" else "https://picacomic.com/"}) as response:
            response.raise_for_status()
            mime = response.headers.get("content-type", "").split(";")[0]
            if mime not in ("image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"):
                raise HTTPException(502, "来源未返回图片")
            content = bytearray()
            for chunk in response.iter_bytes():
                content.extend(chunk)
                if len(content) > 25 * 1024 * 1024:
                    raise HTTPException(413, "图片过大")
            return bytes(content), mime


@app.get("/api/assets/{token}")
async def asset(token: str):
    source, url, scramble = assets.verify(token)
    content, mime = await run(lambda: load_asset(source, url, scramble))
    return Response(content, media_type=mime)


# CORS wraps auth so native clients can read authentication error responses.
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get("MOKO_ORIGINS", "http://localhost:3000,http://localhost:5173,https://localhost,capacitor://localhost,null").split(","),
                   allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type", "X-Bika-Token"])

# Serve the production PWA and API together, including in the Docker image.
if web_dir := os.environ.get("MOKO_WEB_DIR"):
    app.mount("/", StaticFiles(directory=web_dir, html=True), name="client")
