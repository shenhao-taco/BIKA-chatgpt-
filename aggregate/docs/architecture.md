# 架构与接口

基线：BIKA `a6fcf3b4bba8ca8567ab38f7458586b96ad8e038`；JM SDK `f60b752c771dbc50212a7c9b7929951573c76001`。

```mermaid
flowchart LR
  W[网页 / PWA] --> R[共享 React 客户端]
  A[Android / Capacitor] --> R
  D[Windows / Electron] --> R
  R --> L[(本机 IndexedDB)]
  R --> G[FastAPI 网关]
  G --> B[哔咔签名适配器]
  G --> J[固定版本 JM SDK]
  G --> N[nhentai Gallery 适配器]
```

## 选择与边界

现有哔咔工程是 Kotlin Android，JM 是 Python 库。为了覆盖 Windows 和网页，在 `aggregate/` 中建立共享界面与网关，避免先把 Python 解密/图片还原重写到另一种语言。原 Android 工程不参与新应用构建；两个客户端可同时安装。

网页和网关可同源部署；Android/Windows 向配置的网关发起请求。此首版不是手机内直接运行 Python 的离线单体应用。离线下载后的图片存储在客户端，阅读本地章节无需请求网关。

`gateway/moko/providers.py` 定义三套相同能力：`search(query, page, sort)`、`detail(comic_id)`、`pages(comic_id, chapter_id)`。`models.py` 是统一模型。来源 ID 与作品 ID 联合标识作品，阅读页码从 0 开始保存。搜索结果保留每个来源独立的分页和错误状态；客户端交错显示结果。当前聚合分页使用同一页码请求所选来源，不做跨站去重。

## HTTP

| 方法与路径 | 用途 |
| --- | --- |
| `GET /health` | 网关版本和存活检查，不访问上游 |
| `GET /api/search?q=&sources=jm,bika,nhentai&page=1&sort=latest&mode=demo` | 聚合搜索；sort 可为 latest/popular，mode 为 demo/live |
| `GET /api/comics/{source}/{id}?mode=live` | 作品详情与全部章节 |
| `GET /api/comics/{source}/{id}/chapters/{chapter}?mode=live` | 完整章节图片地址，哔咔自动收集图片分页 |
| `POST /api/bika/login` | JSON email/password，返回当前用户的来源令牌 |
| `GET /api/assets/{signed-token}` | 只转发网关签发的来源图片；JM 图片由 SDK 还原 |
| `GET /api/demo/{cover,page}/{index}` | 原创演示 SVG，不请求上游 |

若配置 `MOKO_API_TOKEN`，API 需要 `Authorization: Bearer ...`。哔咔请求额外携带 `X-Bika-Token`，按请求传递，无共享用户登录状态。图片地址本身携带签名能力，24 小时失效；不要公开转发此类地址。重开章节会重新获得图片链接。网关重启时若没有固定 `MOKO_ASSET_SECRET`，旧签名会失效。

## 环境变量

| 名称 | 用途 |
| --- | --- |
| `MOKO_API_TOKEN` | 网关访问密钥；未配置时适合本机使用 |
| `MOKO_ASSET_SECRET` | 图片签名密钥；生产建议固定随机值 |
| `MOKO_ORIGINS` | 精确的 CORS 来源列表，以逗号分隔。Windows file 窗口使用 `null`，Android 使用 `https://localhost`；跨域网页需添加自己的 HTTPS origin |
| `MOKO_WEB_DIR` | 生产网页 dist 绝对路径，设置后同进程提供静态网页 |
| `MOKO_BIKA_IMAGE_DOMAINS` | 哔咔图片根域白名单，来源更换 CDN 时配置 |
| `MOKO_JM_IMAGE_DOMAINS` | JM 图片根域白名单，默认含固定 SDK 的 CDN 根域 |

白名单校验要求 HTTPS、无 URL 用户信息、端口为默认或 443，且主机为根域或其子域。图片代理不跟随 HTTP 重定向。环境变量属于网关所有者配置，不从客户端接受任意上游地址。

## 本地存储

- `localStorage`：网关地址、模式、来源启用项、主题与阅读方式。
- `sessionStorage`：网关访问密钥、哔咔 token，按网关隔离。
- `IndexedDB`：收藏、最近 300 本阅读记录、完整离线章节 Blob。按网关地址、模式、来源、作品和章节隔离。
- Service worker：仅缓存应用静态文件；API 与登录请求不做运行时缓存。

阅读进度在翻页后防抖保存，退出阅读时等待存储完成；后台切换时尝试刷新进度。离线章节下载使用三个并发图片请求，全成功后原子写入单条记录，取消和失败不提交半成品。当前不支持后台继续下载或断点续传。

## 验证范围

网关测试验证三来源结构转换、哔咔签名与多页收集、JM SDK 调用与章节归属、来源错误隔离、参数和图片签名边界。浏览器测试覆盖收藏与刷新、筛选与搜索、阅读恢复、离线 Blob 阅读、模式存储隔离和 390px 布局。测试仅用原创演示内容和固定模拟数据，不代替真实来源联调。原生构建与设备运行分别记录，不把网页测试视为 Android/Windows 实机测试。

后续可在统一模型之上加入云端账户同步、可恢复下载任务、更多排序与标签查询，以及经过真机验证的原生发布签名流程。
