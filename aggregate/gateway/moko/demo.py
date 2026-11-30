"""Original, non-explicit fixtures. Demo data is always labelled separately."""
from html import escape

from fastapi import HTTPException

from .models import Chapter, Comic, Detail, SearchPage, Source

TITLES = ["雾中的来信", "星际漫游手记", "夏日的最后一页", "月光下的书店", "山海之间", "雨停之前", "流动的城市", "远方的回声", "光的旅行", "深蓝档案", "森林邮局", "凌晨四点"]
COLORS = [("#dae2cf", "#637b58"), ("#d5dfe9", "#506b8a"), ("#efdfca", "#a87b52"), ("#dcd7ea", "#76628b"), ("#e7d7d2", "#9f6d62"), ("#d2e1df", "#4d7c77")]


def all_comics() -> list[Comic]:
    return [Comic(id=f"demo-{i}", source=["jm", "bika", "nhentai"][i % 3], title=title,
                  author=["青山工作室", "宇宙观测社", "一页编辑部", "月白"][i % 4],
                  cover=f"/api/demo/cover/{i}", tags=[["日常", "短篇"], ["科幻", "冒险"], ["旅行", "插画"]][i % 3],
                  pages=16, description="这是一部原创演示作品，用于体验聚合浏览、收藏、离线下载与阅读进度。封面和内页均为程序绘制的抽象图形。", demo=True)
            for i, title in enumerate(TITLES)]


def search(source: Source, query: str, page: int) -> SearchPage:
    matches = [c for c in all_comics() if c.source == source and query.lower() in (c.title + c.author + " ".join(c.tags)).lower()]
    return SearchPage(items=matches if page == 1 else [], has_more=False)


def detail(source: Source, comic_id: str) -> Detail:
    comic = next((c for c in all_comics() if c.source == source and c.id == comic_id), None)
    if comic is None:
        raise HTTPException(404, "作品不存在")
    return Detail(comic=comic, chapters=[Chapter(id="1", title="第一章 · 抵达"), Chapter(id="2", title="第二章 · 出发")])


def artwork(index: int, page: bool = False) -> str:
    bg, ink = COLORS[index % len(COLORS)]
    title = escape(TITLES[index % len(TITLES)])
    if page:
        return f'''<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1250" viewBox="0 0 900 1250"><rect width="900" height="1250" fill="#faf8f2"/><rect x="70" y="80" width="760" height="460" rx="8" fill="{bg}"/><circle cx="{280 + index * 24 % 350}" cy="290" r="140" fill="{ink}" opacity=".65"/><path d="M70 450 Q350 230 830 450 V540 H70" fill="{ink}" opacity=".45"/><rect x="70" y="580" width="350" height="440" fill="{bg}"/><rect x="460" y="580" width="370" height="440" fill="{ink}" opacity=".3"/><text x="85" y="1100" font-size="22" fill="#57594e" font-family="sans-serif">{title} · 原创演示内页</text><text x="85" y="1150" font-size="18" fill="#797b72" font-family="sans-serif">{index + 1:02d} / 体验阅读、收藏与离线缓存</text></svg>'''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640" viewBox="0 0 480 640"><rect width="480" height="640" fill="{bg}"/><circle cx="{230 + index * 31 % 90}" cy="245" r="145" fill="{ink}" opacity=".55"/><circle cx="130" cy="185" r="90" fill="#fff" opacity=".28"/><path d="M-60 460 Q140 170 540 430 L540 700 H-60Z" fill="{ink}" opacity=".55"/><path d="M-30 490 Q280 330 520 570 V670 H-30Z" fill="#fff" opacity=".28"/><text x="38" y="64" font-size="16" letter-spacing="5" fill="{ink}" font-family="sans-serif">MOKO ORIGINAL</text><text x="36" y="555" font-size="30" fill="#fff" font-family="sans-serif">{title}</text><text x="38" y="593" font-size="14" letter-spacing="3" fill="#fff" font-family="sans-serif">VOL. {index + 1:02d} / 演示作品</text></svg>'''
