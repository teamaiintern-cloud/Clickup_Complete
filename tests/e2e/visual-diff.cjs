'use strict';

// ClickUp 4.0 Phase 1 Visual Diff, Theme Parity & Inner-Toolbar Clipping Verification.
// Uses playwright-core + pixelmatch + pngjs against a running Next.js production server.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { PNG } = require('pngjs');
const pixelmatchModule = require('pixelmatch');
const pixelmatch =
  typeof pixelmatchModule === 'function' ? pixelmatchModule : pixelmatchModule.default;
const { loadEnvironment, connectFromEnvironment } = require('../../scripts/db');

const ROOT = path.resolve(__dirname, '../..');
const BASELINES_DIR = path.join(ROOT, 'tests', 'visual-baselines');
const CURRENT_DIR = path.join(ROOT, 'test-results', 'visual-diff', 'current');
const DIFF_DIR = path.join(ROOT, 'test-results', 'visual-diff', 'diff');
const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const UPDATE_BASELINES = process.env.UPDATE_VISUAL_BASELINES === '1';
const MAX_DIFF_RATIO = Number(process.env.VISUAL_MAX_DIFF_RATIO || '0.05');

const CHROME_PATH =
  process.env.CHROME_PATH ||
  [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find((candidate) => fs.existsSync(candidate)) ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '390x844', width: 390, height: 844 },
];

const THEMES = ['light', 'dark'];

let client = null;
const createdUserIds = [];

async function supabaseRequest(pathname, options = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  assert(url && apiKey, 'Supabase public environment variables are required.');
  const response = await fetch(`${url}${pathname}`, {
    method: options.method || 'GET',
    headers: {
      apikey: apiKey,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.prefer ? { Prefer: options.prefer } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw new Error(`Non-JSON response (${response.status}) from ${pathname}: ${text.slice(0, 120)}`);
    }
  }
  return { status: response.status, data };
}

async function createConfirmedUser() {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `vdiff_${suffix}@example.invalid`;
  const password = `Vdiff-${suffix}-Aa1!`;
  const signup = await supabaseRequest('/auth/v1/signup', {
    method: 'POST',
    body: { email, password, data: { full_name: 'Visual Diff QA' } },
  });
  assert(signup.status === 200 && signup.data?.user?.id, 'temporary visual-diff user signup failed');
  createdUserIds.push(signup.data.user.id);

  let token = signup.data.access_token;
  if (!token) {
    await client.query(
      `update auth.users
          set email_confirmed_at = coalesce(email_confirmed_at, now()),
              confirmed_at = coalesce(confirmed_at, now()),
              confirmation_token = ''
        where id = $1`,
      [signup.data.user.id]
    );
    const signIn = await supabaseRequest('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password },
    });
    assert(signIn.status === 200 && signIn.data?.access_token, 'temporary user sign-in failed');
    token = signIn.data.access_token;
  }
  return { email, password, token, id: signup.data.user.id };
}

