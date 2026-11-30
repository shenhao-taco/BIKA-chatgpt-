"""Adapters normalize upstream schemas without fetching content at import time.

Bika signing/paths are ported from core/network in this GPL-3.0 repository.
JM is consumed from the user's pinned MIT-licensed fork, not reimplemented.
"""
import hashlib
import hmac
import os
import re
import threading
import time
import uuid
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from .assets import issue
from .models import Chapter, Comic, Detail, SearchPage


def require_id(value: str, bika: bool = False) -> str:
    if not re.fullmatch(r"[0-9a-fA-F]{24}" if bika else r"[0-9]{1,12}", value):
        raise HTTPException(422, "作品或章节 ID 格式不正确")
    return value


def fetch_json(url: str, *, method: str = "GET", headers=None, body=None) -> dict:
    with httpx.Client(timeout=18, follow_redirects=False) as client:
        response = client.request(method, url, headers=headers, json=body)
        if response.status_code in (401, 403):
            raise HTTPException(response.status_code, "来源拒绝访问，请检查登录状态或网络")
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Invalid upstream envelope")
        return data


class Bika:
    source = "bika"
    # Public protocol constants from BikaSignatureAuth.kt, not user credentials.
    api_key = "C69BAF41DA5ABD1FFEDC6D2FEA56B"
    secret = r"~d}$Q7$eIni=V)9\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn"

    def __init__(self, token: str = ""):
        self.token = token

    @classmethod
    def headers(cls, path: str, method: str, token: str = "", *, timestamp=None, nonce=None):
        timestamp = str(timestamp or int(time.time()))
        nonce = nonce or uuid.uuid4().hex
        raw = (path.lstrip("/") + timestamp + nonce + method + cls.api_key).lower()
        signature = hmac.new(cls.secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
        return {"api-key": cls.api_key, "signature": signature, "time": timestamp, "nonce": nonce,
                "app-channel": "1", "app-version": "2.2.1.2.3.3", "app-build-version": "44",
                "app-uuid": "moko-client", "app-platform": "android", "image-quality": "original",
                "accept": "application/vnd.picacomic.com.v1+json", "User-Agent": "okhttp/3.8.1",
                "Content-Type": "application/json; charset=UTF-8", **({"authorization": token} if token else {})}

    def request(self, path: str, method="GET", body=None, anonymous=False):
        if not anonymous and not self.token:
            raise HTTPException(401, "哔咔需要登录，请在来源设置中登录")
        data = fetch_json("https://picaapi.picacomic.com/" + path, method=method,
                          headers=self.headers(path, method, self.token), body=body)
        if data.get("code", 200) != 200:
            raise HTTPException(502, "哔咔返回业务错误，请检查账号状态")
        return data.get("data", {})

    def login(self, email: str, password: str):
        return self.request("auth/sign-in", "POST", {"email": email, "password": password}, anonymous=True)["token"]

    @staticmethod
    def media(media: dict) -> str:
        return issue("bika", media["fileServer"].rstrip("/") + "/static/" + media["path"].lstrip("/"))

    def comic(self, raw: dict) -> Comic:
        return Comic(id=raw["_id"], source="bika", title=raw["title"], author=raw.get("author") or "未知作者",
                     cover=self.media(raw["thumb"]), tags=raw.get("tags", raw.get("categories", [])),
                     pages=raw.get("pagesCount", 0), description=raw.get("description", ""))

    def search(self, query: str, page: int, sort: str) -> SearchPage:
        order = "dd" if sort == "latest" else "ld"
        if query:
            raw = self.request(f"comics/advanced-search?page={page}", "POST", {"keyword": query, "sort": order, "categories": []})
        else:
            raw = self.request(f"comics?page={page}&s={order}")
        result = raw["comics"]
        return SearchPage(items=[self.comic(d) for d in result["docs"]], has_more=page < result["pages"])

    def detail(self, comic_id: str) -> Detail:
        require_id(comic_id, True)
        comic = self.comic(self.request(f"comics/{comic_id}")["comic"])
        chapters = []
        page = 1
        while True:
            data = self.request(f"comics/{comic_id}/eps?page={page}")["eps"]
            chapters.extend(Chapter(id=str(d["order"]), title=d["title"]) for d in data["docs"])
            if page >= data["pages"]:
                break
            page += 1
            if page > 100:
                raise HTTPException(502, "章节数超出本次加载限制")
        return Detail(comic=comic, chapters=sorted(chapters, key=lambda c: int(c.id)))

    def pages(self, comic_id: str, chapter_id: str) -> list[str]:
        require_id(comic_id, True)
        require_id(chapter_id)
        urls = []
        page = 1
        while True:
            data = self.request(f"comics/{comic_id}/order/{chapter_id}/pages?page={page}")["pages"]
            urls.extend(self.media(d["media"]) for d in data["docs"])
            if page >= data["pages"]:
                return urls
            page += 1
            if page > 100:
                raise HTTPException(502, "章节页数超出本次加载限制")


class Nhentai:
    source = "nhentai"
    extensions = {"j": "jpg", "p": "png", "g": "gif", "w": "webp"}

    @classmethod
    def image(cls, media: str, name: str, kind: str, thumbnail=False):
        extension = cls.extensions.get(kind)
        if not extension or not str(media).isdigit():
            raise HTTPException(502, "nhentai 返回了不支持的图片格式")
        host = "t.nhentai.net" if thumbnail else "i.nhentai.net"
        return issue("nhentai", f"https://{host}/galleries/{media}/{name}.{extension}")

    def comic(self, raw: dict) -> Comic:
        title = raw["title"]
        return Comic(id=str(raw["id"]), source="nhentai", title=title.get("japanese") or title.get("english") or title.get("pretty", ""),
                     author=" / ".join(t["name"] for t in raw.get("tags", []) if t["type"] == "artist") or "未知作者",
                     cover=self.image(raw["media_id"], "cover", raw["images"]["cover"]["t"], True),
                     tags=[t["name"] for t in raw.get("tags", []) if t["type"] in ("tag", "language")],
                     pages=raw.get("num_pages", len(raw["images"].get("pages", []))))

    def search(self, query: str, page: int, sort: str) -> SearchPage:
        if query:
            path = "galleries/search?" + urlencode({"query": query, "page": page, "sort": "date" if sort == "latest" else "popular"})
        else:
            path = f"galleries/all?page={page}" + ("&sort=popular" if sort == "popular" else "")
        data = fetch_json("https://nhentai.net/api/" + path)
        return SearchPage(items=[self.comic(d) for d in data["result"]], has_more=page < data["num_pages"])

    def raw_detail(self, comic_id: str):
        return fetch_json("https://nhentai.net/api/gallery/" + require_id(comic_id))

    def detail(self, comic_id: str) -> Detail:
        return Detail(comic=self.comic(self.raw_detail(comic_id)), chapters=[Chapter(id="1", title="全一册")])

    def pages(self, comic_id: str, chapter_id: str) -> list[str]:
        if chapter_id != "1":
            raise HTTPException(404, "章节不存在")
        raw = self.raw_detail(comic_id)
        return [self.image(raw["media_id"], str(i + 1), p["t"]) for i, p in enumerate(raw["images"]["pages"])]


_jm_local = threading.local()


class Jm:
    source = "jm"

    @staticmethod
    def cover(comic_id: str):
        from jmcomic import JmcomicText
        return issue("jm", JmcomicText.get_album_cover_url(comic_id, size="_3x4"))

    @staticmethod
    def client():
        if not hasattr(_jm_local, "client"):
            from jmcomic import JmOption
            _jm_local.client = JmOption.construct({"log": False, "client": {"impl": "api", "retry_times": 0,
                                                   "postman": {"meta_data": {"timeout": 15}}}}).build_jm_client()
        return _jm_local.client

    def search(self, query: str, page: int, sort: str) -> SearchPage:
        client = self.client()
        order = "mr" if sort == "latest" else "mv"
        data = client.search_site(query, page=page, order_by=order) if query else client.categories_filter(page=page, time="a", category="0", order_by=order)
        return SearchPage(items=[Comic(id=aid, source="jm", title=title, tags=tags, cover=self.cover(aid)) for aid, title, tags in data.iter_id_title_tag()], has_more=page < data.page_count)

    def detail(self, comic_id: str) -> Detail:
        album = self.client().get_album_detail(require_id(comic_id))
        return Detail(comic=Comic(id=album.album_id, source="jm", title=album.name, author=album.author,
                                 tags=album.tags, pages=album.page_count, description=album.description, cover=self.cover(album.album_id)),
                      chapters=[Chapter(id=str(e[0]), title=str(e[2])) for e in album.episode_list])

    def pages(self, comic_id: str, chapter_id: str) -> list[str]:
        # Validate membership so an arbitrary chapter cannot be served under another book.
        detail = self.detail(comic_id)
        if chapter_id not in {c.id for c in detail.chapters}:
            raise HTTPException(404, "章节不属于该作品")
        photo = self.client().get_photo_detail(require_id(chapter_id))
        return [issue("jm", image.download_url, str(image.scramble_id)) for image in photo]


def provider(source: str, token: str = ""):
    return {"jm": Jm, "bika": lambda: Bika(token), "nhentai": Nhentai}[source]()
