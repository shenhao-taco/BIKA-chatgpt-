# 墨合 Moko

基于现有两个 fork 开发的 JM、哔咔、nhentai 聚合客户端。目标平台为 **Android、Windows、网页/PWA**。

![桌面网页预览](docs/desktop-preview.png)

## 首版能力

- 三来源统一检索、来源筛选、分页，以及单个来源失败时保留其他结果。
- 作品详情、章节目录、哔咔登录、单页翻页和连续滚动阅读。
- 本机收藏、阅读历史、按作品与章节恢复页码。
- 按章节离线下载、取消下载、离线阅读及删除已下载章节。页面全部成功后才提交到 IndexedDB。
- 响应式中文界面、深色模式、Android 返回键、Windows Electron 窗口和 PWA 应用缓存。
- 原创且明确标注的演示内容；真实来源模式与演示模式分别保存书架和进度，不以演示内容替代真实接口错误。

三端共享 React + TypeScript 界面。Capacitor 提供 Android 壳，Electron 提供 Windows 壳；FastAPI 网关负责调用来源、统一数据及转发图片。**安装包不内置 Python 网关，真实访问与在线演示都需要连接一个运行中的网关**。Windows 可以运行本机网关，Android 应连接可访问的 HTTPS 网关。下载完成的章节可在原网关与内容模式下离线打开。

## 与两个 fork 的关系

| 项目 | 复用方式 |
| --- | --- |
| [shenhao-taco/BIKA-chatgpt-](https://github.com/shenhao-taco/BIKA-chatgpt-) | 在 `aggregate/` 内新增跨端应用；哔咔签名及协议映射来自原 `core/network`，原 Kotlin 工程保留。基线 `a6fcf3b4bba8ca8567ab38f7458586b96ad8e038` 的完整值见 `docs/architecture.md`。 |
| [shenhao-taco/JMComic-Crawler-Python-chantgpt](https://github.com/shenhao-taco/JMComic-Crawler-Python-chantgpt) | 作为 Python 依赖固定到 `f60b752c771dbc50212a7c9b7929951573c76001`，实际调用搜索、详情、章节与图片还原接口；无需修改 SDK 仓库。 |
| nhentai | 新增独立适配器，转换 Gallery API 的作品、标签及图片格式。 |

JM 图片通过 SDK 还原后返回。哔咔和 nhentai 图片通过有签名、有过期时间的地址转发。没有接入任意 URL 的开放代理。

## 本地运行

需要 Python 3.11+（已验证 3.12）、Node.js 22+ 和 Git。下列命令从 `aggregate/` 目录执行。

```bash
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
source .venv/bin/activate
pip install -r gateway/requirements.lock
pip install --no-deps -e gateway
uvicorn moko.app:app --host 127.0.0.1 --port 8787
```

另开一个终端：

```bash
cd client
npm ci
npm run dev
```

浏览器打开 `http://localhost:3000`，默认进入演示模式。开发服务器将 `/api` 转发到本机 8787。真实来源在「来源管理」切换；哔咔需先保存网关配置再登录。JM 和 nhentai 使用匿名接口，受来源端可用性与网关网络影响。

## 网页生产运行

```bash
cd client
npm ci
npm run build
cd ..
# Windows PowerShell: $env:MOKO_WEB_DIR = (Resolve-Path client/dist).Path
export MOKO_WEB_DIR="$PWD/client/dist"
uvicorn moko.app:app --host 127.0.0.1 --port 8787
```

网关同时提供 `/api` 和网页。外部访问时用 HTTPS 反向代理。PWA 应用缓存和安装功能需要 HTTPS 或浏览器认可的 localhost 安全上下文。

Docker Compose 可构建同样的服务（须安装 Docker）：

```bash
cp .env.example .env
# 将 .env 中两项 replace-with-* 替换为分别生成的随机值
docker compose up --build -d
```

Compose 默认只在本机 `127.0.0.1:8787` 监听，供反向代理接入。客户端的「网关访问密钥」填写与 `MOKO_API_TOKEN` 相同的值。

## Android APK

需要 JDK 21、Android SDK 35、Build Tools 34.0.0 和 35.0.0。

```bash
cd client
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
# Windows: .\gradlew.bat assembleDebug
```

APK 位于 `client/android/app/build/outputs/apk/debug/app-debug.apk`，是开发调试签名包。支持 Android 6.0+；实际兼容性还取决于设备 Android System WebView 版本。模拟器默认网关为 `http://10.0.2.2:8787`；真机请在来源管理填写你的 HTTPS 网关根地址。Android 仅允许 localhost、127.0.0.1、10.0.2.2 使用明文连接。

## Windows

```bash
cd client
npm ci
npm run desktop
# 生成安装包和便携版
npm run desktop:package
```

输出 `client/release/Moko-0.1.0-setup.exe` 与 `Moko-0.1.0-portable.exe`，为未做发布者签名的预览包。客户端默认连接 `http://127.0.0.1:8787`，也可以在来源管理指定 HTTPS 网关。Electron 渲染进程关闭 Node 集成，启用 sandbox/context isolation，不提供通用 IPC 桥。

## 检查与构建流程

```bash
# aggregate/，已激活 .venv
pytest -q tests
cd client
npm run build
npx playwright install chromium
# 另开终端运行网关与 npm run preview 后
npm test
```

使用系统 Chromium 时设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE`；测试 URL 默认 `http://127.0.0.1:3000`，可用 `MOKO_TEST_URL` 修改。端到端测试不访问真实内容来源。

[Aggregate Client 工作流](../.github/workflows/Aggregate.yml) 在 PR 或相关分支提交时验证网关、PWA 和浏览器流程，并分别构建调试 APK、Windows 安装包与便携版，作为 Actions artifact 提供，不自动创建 Release。

## 当前边界

真实来源适配器经过模拟响应契约测试，未使用用户账号完成线上内容联调；来源改版、访问挑战及 CDN 域名变化仍可能需要调整。当前不提供账号注册、评论、站点收藏同步、跨设备同步、后台下载和原生自动更新。关闭应用会停止未完成下载。下载可在本地列表删除；清除浏览器/应用数据会清除书架和离线内容。

设置与本机数据按「网关地址 + 内容模式」隔离。访问密钥和哔咔登录令牌仅保存在 sessionStorage，关闭会话后需要重新填写；密码不保存。建议使用长期稳定的网关地址，避免切换地址后误以为本地数据丢失。

配置、接口与后续扩展见 [架构说明](docs/architecture.md)。本项目遵循仓库 GPL-3.0；JM SDK 的 MIT 许可及来源见 [第三方声明](THIRD_PARTY_NOTICES.md)。