async function bootstrapAndSeed(user) {
  const boot = await supabaseRequest('/rest/v1/rpc/bootstrap_current_user', {
    method: 'POST',
    token: user.token,
    body: {},
  });
  assert(boot.status === 200 && boot.data?.active_workspace?.id, 'bootstrap failed');
  const workspaceId = String(boot.data.active_workspace.id);
  const listId = String(boot.data.list?.id ?? '');
  assert(listId, 'bootstrap did not return a default list');

  const taskRes = await supabaseRequest('/rest/v1/tasks', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: user.id,
      task_name: 'Phase 1 Pixel Parity Check',
      status: 'in_progress',
      priority: 'high',
    },
  });
  assert(taskRes.status === 201 && taskRes.data?.[0]?.id, 'could not seed task');
  const taskId = String(taskRes.data[0].id);

  const docRes = await supabaseRequest('/rest/v1/docs', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: workspaceId,
      created_by: user.id,
      title: 'ClickUp 4.0 Design Spec',
      visibility: 'public',
    },
  });
  assert(docRes.status === 201 && docRes.data?.[0]?.id, 'could not seed doc');
  const docId = String(docRes.data[0].id);

  const boardRes = await supabaseRequest('/rest/v1/whiteboards', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: workspaceId,
      created_by: user.id,
      title: 'Architecture Canvas',
      visibility: 'public',
    },
  });
  assert(boardRes.status === 201 && boardRes.data?.[0]?.id, 'could not seed whiteboard');
  const boardId = String(boardRes.data[0].id);

  const dashRes = await supabaseRequest('/rest/v1/dashboards', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: workspaceId,
      created_by: user.id,
      title: 'Executive Overview',
      is_private: false,
    },
  });
  assert(dashRes.status === 201 && dashRes.data?.[0]?.id, 'could not seed dashboard');
  const dashboardId = String(dashRes.data[0].id);

  const chanRes = await supabaseRequest('/rest/v1/chat_channels', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: workspaceId,
      created_by: user.id,
      name: 'general',
      kind: 'public',
      visibility: 'public',
      topic: 'Converged ClickUp 4.0 chat',
    },
  });
  assert(
    chanRes.status === 201 && chanRes.data?.[0]?.id,
    `could not seed chat channel (${chanRes.status}: ${JSON.stringify(chanRes.data)})`
  );
  await supabaseRequest('/rest/v1/chat_members', {
    method: 'POST',
    token: user.token,
    body: { channel_id: chanRes.data[0].id, user_id: user.id },
  });

  await client.query(
    `insert into public.inbox_items (workspace_id, recipient_id, kind, title, task_id)
     values ($1, $2, 'mention', 'Phase 1 Visual QA Unread Item', $3)`,
    [workspaceId, user.id, taskId]
  );

  return { workspaceId, listId, taskId, docId, boardId, dashboardId };
}

