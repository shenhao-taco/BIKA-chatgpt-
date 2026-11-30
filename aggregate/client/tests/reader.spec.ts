import { test, expect } from "@playwright/test";

test("aggregated search, source filter, favorite and persisted shelf", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "查看 雾中的来信", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".book-card")).toHaveCount(12);
  await page
    .getByRole("button", { name: "收藏 雾中的来信", exact: true })
    .click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /我的书架/ })
    .click();
  await expect(page.locator(".book-card")).toHaveCount(1);
  await page.reload();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /我的书架/ })
    .click();
  await expect(
    page.getByRole("button", { name: "查看 雾中的来信", exact: true }),
  ).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "发现", exact: true })
    .click();
  await page
    .locator(".source-filters")
    .getByRole("button", { name: "哔咔", exact: true })
    .click();
  await expect(page.locator(".book-card")).toHaveCount(4);
  await page
    .locator(".source-filters")
    .getByRole("button", { name: "全部来源" })
    .click();
  await page.getByRole("textbox", { name: "搜索作品" }).fill("星际");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "查看 星际漫游手记", exact: true }),
  ).toBeVisible();
});

test("reader saves progress and resumes the correct page", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "查看 雾中的来信", exact: true })
    .click();
  await page
    .getByRole("button", { name: "第一章 · 抵达", exact: true })
    .click();
  await expect(
    page.getByRole("img", { name: "第 1 页", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "第 3 页", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "退出阅读" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "阅读历史", exact: true })
    .click();
  await expect(
    page.getByText("第一章 · 抵达 · 第 3 / 8 页", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "继续阅读" }).click();
  await expect(
    page.getByRole("img", { name: "第 3 页", exact: true }),
  ).toBeVisible();
});

test("downloaded chapter opens after all network requests fail", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "查看 雾中的来信", exact: true })
    .click();
  await page.getByRole("button", { name: "下载 第一章 · 抵达" }).click();
  await expect(
    page.getByText("章节已保存，可以离线阅读", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭详情" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /离线下载/ })
    .click();
  await expect(page.locator(".offline-list article")).toHaveCount(1);
  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "阅读", exact: true }).click();
  await expect(
    page.getByText("第一章 · 抵达 · 离线阅读", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "第 1 页", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "第 2 页", exact: true }),
  ).toBeVisible();
});

test("partial upstream failure preserves other results and never uses demo", async ({
  page,
}) => {
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: {
        page: 1,
        mode: "live",
        results: [
          { source: "bika", error: "哔咔需要登录", items: [], has_more: false },
          {
            source: "jm",
            error: null,
            has_more: false,
            items: [
              {
                id: "123",
                source: "jm",
                title: "Fixture result",
                author: "Fixture",
                cover: "",
                tags: [],
                pages: 0,
                description: "",
                demo: false,
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByText("哔咔需要登录", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "查看 Fixture result", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".book-card")).toHaveCount(1);
});

test("a failed image download does not publish an incomplete offline chapter", async ({
  page,
}) => {
  await page.route("**/api/demo/page/7", (route) =>
    route.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "查看 雾中的来信", exact: true })
    .click();
  await page.getByRole("button", { name: "下载 第一章 · 抵达" }).click();
  await expect(
    page.getByText("图片加载失败 (503)", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭详情" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /离线下载/ })
    .click();
  await expect(
    page.getByText("把下一章装进行囊", { exact: true }),
  ).toBeVisible();
});

test("mobile navigation, detail and reader fit a 390px viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".book-card")).toHaveCount(12);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "查看 雾中的来信", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "关闭详情" }).click();
  await page
    .locator(".bottom-nav")
    .getByRole("button", { name: "设置", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "连接与来源" })).toBeVisible();
  await page.getByRole("button", { name: "展开导航" }).click();
  await expect(page.locator(".sidebar")).toHaveClass(/is-open/);
  await page.getByRole("button", { name: "关闭导航" }).click();
});

test("live mode settings persist and demo books stay separate", async ({
  page,
}) => {
  await page.route("**/api/search?**", (route) =>
    route.request().url().includes("mode=live")
      ? route.fulfill({ json: { page: 1, mode: "live", results: [] } })
      : route.continue(),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "收藏 雾中的来信", exact: true })
    .click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "管理我的来源" })
    .click();
  await page.getByRole("radio", { name: /真实来源/ }).check();
  await page.getByRole("button", { name: "保存设置" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /我的书架/ })
    .click();
  await expect(
    page.getByText("书架在等你的第一本", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".mode-pill")).toHaveText("真实来源");
});

test("dark mode keeps readable foreground and background after reload", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "切换深色模式" }).click();
  const colors = await page.locator("html").evaluate((element) => {
    const style = getComputedStyle(element);
    const average = (value: string) =>
      value
        .match(/\d+/g)!
        .slice(0, 3)
        .reduce((sum, n) => sum + Number(n), 0) / 3;
    return {
      background: average(style.backgroundColor),
      foreground: average(style.color),
    };
  });
  expect(colors.background).toBeLessThan(70);
  expect(colors.foreground).toBeGreaterThan(150);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("installed PWA shell reloads and reads a saved chapter while fully offline", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "查看 雾中的来信", exact: true })
    .click();
  await page.getByRole("button", { name: "下载 第一章 · 抵达" }).click();
  await expect(
    page.getByText("章节已保存，可以离线阅读", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭详情" }).click();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  try {
    await page.reload();
    await page
      .locator(".sidebar")
      .getByRole("button", { name: /离线下载/ })
      .click();
    await page.getByRole("button", { name: "阅读", exact: true }).click();
    await expect(
      page.getByRole("img", { name: "第 1 页", exact: true }),
    ).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
