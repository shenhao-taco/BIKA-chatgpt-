from typing import Literal

from pydantic import BaseModel, Field

Source = Literal["jm", "bika", "nhentai"]


class Comic(BaseModel):
    id: str
    source: Source
    title: str
    author: str = "未知作者"
    cover: str = ""
    tags: list[str] = Field(default_factory=list)
    pages: int = 0
    description: str = ""
    demo: bool = False


class Chapter(BaseModel):
    id: str
    title: str


class Detail(BaseModel):
    comic: Comic
    chapters: list[Chapter]


class SearchPage(BaseModel):
    items: list[Comic]
    has_more: bool


class SourceResult(BaseModel):
    source: Source
    items: list[Comic] = Field(default_factory=list)
    has_more: bool = False
    error: str | None = None


class SearchResult(BaseModel):
    results: list[SourceResult]
    page: int
    mode: Literal["demo", "live"]
