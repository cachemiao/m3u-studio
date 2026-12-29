const { test, expect } = require("@playwright/test");
const version = require("node:fs")
  .readFileSync(require("node:path").resolve("app/VERSION"), "utf8")
  .trim();
const nextVersion = version.replace(/\d+$/, (patch) => Number(patch) + 1);
const headers = { "X-IPTV-Request": "1" };
async function openWorkspace(page) {
  const signedIn = await page.request.post("/api/auth/login", {
    headers,
    data: { username: "test-admin", password: "browser-test-password-only" },
  });
  expect(signedIn.ok()).toBeTruthy();
  const current = await (await page.request.get("/api/state")).json();
  const channels = Array.from({ length: 12 }, (_, i) => ({
    id: "c" + i,
    name: "Sample " + i,
    group: i < 6 ? "News" : "Culture",
    url: "https://stream.example.invalid/" + i,
    logo: "",
    epg_id: "demo." + i,
    days: 7,
  }));
  await page.request.put("/api/state", {
    headers,
    data: {
      revision: current.revision,
      epg: "",
      lists: [
        {
          id: "one",
          name: "Sample list",
          groups: ["News", "Culture"],
          channels,
          enabled: true,
          epg: "",
          slug: "",
        },
      ],
    },
  });
  await page.route("**/api/version", (r) =>
    r.fulfill({ json: { current_version: version, update_available: false } }),
  );
  await page.goto("/");
  await expect(page.locator(".channel")).toHaveCount(12);
}
test("edit, undo and redo preserve channel data", async ({ page }) => {
  await openWorkspace(page);
  await page.locator(".channel").first().hover();
  await page.locator(".channel .actions button").first().click();
  await page.locator("#channelForm [name=name]").fill("Updated");
  await page.locator("#channelForm button.primary").click();
  await expect(page.locator(".channel-name").first()).toHaveText("Updated");
  await page.locator("#undo").click();
  await expect(page.locator(".channel-name").first()).toHaveText("Sample 0");
  await page.locator("#redo").click();
  await expect(page.locator(".channel-name").first()).toHaveText("Updated");
});
test("browser draft survives reload without publishing", async ({ page }) => {
  await openWorkspace(page);
  await page.locator(".channel").first().hover();
  await page.locator(".channel .actions button").first().click();
  await page.locator("#channelForm [name=name]").fill("Draft only");
  await page.locator("#channelForm button.primary").click();
  page.on("dialog", (d) => d.accept());
  await page.reload();
  await expect(page.locator("#interactionDialog")).toBeVisible();
  await page.locator("#interactionConfirm").click();
  await expect(page.locator(".channel-name").first()).toHaveText("Draft only");
  expect(
    (await (await page.request.get("/api/state")).json()).lists[0].channels[0]
      .name,
  ).toBe("Sample 0");
});
test("selected channels move as one undoable block", async ({ page }) => {
  await openWorkspace(page);
  for (const i of [1, 3, 5])
    await page.locator(".channel-select").nth(i).check();
  await page
    .locator(".channel")
    .nth(1)
    .locator(".handle")
    .dragTo(page.locator(".channel").first(), {
      targetPosition: { x: 150, y: 3 },
    });
  expect(
    await page
      .locator(".channel")
      .evaluateAll((ns) => ns.slice(0, 3).map((n) => n.dataset.id)),
  ).toEqual(["c1", "c3", "c5"]);
  await page.locator("#undo").click();
  await expect(page.locator(".channel").first()).toHaveAttribute(
    "data-id",
    "c0",
  );
});
test("URL copy fallback leaves editor unchanged", async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    Object.defineProperty(window, "isSecureContext", { value: false });
    document.execCommand = () => {
      window.copied = document.querySelector(".clipboard-helper").value;
      return true;
    };
  });
  await page.locator(".stream").first().click();
  await expect(page.locator(".stream-copy-feedback").first()).toContainText(
    "已复制",
  );
  expect(await page.evaluate(() => window.copied)).toBe(
    "https://stream.example.invalid/0",
  );
  await expect(page.locator("#undo")).toBeDisabled();
});
test("demo resets and makes no backend/external requests", async ({ page }) => {
  const requests = [];
  page.on("request", (r) =>
    requests.push({ url: r.url(), method: r.method() }),
  );
  await page.goto("/demo/?lang=zh");
  await expect(page.locator("#backupArchive")).toBeDisabled();
  await expect(page.locator("#exportListM3u")).toBeDisabled();
  await page.locator("#settings").click();
  await expect(page.locator(".subscription-export").first()).toBeDisabled();
  await page.locator("#settingsDialog .close").click();
  await expect(page.locator("#exportLogos")).toBeDisabled();
  await expect(page.locator(".channel")).toHaveCount(24);
  await page.locator("#import").click();
  await page.locator("#demoSampleApply").click();
  await expect(page.locator(".channel")).toHaveCount(27);
  await page.locator("#save").click();
  await expect(page.locator("#toast")).toContainText("未生成真实订阅");
  await page.reload();
  await expect(page.locator(".channel")).toHaveCount(24);
  expect(
    requests.every(
      (r) =>
        r.method === "GET" && new URL(r.url).origin === "http://127.0.0.1:8357",
    ),
  ).toBeTruthy();
  for (const width of [390, 768, 1500]) {
    await page.setViewportSize({ width, height: 960 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
});

test("configuration/logo ZIP round trip stays a draft and library exports separately", async ({
  page,
}, testInfo) => {
  const fs = require("node:fs");
  const path = require("node:path");
  await openWorkspace(page);
  const uploaded = await page.request.post("/api/logos", {
    headers,
    multipart: {
      replace: "1",
      file: {
        name: "Browser backup sample.png",
        mimeType: "image/png",
        buffer: fs.readFileSync(path.resolve("demo/logos/城市综合 HD.png")),
      },
    },
  });
  expect(uploaded.ok(), await uploaded.text()).toBeTruthy();
  const published = await (await page.request.get("/api/state")).json();
  await page.locator(".channel").first().hover();
  await page.locator(".channel .actions button").first().click();
  await page.locator("#channelForm [name=name]").fill("Archive draft");
  await page.locator("#channelForm button.primary").click();
  await page.locator("#preferences").click();
  await expect(page.locator("#preferencesDialog #manageLogos")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("backup-settings.png") });
  const downloadEvent = page.waitForEvent("download");
  await page.locator("#backupArchive").click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("m3u-studio-backup.zip");
  const saved = testInfo.outputPath("backup.zip");
  await download.saveAs(saved);
  await page.locator("#preferencesDialog .close").click();
  await page.locator(".channel").first().hover();
  await page.locator(".channel .actions button").first().click();
  await page.locator("#channelForm [name=name]").fill("Discard this edit");
  await page.locator("#channelForm button.primary").click();
  await page.locator("#preferences").click();
  await page.locator("#restoreFile").setInputFiles(saved);
  await expect(page.locator("#interactionDialog")).toBeVisible();
  await page.locator("#interactionConfirm").click();
  await expect(page.locator("#preferencesDialog")).not.toBeVisible();
  await expect(page.locator(".channel-name").first()).toHaveText(
    "Archive draft",
  );
  expect(await (await page.request.get("/api/state")).json()).toEqual(
    published,
  );
  await expect(page.locator("#toast")).toContainText("已载入草稿");
  expect(
    await page
      .locator(".aside-bottom > button")
      .evaluateAll((nodes) => nodes.map((n) => n.id)),
  ).toEqual(["settings", "manageLogos", "preferences"]);
  await page.locator("#manageLogos").click();
  await expect(page.locator("#logoManagerDialog")).toBeVisible();
  await expect(page.locator("#managerLogoGrid img")).toHaveCount(1);
  const libraryImage = page.locator("#managerLogoGrid img").first();
  await libraryImage.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      libraryImage.evaluate(
        (image) => image.complete && image.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath("logo-library.png") });
  const logosEvent = page.waitForEvent("download");
  await page.locator("#exportLogos").click();
  expect((await logosEvent).suggestedFilename()).toBe("m3u-studio-logos.zip");
  await page.locator("#logoManagerDialog .close").click();
  await page.screenshot({ path: testInfo.outputPath("sidebar.png") });
  await page.locator("#preferences").click();
  for (const width of [390, 768, 1500]) {
    await page.setViewportSize({ width, height: 960 });
    const bounds = await page.locator("#preferencesDialog").boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  }
  await page.locator("#restoreFile").setInputFiles({
    name: "legacy.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(published)),
  });
  await page.locator("#interactionConfirm").click();
  await expect(page.locator(".channel-name").first()).toHaveText("Sample 0");
  expect(await (await page.request.get("/api/state")).json()).toEqual(
    published,
  );
});

test("version button checks updates while brand and persistent dot link to project", async ({
  page,
}, testInfo) => {
  await openWorkspace(page);
  await page.clock.install();
  const project = "https://github.com/cachemiao/m3u-studio";
  await expect(page.locator("#projectBrand")).toHaveAttribute("href", project);
  await expect(page.locator("#projectBrand #headerVersion")).toHaveCount(0);
  await expect(page.locator("#headerVersion")).toHaveText("v " + version);
  let available = false,
    failed = false,
    calls = 0,
    failureCode = null;
  await page.route("**/api/version/check", (route) => {
    expect(route.request().method()).toBe("POST");
    calls++;
    return route.fulfill({
      json: {
        current_version: version,
        latest_version: available ? nextVersion : version,
        update_available: available,
        check_failed: failed,
        error_code: failureCode,
      },
    });
  });
  const before = await (await page.request.get("/api/state")).json();
  await page.locator("#headerVersion").click();
  await expect(page.locator("#versionNotice")).toHaveText(
    "已经是最新版本了喵~",
  );
  await expect(page.locator("#headerUpdate")).toBeHidden();
  await page.clock.fastForward(4100);
  await expect(page.locator("#versionNotice")).toBeHidden();
  available = true;
  await page.locator("#headerVersion").click();
  await expect(page.locator("#versionNotice")).toHaveText(
    "有新版本可以更新了喵~",
  );
  await expect(page.locator("#headerUpdate")).toBeVisible();
  await expect(page.locator("#headerUpdate")).toHaveAttribute("href", project);
  const dot = await page.locator("#headerUpdate i").boundingBox();
  const bubble = await page.locator("#versionNotice").boundingBox();
  expect(bubble.x).toBeGreaterThan(dot.x + dot.width);
  expect(
    Math.abs(bubble.y + bubble.height / 2 - dot.y - dot.height / 2),
  ).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath("version-update.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    await expect
      .poll(async () => {
        const box = await page.locator("#versionNotice").boundingBox();
        return box.x >= 0 && box.x + box.width <= width && box.y >= 0;
      })
      .toBeTruthy();
  }
  await page.setViewportSize({ width: 1500, height: 960 });
  await page.clock.fastForward(4100);
  await expect(page.locator("#versionNotice")).toBeHidden();
  await expect(page.locator("#headerUpdate")).toBeVisible();
  failed = true;
  available = false;
  await page.locator("#headerVersion").click();
  await expect(page.locator("#versionNotice")).toContainText("检测失败了喵~");
  await expect(page.locator("#headerUpdate")).toBeVisible();
  for (const [code, message] of [
    ["rate_limited", "GitHub 限流了喵~"],
    ["timeout", "检测超时了喵~"],
  ]) {
    failureCode = code;
    await page.locator("#headerVersion").click();
    await expect(page.locator("#versionNotice")).toContainText(message);
    await expect(page.locator("#headerUpdate")).toBeVisible();
  }
  expect(calls).toBe(5);
  expect(await (await page.request.get("/api/state")).json()).toEqual(before);
});

test("mobile toolbar keeps select-all aligned with search and wraps selected actions", async ({
  page,
}, testInfo) => {
  await openWorkspace(page);
  for (const language of ["zh", "en"]) {
    await page.evaluate(
      (language) => window.M3UI18n.setLanguage(language),
      language,
    );
    for (const width of [320, 390, 430, 768]) {
      await page.setViewportSize({ width, height: 960 });
      const aligned = async () => {
        const check = await page.locator("#selectVisible").boundingBox();
        const search = await page.locator("#search").boundingBox();
        return (
          Math.abs(check.y + check.height / 2 - search.y - search.height / 2) <
          2
        );
      };
      await expect.poll(aligned).toBeTruthy();
      await page.locator("#search").fill("Sample");
      await expect.poll(aligned).toBeTruthy();
      for (const selector of ["#search", "#import", "#add"]) {
        const box = await page.locator(selector).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await page.locator("#search").fill("");
      await page.locator("#search").evaluate((input) => input.blur());
      if (width === 390 && language === "zh")
        await page.screenshot({
          path: testInfo.outputPath("mobile-toolbar.png"),
          animations: "disabled",
        });
      await page.locator(".channel-select").first().check();
      await expect(page.locator(".bulk-toolbar")).toHaveClass(/has-selection/);
      for (const selector of [
        "#batchEdit",
        "#batchDelete",
        "#checkSources",
        "#autoLogo",
      ]) {
        const box = await page.locator(selector).boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      if (width === 390 && language === "zh")
        await page.screenshot({
          path: testInfo.outputPath("mobile-selected.png"),
          animations: "disabled",
        });
      await page.locator("#clearSelection").click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
  }
});

test("export M3U downloads the entire draft without publishing", async ({ page }, testInfo) => {
  await openWorkspace(page);
  await page.locator(".channel").first().hover();
  await page.locator(".channel .actions button").first().click();
  await page.locator("#channelForm [name=name]").fill("Draft channel");
  await page.locator("#channelForm button.primary").click();
  await page.locator("#search").fill("Draft channel");
  await expect(page.locator(".channel")).toHaveCount(1);
  await page.locator("#listSettings").click();
  await page.screenshot({ path: testInfo.outputPath("export-m3u-preview.png"), animations: "disabled" });
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#exportListM3u").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Sample list.m3u");
  const m3u = require("node:fs").readFileSync(await download.path(), "utf8");
  expect(m3u.match(/#EXTINF/g)).toHaveLength(12);
  expect(m3u).toContain(",Draft channel");
  expect(m3u).toContain('tvg-id="demo.0"');
  expect((await (await page.request.get("/api/state")).json()).lists[0].channels[0].name).toBe("Sample 0");
  await expect(page.locator("#status")).toHaveAttribute("data-save-state", "dirty");
});

test("group context menu restores rename and duplicate; group and merged export preserve scopes", async ({ page }) => {
  await openWorkspace(page);
  await page.locator('#groups [data-group="News"] button').click({button:"right"});
  const menu = page.locator("#groupOptionsMenu");
  await expect(menu).toBeVisible();
  await expect(menu.locator("button")).toHaveCount(5);
  const groupDownload = page.waitForEvent("download");
  await menu.locator('[data-action="export"]').click();
  const group = await groupDownload;
  expect(group.suggestedFilename()).toBe("News.m3u");
  expect(require("node:fs").readFileSync(await group.path(), "utf8").match(/#EXTINF/g)).toHaveLength(6);
  await page.locator('#groups [data-group="News"] button').click({button:"right"});
  await menu.locator('[data-action="duplicate"]').click();
  await expect(page.locator("#interactionDialog")).toBeVisible();
  await page.locator("#interactionConfirm").click();
  await expect(page.locator(".channel")).toHaveCount(18);
  await page.locator("#settings").click();
  const mergedDownload = page.waitForEvent("download");
  await page.locator('.subscription-export[data-scope="merged"][data-format="m3u"]').click();
  const merged = await mergedDownload;
  expect(merged.suggestedFilename()).toBe("tv.m3u");
  expect(require("node:fs").readFileSync(await merged.path(), "utf8").match(/#EXTINF/g)).toHaveLength(18);
  expect((await (await page.request.get("/api/state")).json()).lists[0].channels).toHaveLength(12);
  await page.locator("#settingsDialog .close").click();
  await page.locator("#undo").click();
  await expect(page.locator(".channel")).toHaveCount(12);
});

test("restored group transfer and touch menu keep changes in draft", async ({ page }) => {
  await openWorkspace(page);
  const state = await (await page.request.get("/api/state")).json();
  state.lists.push({id:"two", name:"Target", groups:["News"], channels:[], enabled:false, epg:"", slug:""});
  expect((await page.request.put("/api/state",{headers,data:state})).ok()).toBeTruthy();
  await page.reload();
  await expect(page.locator(".channel")).toHaveCount(12);
  const news = page.locator('#groups [data-group="News"] button');
  await page.setViewportSize({width:390,height:960});
  await news.dispatchEvent("pointerdown",{pointerType:"touch",isPrimary:true,clientX:20,clientY:20});
  const menu=page.locator("#groupOptionsMenu");
  await expect(menu).toBeVisible();
  await news.dispatchEvent("pointerup",{pointerType:"touch",isPrimary:true,clientX:20,clientY:20});
  await expect(menu).toBeVisible();
  await menu.locator('[data-action="transfer"]').click();
  const transfer=page.locator("#groupTransferDialog");
  await expect(transfer).toBeVisible();
  await page.locator("#groupTransferMode").selectOption("move");
  await page.locator("#groupTransferTarget").selectOption("two");
  await page.locator("#groupTransferApply").click();
  await expect(transfer).toBeHidden();
  await expect(page.locator(".channel")).toHaveCount(6);
  await page.locator("#lists .nav-item > button").getByText("Target",{exact:true}).click();
  await expect(page.locator(".channel")).toHaveCount(6);
  const published=await (await page.request.get("/api/state")).json();
  expect(published.lists[0].channels).toHaveLength(12);
  expect(published.lists[1].channels).toHaveLength(0);
});

test("each subscription link has a copy then format-specific export button", async ({ page }, testInfo) => {
  await openWorkspace(page);
  await page.locator("#settings").click();
  const rows = page.locator("#links .subscription-row");
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) {
    await expect(row.locator("button")).toHaveCount(2);
    await expect(row.locator("button").last()).toHaveClass("subscription-export");
  }
  for (const [scope, format, filename] of [["merged","txt","tv.txt"],["one","txt","Sample list.txt"],["one","m3u","Sample list.m3u"]]) {
    const pending = page.waitForEvent("download");
    await page.locator(`.subscription-export[data-scope="${scope}"][data-format="${format}"]`).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(filename);
    const content = require("node:fs").readFileSync(await file.path(),"utf8");
    expect(content).toContain("Sample 0");
    if (format==="txt") expect(content).toContain("News,#genre#");
    else expect(content).toContain("#EXTM3U");
  }
  await page.screenshot({path:testInfo.outputPath("subscription-export-desktop.png"),animations:"disabled"});
  for(const size of [320,390]){
    await page.setViewportSize({width:size,height:960});
    for(const row of await rows.all()){
      const box=await row.boundingBox();
      const exportBox=await row.locator("button").last().boundingBox();
      expect(exportBox.x+exportBox.width).toBeLessThanOrEqual(box.x+box.width+1);
      expect(exportBox.x+exportBox.width).toBeLessThanOrEqual(size);
    }
  }
  await page.screenshot({path:testInfo.outputPath("subscription-export-mobile.png"),animations:"disabled"});
});
