"""Only provider-issued, expiring URLs can be fetched by the image proxy."""
import base64
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlsplit

from fastapi import HTTPException

_KEY = os.environ.get("MOKO_ASSET_SECRET", "").encode() or os.urandom(32)
DOMAINS = {
    "bika": tuple(os.environ.get("MOKO_BIKA_IMAGE_DOMAINS", "picacomic.com,picacomic.xyz,picacomic.net").split(",")),
    "nhentai": ("nhentai.net",),
    "jm": tuple(os.environ.get("MOKO_JM_IMAGE_DOMAINS", "jmapiproxy1.cc,jmapiproxy2.cc,jmapinodeudzn.net,18comic.org,18comic.vip,jmcomic.me,jmcomic.org").split(",")),
}


def validate_url(source: str, url: str) -> str:
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if (parsed.scheme != "https" or parsed.username or parsed.password
            or parsed.port not in (None, 443)
            or not any(host == d or host.endswith("." + d) for d in DOMAINS[source])):
        raise HTTPException(502, "来源返回了不支持的图片域名，请检查网关域名配置")
    return url


def issue(source: str, url: str, scramble: str = "") -> str:
    validate_url(source, url)
    data = json.dumps([source, url, scramble, int(time.time()) + 86400], separators=(",", ":")).encode()
    payload = base64.urlsafe_b64encode(data).decode().rstrip("=")
    signature = hmac.new(_KEY, payload.encode(), hashlib.sha256).hexdigest()
    return f"/api/assets/{payload}.{signature}"


def verify(token: str) -> tuple[str, str, str]:
    try:
        payload, signature = token.rsplit(".", 1)
        expected = hmac.new(_KEY, payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError()
        source, url, scramble, expires = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if expires < time.time():
            raise ValueError()
        validate_url(source, url)
        return source, url, scramble
    except (ValueError, KeyError, TypeError):
        raise HTTPException(403, "图片链接已过期，请重新打开章节") from None