function attachDiagnostics(page, diagnostics) {
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(`${page.url()} :: ${error.message}`);
  });
  page.on('requestfailed', (requestFailed) => {
    const failure = requestFailed.failure()?.errorText || 'unknown failure';
    if (failure === 'net::ERR_ABORTED') return;
    diagnostics.failedRequests.push(`${requestFailed.method()} ${requestFailed.url()} ${failure}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      diagnostics.httpErrors.push({ status: response.status(), url: response.url() });
    }
  });
}

function assertNoErrors(diagnostics, label) {
  const unexpectedHttp = diagnostics.httpErrors.filter(
    ({ status, url }) => !(status === 401 && url.includes('/auth/v1/user'))
  );
  const appConsole = diagnostics.consoleErrors.filter(
    (msg) => !msg.startsWith('Failed to load resource:')
  );
  assert.deepEqual(diagnostics.pageErrors, [], `${label}: page errors`);
  assert.deepEqual(appConsole, [], `${label}: console errors`);
  assert.deepEqual(unexpectedHttp, [], `${label}: unexpected HTTP errors`);
  assert.deepEqual(diagnostics.failedRequests, [], `${label}: failed requests`);
}

async function login(page, user) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login').waitFor({ state: 'visible', timeout: 30000 });
  await page.fill('#login', user.email);
  await page.fill('#password', user.password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/home$/, { timeout: 45000, waitUntil: 'commit' });
  await page.locator('[data-testid="topbar-nav"]').waitFor({ state: 'visible', timeout: 20000 });
}

async function assertNoLayoutOrToolbarClipping(page, routeName, viewport) {
  const report = await page.evaluate(
    ({ vw, vh, isWhiteboard }) => {
      const overflow = {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
      const clipped = [];
      const containerSelectors = [
        '[data-testid="topbar-nav"]',
        '[data-testid="app-rail"]',
        'header',
        '[data-testid="unified-view-bar"]',
        '[data-testid="view-toolbar"]',
        '[data-testid="wb-action-bar"]',
        '[data-testid="wb-tool-dock"]',
      ];
      for (const selector of containerSelectors) {
        const containers = Array.from(document.querySelectorAll(selector));
        for (const container of containers) {
          const cRect = container.getBoundingClientRect();
          if (cRect.width === 0 || cRect.height === 0) continue;
          const cStyle = window.getComputedStyle(container);
          if (cStyle.display === 'none' || cStyle.visibility === 'hidden') continue;
          if (cRect.right > vw + 1) {
            clipped.push(`${selector} container right=${Math.round(cRect.right)} > vw=${vw}`);
          }
          if (cRect.left < -1) {
            clipped.push(`${selector} container left=${Math.round(cRect.left)} < 0`);
          }
          if (isWhiteboard && selector === '[data-testid="wb-tool-dock"]' && vw >= 1024) {
            if (cRect.bottom > vh + 1) {
              clipped.push(`${selector} bottom=${Math.round(cRect.bottom)} > vh=${vh}`);
            }
          }
          // Skip child right-edge checks only for intentionally horizontally scrolling strips
          const scrollsX =
            cStyle.overflowX === 'auto' || cStyle.overflowX === 'scroll';
          if (scrollsX) continue;

          const controls = Array.from(
            container.querySelectorAll('button, a, input, select')
          );
          for (const el of controls) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
              continue;
            }
            if (rect.right > vw + 1) {
              const label =
                el.getAttribute('data-testid') ||
                el.getAttribute('aria-label') ||
                (el.textContent || '').trim().slice(0, 24) ||
                el.tagName;
              clipped.push(`${selector} > ${label} right=${Math.round(rect.right)} > vw=${vw}`);
            }
            if (rect.left < -1) {
              const label =
                el.getAttribute('data-testid') ||
                el.getAttribute('aria-label') ||
                (el.textContent || '').trim().slice(0, 24) ||
                el.tagName;
              clipped.push(`${selector} > ${label} left=${Math.round(rect.left)} < 0`);
            }
          }
        }
      }
      return { overflow, clipped };
    },
    { vw: viewport.width, vh: viewport.height, isWhiteboard: routeName === 'whiteboards' }
  );

  assert(
    report.overflow.scrollWidth <= report.overflow.innerWidth + 1,
    `${routeName} (${viewport.name}): horizontal overflow ${report.overflow.scrollWidth} > ${report.overflow.innerWidth}`
  );
  assert.deepEqual(
    report.clipped,
    [],
    `${routeName} (${viewport.name}): clipped inner-toolbar controls`
  );
}

function compareOrSaveScreenshot(fileKey, currentPath) {
  const baselinePath = path.join(BASELINES_DIR, `${fileKey}.png`);
  if (UPDATE_BASELINES || !fs.existsSync(baselinePath)) {
    fs.copyFileSync(currentPath, baselinePath);
    return { status: 'baseline-created', diffRatio: 0 };
  }

  const baselinePng = PNG.sync.read(fs.readFileSync(baselinePath));
  const currentPng = PNG.sync.read(fs.readFileSync(currentPath));
  assert.equal(
    currentPng.width,
    baselinePng.width,
    `${fileKey}: screenshot width mismatch (${currentPng.width} vs ${baselinePng.width})`
  );
  assert.equal(
    currentPng.height,
    baselinePng.height,
    `${fileKey}: screenshot height mismatch (${currentPng.height} vs ${baselinePng.height})`
  );

  const diffPng = new PNG({ width: baselinePng.width, height: baselinePng.height });
  const mismatchedPixels = pixelmatch(
    baselinePng.data,
    currentPng.data,
    diffPng.data,
    baselinePng.width,
    baselinePng.height,
    { threshold: 0.15 }
  );
  const totalPixels = baselinePng.width * baselinePng.height;
  const diffRatio = mismatchedPixels / totalPixels;

  if (diffRatio > MAX_DIFF_RATIO) {
    const diffPath = path.join(DIFF_DIR, `${fileKey}.png`);
    fs.writeFileSync(diffPath, PNG.sync.write(diffPng));
    assert.fail(
      `${fileKey}: visual diff ${(diffRatio * 100).toFixed(2)}% exceeds max ${(MAX_DIFF_RATIO * 100).toFixed(2)}% (diff written to ${diffPath})`
    );
  }
  return { status: 'matched', diffRatio };
}

async function runShellInteractionChecks(page) {
  // 1. Live Inbox unread badge on AppRail
  const badge = page.locator('[data-testid="rail-badge-inbox"]');
  await badge.waitFor({ state: 'visible', timeout: 15000 });
  const badgeText = (await badge.textContent())?.trim() || '';
  assert(badgeText.length > 0 && badgeText !== '0', `Expected unread Inbox badge >= 1, got "${badgeText}"`);

  // 2. Ctrl+\ toggles sidebar collapse + hovering AppRail opens hover-peek flyout
  const sidebarBefore = await page.locator('[data-testid="workspace-sidebar"]').boundingBox();
  assert(sidebarBefore && sidebarBefore.width >= 200, 'Desktop sidebar should be open initially');

  await page.keyboard.press('Control+Backslash');
  await page.locator('[data-testid="workspace-sidebar"]').waitFor({ state: 'hidden', timeout: 5000 });

  await page.locator('[data-testid="app-rail"]').hover();
  await page.locator('[data-testid="sidebar-hover-flyout"]').waitFor({ state: 'visible', timeout: 5000 });

  // Move mouse away and press Ctrl+\ again to reopen
  await page.mouse.move(720, 450);
  await page.keyboard.press('Control+Backslash');
  await page.locator('[data-testid="workspace-sidebar"]').waitFor({ state: 'visible', timeout: 5000 });
  const sidebarReopened = await page.locator('[data-testid="workspace-sidebar"]').boundingBox();
  assert(sidebarReopened && sidebarReopened.width >= 200, 'Desktop sidebar should reopen on second Ctrl+\\');

  // 3. Double-click resize handle resets width to 256px
  const handle = page.locator('[data-testid="sidebar-resize-handle"]');
  await handle.dblclick();
  await page.waitForTimeout(200);
  const resetBox = await page.locator('[data-testid="workspace-sidebar"]').boundingBox();
  assert(
    resetBox && Math.abs(resetBox.width - 256) <= 2,
    `Expected sidebar width reset to 256px, got ${resetBox?.width}`
  );

  // 4. Keyboard shortcuts modal via '?' + Escape close
  await page.keyboard.press('?');
  await page.getByRole('heading', { name: /Keyboard shortcuts/i }).waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: /Keyboard shortcuts/i }).waitFor({ state: 'hidden', timeout: 5000 });

  // 5. Command Center via Ctrl+K + Escape close
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="command-center-input"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="command-center-input"]').waitFor({ state: 'hidden', timeout: 5000 });

  // 6. Phase 5.5 AppRail horizontal overflow check + More Popover + Customize Modal
  const railOverflow = await page.evaluate(() => {
    const rail = document.querySelector('[data-testid="app-rail"]');
    if (!rail) return { ok: false, scrollWidth: 0, clientWidth: 0 };
    return {
      ok: rail.scrollWidth <= rail.clientWidth + 1,
      scrollWidth: rail.scrollWidth,
      clientWidth: rail.clientWidth,
    };
  });
  assert(
    railOverflow.ok,
    `AppRail horizontal overflow detected: scrollWidth=${railOverflow.scrollWidth} > clientWidth=${railOverflow.clientWidth}`
  );

  await page.locator('[data-testid="rail-more-btn"]').click();
  await page.locator('[data-testid="more-popover"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="more-customize-btn"]').click();
  await page.locator('[data-testid="customize-modal"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="customize-modal"]').waitFor({ state: 'hidden', timeout: 5000 });

  console.log('PASS shell interactions (Ctrl+\\, hover-peek flyout, resize reset, Inbox badge, Shortcuts ?, Command Center Ctrl+K, AppRail zero-overflow, More popover, Customize modal)');
}

async function cleanup() {
  if (!client || createdUserIds.length === 0) {
    if (client) await client.end().catch(() => {});
    return;
  }
  try {
    await client.query('delete from public.tasks where creator_id = any($1::uuid[])', [createdUserIds]);
    await client.query('delete from public.workspaces where created_by = any($1::uuid[])', [createdUserIds]);
    await client.query('delete from auth.users where id = any($1::uuid[])', [createdUserIds]);
    console.log('  temporary visual-diff users, workspaces, and tasks removed');
  } catch (err) {
    console.warn('WARN temporary visual-diff cleanup failed:', err && err.message ? err.message : err);
  }
  await client.end().catch(() => {});
}

(async () => {
  fs.mkdirSync(BASELINES_DIR, { recursive: true });
  fs.mkdirSync(CURRENT_DIR, { recursive: true });
  fs.mkdirSync(DIFF_DIR, { recursive: true });

  let browser = null;
  try {
    loadEnvironment();
    client = await connectFromEnvironment();
    assert(client, 'unable to connect to Postgres');

    const user = await createConfirmedUser();
    const ids = await bootstrapAndSeed(user);

    const routes = [
      { name: 'home', path: `/${ids.workspaceId}/home` },
      { name: 'my-tasks', path: `/${ids.workspaceId}/my-tasks` },
      { name: 'list', path: `/${ids.workspaceId}/l/${ids.listId}` },
      { name: 'task-detail', path: `/t/${ids.taskId}` },
      { name: 'whiteboards-hub', path: `/${ids.workspaceId}/whiteboards` },
      { name: 'whiteboards', path: `/${ids.workspaceId}/whiteboards/${ids.boardId}` },
      { name: 'docs', path: `/${ids.workspaceId}/docs/${ids.docId}` },
      { name: 'chat', path: `/${ids.workspaceId}/chat` },
      { name: 'inbox', path: `/${ids.workspaceId}/inbox` },
      { name: 'planner', path: `/${ids.workspaceId}/planner` },
      { name: 'dashboards-hub', path: `/${ids.workspaceId}/dashboards` },
      { name: 'dashboards', path: `/${ids.workspaceId}/dashboards/${ids.dashboardId}` },
      { name: 'timesheets', path: `/${ids.workspaceId}/timesheets` },
      { name: 'sprints', path: `/${ids.workspaceId}/sprints` },
      { name: 'goals', path: `/${ids.workspaceId}/goals` },
      { name: 'automations', path: `/${ids.workspaceId}/automations` },
      { name: 'ai', path: `/${ids.workspaceId}/ai` },
    ];

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--disable-quic'],
    });

    // Authenticate once in a base context and reuse storageState for every theme/viewport matrix
    const authContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const authPage = await authContext.newPage();
    const authDiag = { consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [] };
    attachDiagnostics(authPage, authDiag);
    await login(authPage, user);
    await runShellInteractionChecks(authPage);
    assertNoErrors(authDiag, 'auth + shell interactions');
    const storageState = await authContext.storageState();
    await authContext.close();

    let checkedCount = 0;
    for (const theme of THEMES) {
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
          storageState,
        });
        await context.addInitScript((mode) => {
          window.localStorage.setItem('cu_theme_mode', mode);
          window.localStorage.setItem('cu_sidebar_open', '1');
        }, theme);

        const page = await context.newPage();
        const diagnostics = {
          consoleErrors: [],
          pageErrors: [],
          failedRequests: [],
          httpErrors: [],
        };
        attachDiagnostics(page, diagnostics);

        for (const route of routes) {
          await page.goto(`${BASE_URL}${route.path}`, { waitUntil: 'domcontentloaded' });
          // Zero dark-mode flash check immediately after pre-hydration script runs
          const hasDarkClass = await page.evaluate(() =>
            document.documentElement.classList.contains('dark')
          );
          assert.equal(
            hasDarkClass,
            theme === 'dark',
            `${route.name} (${theme} ${viewport.name}): pre-hydration theme mismatch (hasDark=${hasDarkClass})`
          );

          await page.locator('[data-testid="topbar-nav"]').waitFor({ state: 'visible', timeout: 20000 });
          await page.waitForLoadState('networkidle').catch(() => {});
          await page.waitForTimeout(350);

          await assertNoLayoutOrToolbarClipping(page, route.name, viewport);

          const fileKey = `${route.name}-${theme}-${viewport.name}`;
          const currentPath = path.join(CURRENT_DIR, `${fileKey}.png`);
          await page.screenshot({ path: currentPath, fullPage: false });
          const cmp = compareOrSaveScreenshot(fileKey, currentPath);
          checkedCount += 1;
          console.log(
            `PASS ${fileKey} (${cmp.status}, diff=${(cmp.diffRatio * 100).toFixed(2)}%)`
          );
          await page.waitForTimeout(1200);
        }

        assertNoErrors(diagnostics, `${theme} ${viewport.name}`);
        await context.close();
        await new Promise((resolve) => setTimeout(resolve, 4000));
      }
    }

    console.log(`All ${checkedCount} visual-diff & inner-toolbar clipping checks passed.`);
  } catch (error) {
    console.error(
      `Visual-diff failed: ${error && error.message ? error.message : 'unknown error'}`
    );
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    await cleanup();
  }
})();
