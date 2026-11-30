import hashlib
import hmac
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

from moko import assets, providers
from moko.app import app
from moko.models import SearchPage


@pytest.fixture
async def client(monkeypatch):
    monkeypatch.delenv("MOKO_API_TOKEN", raising=False)
    # Any unexpected request to a real upstream is a test failure.
    def blocked(*args, **kwargs):
        raise AssertionError("Tests must not fetch upstream content")
    monkeypatch.setattr(httpx.Client, "request", blocked)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        yield client


async def test_demo_search_detail_and_chapter(client):
    result = (await client.get("/api/search")).json()
    assert result["mode"] == "demo"
    assert {r["source"] for r in result["results"]} == {"jm", "bika", "nhentai"}
    assert sum(len(r["items"]) for r in result["results"]) == 12
    comic = result["results"][0]["items"][0]
    assert comic["demo"] is True
    path = f'/api/comics/{comic["source"]}/{comic["id"]}'
    detail = (await client.get(path)).json()
    assert len(detail["chapters"]) == 2
    pages = (await client.get(path + "/chapters/1")).json()["pages"]
    assert len(pages) == 8
    response = await client.get(pages[0])
    assert response.headers["content-type"].startswith("image/svg+xml")
    assert "原创演示内页" in response.text


async def test_demo_filter_paging_and_invalid_ids(client):
    result = (await client.get("/api/search", params={"q": "星际", "sources": "bika"})).json()
    assert [c["title"] for c in result["results"][0]["items"]] == ["星际漫游手记"]
    result = (await client.get("/api/search?page=2")).json()
    assert all(not r["items"] and not r["has_more"] for r in result["results"])
    for path, status in [("/api/search?sources=unknown", 422), ("/api/search?page=0", 422),
                         ("/api/comics/bika/demo-0", 404), ("/api/comics/jm/demo-0/chapters/3", 404),
                         ("/api/comics/unknown/123", 422)]:
        assert (await client.get(path)).status_code == status


async def test_source_failures_are_isolated_without_demo_fallback(client, monkeypatch):
    def fake(source, token):
        class Provider:
            def search(self, *args):
                if source == "bika":
                    raise HTTPException(401, "需要登录")
                return SearchPage(items=[], has_more=source == "jm")
        return Provider()
    monkeypatch.setattr("moko.app.provider", fake)
    result = (await client.get("/api/search?mode=live")).json()
    assert result["mode"] == "live"
    assert result["results"][1]["error"] == "需要登录"
    assert result["results"][0]["has_more"] is True
    assert result["results"][0]["error"] is None
    assert all(not r["items"] for r in result["results"])


async def test_gateway_auth_and_signed_asset_boundary(client, monkeypatch):
    monkeypatch.setenv("MOKO_API_TOKEN", "test-key")
    assert (await client.get("/api/search")).status_code == 401
    assert (await client.get("/health")).status_code == 200
    assert (await client.get("/api/search", headers={"Authorization": "Bearer test-key"})).status_code == 200
    assert (await client.get("/api/assets/invalid.token")).status_code == 403


async def test_native_clients_can_read_gateway_auth_errors(client, monkeypatch):
    monkeypatch.setenv("MOKO_API_TOKEN", "test-key")
    response = await client.get("/api/search", headers={"Origin": "https://localhost"})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == "https://localhost"


def test_bika_signature_matches_kotlin_contract():
    # This vector covers query inclusion, lowercasing, nonce and method.
    headers = providers.Bika.headers("comics?page=2&c=tag", "GET", "session-a", timestamp=1700000000,
                                     nonce="0123456789abcdef0123456789abcdef")
    assert headers["signature"] == "32006a386ad92495f7a54394c048625b6117da5c74a80e075e82173d24a4e6a5"
    assert headers["authorization"] == "session-a"
    assert "authorization" not in providers.Bika.headers("comics", "GET")
    assert headers["signature"] != providers.Bika.headers("comics", "GET", timestamp=1700000000, nonce=headers["nonce"])["signature"]


def test_bika_login_search_and_all_chapter_pages(monkeypatch):
    calls = []
    def fake(url, **kwargs):
        calls.append((url, kwargs))
        if "sign-in" in url:
            return {"data": {"token": "session-a"}}
        if "advanced-search" in url:
            return {"data": {"comics": {"docs": [], "pages": 2}}}
        page = 2 if "page=2" in url else 1
        return {"data": {"pages": {"docs": [{"media": {"fileServer": "https://storage.picacomic.com", "path": f"{page}.jpg"}}], "pages": 2}}}
    monkeypatch.setattr(providers, "fetch_json", fake)
    assert providers.Bika().login("user@example.test", "password") == "session-a"
    with pytest.raises(HTTPException) as error:
        providers.Bika().search("test", 1, "latest")
    assert error.value.status_code == 401
    assert providers.Bika("session-a").search("test", 1, "latest").has_more
    assert calls[-1][1]["body"] == {"keyword": "test", "sort": "dd", "categories": []}
    assert len(providers.Bika("session-a").pages("a" * 24, "1")) == 2


def test_nhentai_normalization_image_formats_and_chapter_validation(monkeypatch):
    raw = {"id": 123, "media_id": "456", "title": {"english": "Fixture story"}, "num_pages": 2,
           "tags": [{"type": "artist", "name": "Fixture artist"}, {"type": "language", "name": "chinese"}],
           "images": {"cover": {"t": "j"}, "pages": [{"t": "p"}, {"t": "w"}]}}
    monkeypatch.setattr(providers, "fetch_json", lambda url: raw)
    provider = providers.Nhentai()
    detail = provider.detail("123")
    assert detail.comic.title == "Fixture story"
    assert detail.comic.author == "Fixture artist"
    assert detail.comic.tags == ["chinese"]
    pages = provider.pages("123", "1")
    assert assets.verify(pages[0].removeprefix("/api/assets/"))[1].endswith("/1.png")
    assert assets.verify(pages[1].removeprefix("/api/assets/"))[1].endswith("/2.webp")
    with pytest.raises(HTTPException):
        provider.pages("123", "2")
    with pytest.raises(HTTPException):
        provider.raw_detail("../123")


def test_jm_uses_fork_sdk_for_search_and_chapter_membership(monkeypatch):
    from jmcomic import JmSearchPage
    fake = SimpleNamespace(search_site=lambda *args, **kwargs: JmSearchPage([("123", {"name": "Fixture story", "tags": []})], 100, 1),
                           get_album_detail=lambda *args: SimpleNamespace(album_id="123", name="Fixture story", author="Fixture", tags=[], page_count=2,
                                                                         description="", episode_list=[("124", "1", "Chapter 1")]))
    monkeypatch.setattr(providers.Jm, "client", lambda self: fake)
    provider = providers.Jm()
    result = provider.search("fixture", 1, "latest")
    assert result.has_more
    assert assets.verify(result.items[0].cover.removeprefix("/api/assets/"))[0] == "jm"
    assert provider.detail("123").chapters[0].id == "124"
    with pytest.raises(HTTPException) as error:
        provider.pages("123", "999")
    assert error.value.status_code == 404


@pytest.mark.parametrize("url", ["https://127.0.0.1/page.jpg", "http://i.nhentai.net/a.jpg", "https://i.nhentai.net.evil.test/a.jpg", "https://user:pass@i.nhentai.net/a.jpg", "https://i.nhentai.net:444/a.jpg"])
def test_image_proxy_rejects_untrusted_urls(url):
    with pytest.raises(HTTPException):
        assets.issue("nhentai", url)


def test_image_tokens_reject_tampering_and_expiry(monkeypatch):
    path = assets.issue("nhentai", "https://i.nhentai.net/galleries/1/1.jpg")
    token = path.removeprefix("/api/assets/")
    assert assets.verify(token)[0] == "nhentai"
    payload, signature = token.rsplit(".", 1)
    with pytest.raises(HTTPException):
        assets.verify(payload + "." + ("0" if signature[0] != "0" else "1") + signature[1:])
    monkeypatch.setattr(assets.time, "time", lambda: 10 ** 12)
    with pytest.raises(HTTPException):
        assets.verify(token)


async def test_upstream_errors_do_not_expose_credentials(client, monkeypatch):
    def fake(*args):
        raise RuntimeError("secret-password token upstream-body")
    monkeypatch.setattr("moko.app.provider", fake)
    response = await client.get("/api/comics/nhentai/123?mode=live")
    assert response.status_code == 502
    assert "secret-password" not in response.text
