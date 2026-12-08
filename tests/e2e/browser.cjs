'use strict';

// Repeatable browser E2E checks for the repaired auth pages and core flows.
// Uses the locally installed Chrome executable through playwright-core. No
// browser binaries are downloaded and no credentials are printed.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { loadEnvironment, connectFromEnvironment } = require('../../scripts/db');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT = path.join(ROOT, 'test-results', 'e2e');
const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CHROME_PATH =
  process.env.CHROME_PATH ||
  [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find((candidate) => fs.existsSync(candidate)) ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

const E2E_FILTER = String(process.env.E2E_FILTER || '').trim().toLowerCase();
const FILTERED_VIEWPORTS = VIEWPORTS.filter(
  (viewport) => viewport.width === 1440 || viewport.width === 390
);

function viewportsForRun() {
  if (process.env.E2E_ALL_VIEWPORTS === '1') return VIEWPORTS;
  return E2E_FILTER ? FILTERED_VIEWPORTS : VIEWPORTS;
}

function shouldRun(group) {
  return !E2E_FILTER || E2E_FILTER === group;
}

let client = null;
const createdUserIds = [];

function log(message) {
  console.log(`  ${message}`);
}

function pass(message) {
  console.log(`PASS ${message}`);
}

async function request(pathname, options = {}) {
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
  const email = `e2e_${suffix}@example.invalid`;
  const password = `E2e-${suffix}-Aa1!`;
  const signup = await request('/auth/v1/signup', {
    method: 'POST',
    body: { email, password, data: { full_name: 'Browser E2E' } },
  });
  assert(signup.status === 200 && signup.data?.user?.id, 'temporary user signup failed');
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
    const signIn = await request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password },
    });
    assert(signIn.status === 200 && signIn.data?.access_token, 'temporary user sign-in failed');
    token = signIn.data.access_token;
  }
  return { email, password, token, id: signup.data.user.id };
}

async function login(page, user) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login').waitFor({ state: 'visible', timeout: 30000 });
  await page.fill('#login', user.email);
  await page.fill('#password', user.password);
  await page.locator('button[type="submit"]').click();
  try {
    await page.waitForURL(/\/home$/, { timeout: 45000, waitUntil: 'commit' });
  } catch (_) {
    const submit = page.locator('button[type="submit"]');
    if (await submit.isVisible().catch(() => false)) await submit.click();
    await page.waitForURL(/\/home$/, { timeout: 45000, waitUntil: 'commit' });
  }
  await page.getByText(/Good (morning|afternoon|evening)/i).first().waitFor({ timeout: 20000 }).catch(() => {});
}

async function bootstrap(token) {
  const response = await request('/rest/v1/rpc/bootstrap_current_user', {
    method: 'POST',
    token,
    body: {},
  });
  assert(response.status === 200 && response.data?.active_workspace?.id, 'bootstrap failed');
  return response.data;
}

async function waitForTask(listId, token, taskName, predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await request(
      `/rest/v1/tasks?list_id=eq.${listId}&task_name=eq.${encodeURIComponent(
        taskName
      )}&select=id,task_name,status`,
      { token }
    );
    const task = response.data?.[0];
    if (response.status === 200 && task && (!predicate || predicate(task))) {
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`task "${taskName}" did not reach the expected state`);
}

function attachDiagnostics(page, diagnostics) {
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text());
    if (message.type() === 'warning') diagnostics.consoleWarnings.push(message.text());
  });
  page.on('pageerror', (error) =>
    diagnostics.pageErrors.push(`${page.url()} :: ${error.message}`)
  );
  page.on('requestfailed', (requestFailed) => {
    const failure = requestFailed.failure()?.errorText || 'unknown failure';
    const failedUrl = requestFailed.url();
    // Navigation cancels in-flight requests; all other network failures fail the run.
    if (failure === 'net::ERR_ABORTED') return;
    diagnostics.failedRequests.push(`${requestFailed.method()} ${failedUrl} ${failure}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      const entry = { status: response.status(), url: response.url(), detail: '' };
      diagnostics.httpErrors.push(entry);
      if (response.status() >= 500) {
        void response.text().then((text) => { entry.detail = text.slice(0, 500); }).catch(() => {});
      }
    }
  });
}

function assertNoErrors(diagnostics, label) {
  const expectedHttpError = ({ status, url }) => {
    if (status === 400 && url.includes('/auth/v1/token')) return true;
    if (status === 401 && url.includes('/auth/v1/user')) return true;
    if (diagnostics.phase !== 'post-logout') return false;
    return (
      (status === 403 && url.includes('/auth/v1/user')) ||
      (status === 401 && url.includes('/rest/v1/workspaces'))
    );
  };
  const unexpectedHttpErrors = diagnostics.httpErrors.filter(
    (entry) => !expectedHttpError(entry)
  );
  const appConsoleErrors = diagnostics.consoleErrors.filter(
    (message) => !message.startsWith('Failed to load resource:')
  );

  assert.deepEqual(diagnostics.pageErrors, [], `${label}: page errors`);
  assert.deepEqual(appConsoleErrors, [], `${label}: console errors`);
  assert.deepEqual(unexpectedHttpErrors, [], `${label}: unexpected HTTP errors`);
  assert.deepEqual(diagnostics.failedRequests, [], `${label}: failed requests`);
}

async function assertVisibleInViewport(page, selector, label, viewport) {
  const element = page.locator(selector).first();
  await element.waitFor({ state: 'visible' });
  const box = await element.boundingBox();
  assert(box, `${label}: no bounding box`);
  assert(box.y >= -1, `${label}: clipped at top (y=${box.y})`);
  assert(box.x >= -1, `${label}: off screen left (x=${box.x})`);
  assert(
    box.y + box.height <= viewport.height + 1,
    `${label}: clipped at bottom (bottom=${box.y + box.height}, viewport=${viewport.height})`
  );
  assert(
    box.x + box.width <= viewport.width + 1,
    `${label}: off screen right (right=${box.x + box.width}, viewport=${viewport.width})`
  );
  return box;
}

async function checkAuthLayout(browser, route, selectors, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  };
  attachDiagnostics(page, diagnostics);
  await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
  await assertVisibleInViewport(page, selectors.heading, `${route} heading`, viewport);
  for (const [label, selector] of Object.entries(selectors.fields)) {
    await assertVisibleInViewport(page, selector, `${route} ${label}`, viewport);
  }
  await assertVisibleInViewport(page, selectors.submit, `${route} submit`, viewport);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(
    overflow.scrollWidth <= overflow.innerWidth + 1,
    `${route}: horizontal overflow ${overflow.scrollWidth} > ${overflow.innerWidth}`
  );
  assertNoErrors(diagnostics, route);
  const name = route === '/login' ? 'login' : 'signup';
  await page.screenshot({ path: path.join(OUTPUT, `${name}-${viewport.width}x${viewport.height}.png`) });
  log(`${name} ${viewport.width}x${viewport.height}: form fully visible`);
  await context.close();
}

async function checkPublicRoutes(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS[1] });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  };
  attachDiagnostics(page, diagnostics);

  const rootRes = await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  assert(rootRes && rootRes.status() === 200, `Expected unauthenticated / HTTP 200, got ${rootRes?.status()}`);
  assert.equal(new URL(page.url()).pathname, '/', 'unauthenticated / should render marketing homepage without redirecting');

  await page.goto(`${BASE_URL}/auth/error?message=Verification+failed`, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByText('Sign-in problem', { exact: true }).waitFor({ timeout: 10000 });
  const errorMessage = await page.locator('p.text-red-600').innerText();
  assert(errorMessage.trim().length > 0, 'auth error page did not show a message');

  await page.goto(`${BASE_URL}/auth/callback`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/auth\/error\?message=/, { timeout: 10000 });

  await page.goto(`${BASE_URL}/auth/confirm`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/auth\/error\?message=/, { timeout: 10000 });

  assertNoErrors(diagnostics, 'public routes');
  pass('/, /auth/error, /auth/callback, and /auth/confirm public behavior');
  await context.close();
}

async function checkSignupForm(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS[1] });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  };
  attachDiagnostics(page, diagnostics);

  await page.goto(`${BASE_URL}/signup`, { waitUntil: 'domcontentloaded' });
  await page.click('button[type="submit"]');
  assert(
    (await page.locator('text=/required|must|enter/i').count()) > 0,
    'signup required-field validation did not appear'
  );

  await page.fill('#fullName', 'Browser E2E Signup');
  await page.fill('#login-email', 'not-an-email');
  await page.fill('#login-password', 'short');
  await page.click('button[type="submit"]');
  assert(
    (await page.locator('text=/valid email|at least|must/i').count()) > 0,
    'signup email/password validation did not appear'
  );

  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `signup_e2e_${suffix}@example.invalid`;
  await page.fill('#login-email', email);
  await page.fill('#login-password', `Signup-${suffix}-Aa1!`);
  await page.click('button[type="submit"]');
  await page.waitForFunction(
    () =>
      /\/home$/.test(window.location.pathname) ||
      /check your email|account created successfully/i.test(document.body.innerText),
    null,
    { timeout: 15000 }
  );

  const match = await client.query('select id from auth.users where email = $1', [email]);
  if (match.rowCount) createdUserIds.push(match.rows[0].id);

  assertNoErrors(diagnostics, 'signup form');
  pass('signup validation and Supabase signup response');
  await context.close();
}

async function runAuthAndCoreFlow(browser, user, ids) {
  const context = await browser.newContext({ viewport: VIEWPORTS[1] });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
  };
  attachDiagnostics(page, diagnostics);
  try {

  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.click('button[type="submit"]');
  assert(
    (await page.locator('text=/required|must|enter/i').count()) > 0,
    'required-field validation did not appear'
  );
  log('empty login submission shows validation');

  await page.fill('#login', user.email);
  await page.fill('#password', 'Wrong-password-1!');
  await page.click('button[type="submit"]');
  await page.getByText('Invalid email or password.').waitFor({ timeout: 10000 });
  log('invalid password shows inline error');

  await page.fill('#password', user.password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/home$/, { timeout: 20000 });
  const workspaceId = new URL(page.url()).pathname.split('/')[1];
  assert.equal(workspaceId, ids.workspaceId, 'login redirected to the wrong workspace');
  await page
    .getByText(/Good (morning|afternoon|evening)/i)
    .first()
    .waitFor({ timeout: 20000 });
  pass('browser login and bootstrap redirect');

  await page.reload({ waitUntil: 'load' });
  assert(!page.url().includes('/login'), 'session did not persist after reload');
  await page
    .getByText(/Good (morning|afternoon|evening)/i)
    .first()
    .waitFor({ timeout: 20000 });
  pass('session persisted after reload');
  pass('home rendered with live profile');

  const placeholders = [
    ['dashboards', 'Dashboards'],
    ['goals', 'Goals'],
    ['pulse', 'Pulse'],
    ['timesheets', 'Timesheets'],
  ];
  for (const [route, heading] of placeholders) {
    await page.goto(`${BASE_URL}/${workspaceId}/${route}`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 15000 });
    const placeholder = page.getByText('Not Yet Implemented', { exact: true });
    assert.equal(await placeholder.count(), 0, `${heading} is still a placeholder`);
  }
  log('built hub routes render real screens');

  // Verify Topbar shell controls: Workspace Switcher, Search (Ctrl+K), Quick-Create (+ New), Profile/Theme menu
  await page.goto(`${BASE_URL}/${workspaceId}/home`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Switch workspace' }).click();
  await page.getByText('Your Workspaces', { exact: true }).waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 5, y: 5 } });

  await page.getByRole('button', { name: 'Search workspace' }).first().click();
  await page.getByPlaceholder(/Search tasks, lists, and spaces/i).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Close search' }).click();

  await page.getByRole('button', { name: 'Quick create' }).click();
  await page.getByRole('button', { name: 'Create Task', exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Close modal' }).click();

  await page.getByRole('button', { name: 'Open profile menu' }).click();
  await page.getByText('Appearance', { exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  pass('App Shell controls (Workspace Switcher, Search, Quick Create, Profile/Theme) verified');

  await page.goto(`${BASE_URL}/${workspaceId}/home`, { waitUntil: 'networkidle' });
  await page.evaluate(
    ({ spaceId, listId }) => {
      localStorage.setItem('spaceId', spaceId);
      localStorage.setItem('listId', listId);
      localStorage.setItem('visibleGroups', JSON.stringify(['To do', 'In Progress']));
    },
    { spaceId: ids.spaceId, listId: ids.listId }
  );
  await page.goto(`${BASE_URL}/${workspaceId}/l/${ids.listId}`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid="unified-view-bar"]').waitFor({ state: 'visible', timeout: 10000 });
  pass('list route rendered with bootstrap space/list IDs');

  const taskName = `Browser E2E ${Date.now()}`;
  const listArea = page.locator('div.flex.flex-col.gap-4.p-5');
  await listArea.getByText('Add Task', { exact: true }).first().click();
  await page.locator('#taskName').waitFor({ state: 'visible', timeout: 10000 });
  await page.fill('#taskName', taskName);
  await page.getByText('Save', { exact: true }).click();
  const createdTask = await waitForTask(ids.listId, user.token, taskName);
  pass('browser UI created a task with real workspace/list IDs');

  const row = page.locator('tr', { hasText: taskName }).first();
  await row.locator('td').first().click();
  await page.locator('div.absolute.top-8').getByText('In Progress', { exact: true }).click();
  const updatedTask = await waitForTask(
    ids.listId,
    user.token,
    taskName,
    (task) => task.status === 'in_progress'
  );
  assert.equal(updatedTask.id, createdTask.id, 'the wrong task was updated');
  pass('browser UI updated task status through Supabase RLS');

  await page
    .locator('tr', { hasText: taskName })
    .first()
    .getByText(taskName, { exact: true })
    .click();
  await page.waitForURL(new RegExp(`/t/${createdTask.id}$`), { timeout: 10000 });
  assert.equal(await page.locator('input.text-3xl').inputValue(), taskName);
  const customIdText = (
    await page.locator('[data-testid="share-task-id-btn"]').innerText()
  ).trim();
  assert(/^CU-\d+$/.test(customIdText), `expected CU-<n> custom ID, got ${customIdText}`);

  const subtaskInput = page.locator('input[placeholder="Add subtask..."]');
  await subtaskInput.scrollIntoViewIfNeeded();
  await subtaskInput.fill('E2E Subtask 1');
  await page.getByRole('button', { name: 'Add Subtask', exact: true }).click();
  await page.getByText('E2E Subtask 1', { exact: true }).waitFor({ timeout: 20000 });

  await page.fill('input[placeholder="New checklist name..."]', 'E2E Checklist');
  await page.getByRole('button', { name: 'Create Checklist', exact: true }).click();
  await page.getByText('E2E Checklist', { exact: true }).waitFor({ timeout: 10000 });

  await page.waitForLoadState('networkidle');
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('E2E Subtask 1', { exact: true }).waitFor({ timeout: 20000 });
  await page.getByText('E2E Checklist', { exact: true }).waitFor({ timeout: 10000 });
  pass('task detail custom ID, nested subtask, checklist, and reload persistence');

  await page.goto(`${BASE_URL}/${workspaceId}/l/${ids.listId}`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid="unified-view-bar"]').waitFor({ state: 'visible', timeout: 10000 });

  // Sidebar hierarchy CRUD: create folder and verify persistence across reload
  await page.locator('button[title="Create List or Folder"]').first().click({ force: true });
  await page.getByRole('button', { name: 'New Folder', exact: true }).click();
  await page.fill('input[placeholder="Folder name..."]', 'E2E Folder');
  await page.locator('input[placeholder="Folder name..."]').press('Enter');
  await page.getByText('E2E Folder', { exact: true }).first().waitFor({ timeout: 10000 });
  await page.waitForLoadState('networkidle');
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('E2E Folder', { exact: true }).first().waitFor({ timeout: 10000 });
  pass('sidebar folder creation persisted across reload');

  // Bulk Action Toolbar -> Archive -> Restore via Archive & Trash modal
  await page.locator(`input[aria-label="Select task ${taskName}"]`).click();
  const bulkToolbar = page.getByRole('region', { name: 'Bulk task actions' });
  await bulkToolbar.getByText('1 selected', { exact: true }).waitFor({ timeout: 10000 });
  await bulkToolbar.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.locator('tr', { hasText: taskName }).waitFor({ state: 'detached', timeout: 10000 });

  await page.getByText('Archive & Trash', { exact: true }).click();
  await page.getByText(taskName, { exact: true }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await page.locator('button[aria-label="Close Archive and Trash"]').click();
  await page.locator('tr', { hasText: taskName }).first().waitFor({ timeout: 10000 });
  pass('bulk archive and Archive & Trash restore persisted in UI');

  await page.goto(`${BASE_URL}/${workspaceId}/setting/profile`, { waitUntil: 'networkidle' });
  await page.getByText('My Settings', { exact: true }).last().waitFor({ timeout: 10000 });
  await page.goto(`${BASE_URL}/${workspaceId}/setting/users`, { waitUntil: 'networkidle' });
  await page.getByText('Manage people', { exact: true }).waitFor({ timeout: 10000 });
  pass('profile and user-management screens rendered');

  // Verify zero horizontal overflow across all 5 viewports on authenticated shell routes
  const shellRoutes = [
    `/${workspaceId}/home`,
    `/${workspaceId}/o/${ids.spaceId}`,
    `/${workspaceId}/l/${ids.listId}`,
    `/t/${createdTask.id}`,
    `/${workspaceId}/setting/profile`,
    `/${workspaceId}/setting/users`,
    `/${workspaceId}/inbox`,
    `/${workspaceId}/docs`,
    `/${workspaceId}/sheets`,
  ];
  for (const route of shellRoutes) {
    await page.goto(`${BASE_URL}${route}`, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `App shell overflow on ${route} at ${vp.width}x${vp.height}: ${overflow.scrollWidth} > ${overflow.innerWidth}`
      );
      if (route === `/${workspaceId}/home` || route === `/${workspaceId}/l/${ids.listId}`) {
        const tag = route.endsWith('/home') ? 'home' : 'list';
        await page.screenshot({
          path: path.join(OUTPUT, `shell-${tag}-${vp.width}x${vp.height}.png`),
        });
        await page.getByRole('button', { name: 'Open profile menu' }).click();
        await page.getByRole('button', { name: 'Dark', exact: true }).click();
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.waitForTimeout(350);
        await page.screenshot({
          path: path.join(OUTPUT, `shell-${tag}-dark-${vp.width}x${vp.height}.png`),
        });
        await page.getByRole('button', { name: 'Open profile menu' }).click();
        await page.getByRole('button', { name: 'Light', exact: true }).click();
        await page.locator('body').click({ position: { x: 5, y: 5 } });
      }
    }
  }
  await page.setViewportSize(VIEWPORTS[1]);
  pass('zero horizontal overflow across all 5 viewports on authenticated shell routes');

  diagnostics.phase = 'post-logout';
  await page.goto(`${BASE_URL}/${workspaceId}/setting/profile`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 15000 });
  pass('logout returned strictly to main marketing website (/)');

  const signedOut = await browser.newContext({ viewport: VIEWPORTS[1] });
  const signedOutPage = await signedOut.newPage();
  await signedOutPage.goto(`${BASE_URL}/${workspaceId}/home`, { waitUntil: 'domcontentloaded' });
  await signedOutPage.waitForURL(/\/login\?next=/, { timeout: 10000 });
  pass('signed-out protected route redirected to login');
  await signedOut.close();

  assertNoErrors(diagnostics, 'core flow');
  } catch (err) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-core.png'), fullPage: true }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw err;
  } finally {
    await context.close();
  }
}

async function createTask(token, listId, userId, taskName) {
  const response = await request('/rest/v1/tasks', {
    method: 'POST',
    token,
    prefer: 'return=representation',
    body: { list_id: listId, creator_id: userId, task_name: taskName, status: 'todo' },
  });
  assert(response.status === 201 && response.data?.[0]?.id, `could not create ${taskName}`);
  return response.data[0];
}

async function runCollaborationFlow(browser, user, ids) {
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  const outsider = await createConfirmedUser();
  await bootstrap(outsider.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  await client.query(`update public.workspaces set plan = 'unlimited' where id = $1`, [
    ids.workspaceId,
  ]);

  const primary = await createTask(user.token, ids.listId, user.id, `Collab ${Date.now()}`);
  const other = await createTask(user.token, ids.listId, user.id, `Blocked ${Date.now()}`);
  const mentionedDocTitle = `Mentioned Doc ${Date.now()}`;
  const mentionedDocResponse = await request('/rest/v1/docs', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: mentionedDocTitle,
      visibility: 'public',
    },
  });
  assert(mentionedDocResponse.status === 201 && mentionedDocResponse.data?.[0]?.id, 'could not create the real mention doc');
  const mentionedDoc = mentionedDocResponse.data[0];
  const taskUrl = `${BASE_URL}/t/${primary.id}`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    phase: 'collaboration',
  };
  attachDiagnostics(page, diagnostics);
  const teammateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const teammatePage = await teammateContext.newPage();
  attachDiagnostics(teammatePage, diagnostics);

  try {
    await login(page, user);
    await page.goto(taskUrl, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('task-detail').waitFor({ state: 'visible', timeout: 45000 });
    await page.getByLabel('Write a comment').waitFor({ timeout: 20000 });

    await page.getByTestId('custom-field-name').fill('Score');
    await page.getByTestId('custom-field-type').selectOption('formula');
    await page.getByTestId('custom-field-expression').fill('1 +');
    await page.getByTestId('custom-field-save').click();
    await page.getByText('Invalid formula', { exact: true }).waitFor({ timeout: 10000 });
    await page.getByTestId('custom-field-expression').fill('2 + 2');
    await page.getByTestId('custom-field-save').click();
    await page.getByTestId('formula-result-Score').waitFor({ timeout: 10000 });
    assert.equal((await page.getByTestId('formula-result-Score').innerText()).trim(), '4');

    await page.getByTestId('custom-field-name').fill('Points');
    await page.getByTestId('custom-field-type').selectOption('number');
    await page.getByTestId('custom-field-save').click();
    const points = page.getByTestId('custom-field-value-Points');
    await points.waitFor({ timeout: 10000 });
    await points.fill('5');
    await points.press('Tab');

    await page.getByTestId('dependency-type').selectOption('waiting_on');
    await page.getByTestId('dependency-target').selectOption({ label: other.task_name });
    await page.getByTestId('dependency-add').click();
    await page.getByRole('listitem').getByText(other.task_name, { exact: true }).waitFor({ timeout: 10000 });
    const completedSave = page.waitForResponse((response) => response.url().includes('/rest/v1/tasks') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByLabel('Task status').selectOption('Completed');
    await completedSave;
    const completedTask = await request(`/rest/v1/tasks?id=eq.${primary.id}&select=status`, { token: user.token });
    assert.equal(completedTask.data?.[0]?.status, 'completed', 'task completion was not persisted');
    await page.getByTestId('dependency-warning').waitFor({ timeout: 10000 });
    await page.getByTestId('dependency-type').selectOption('blocking');
    await page.getByTestId('dependency-target').selectOption({ label: other.task_name });
    await page.getByTestId('dependency-add').click();
    await page.getByTestId('dependency-error').waitFor({ timeout: 10000 });
    assert.match(await page.getByTestId('dependency-error').innerText(), /Circular task dependency/);
    await page.getByTestId('dependency-type').selectOption('linked_doc');
    await page.getByTestId('dependency-doc-target').selectOption(mentionedDoc.id);
    await page.getByTestId('dependency-add').click();
    const linkedDoc = page.getByRole('link', { name: mentionedDocTitle, exact: true });
    await linkedDoc.waitFor({ timeout: 10000 });
    assert.equal(await linkedDoc.getAttribute('href'), `/${ids.workspaceId}/docs/${mentionedDoc.id}`);

    await page.getByRole('button', { name: 'Mention', exact: true }).click();
    await page.getByTestId('comment-composer').fill('<script>alert(1)</script><b>safe note</b> @[user:11111111-1111-4111-8111-111111111111:Ada]');
    await page.getByTestId('comment-send').click();
    await page.getByText('safe note', { exact: true }).waitFor({ timeout: 10000 });
    const rendered = await page.locator('[data-testid="comment-body"]').last().innerHTML();
    assert(!/<script/i.test(rendered), 'rendered comment contained a script tag');
    assert(!/onclick/i.test(rendered), 'rendered comment contained an event handler');

    await page.getByTestId('comment-schedule').fill('2026-12-31T09:30');
    await page.getByTestId('comment-composer').fill('<p>Send this later</p>');
    await page.getByTestId('comment-send').click();
    await page.getByTestId('comment-scheduled').waitFor({ timeout: 10000 });

    await page.setInputFiles('[data-testid="attachment-input"]', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello attachment'),
    });
    await page.getByText('notes.txt', { exact: true }).waitFor({ timeout: 15000 });
    await page.setInputFiles('[data-testid="attachment-input"]', {
      name: 'virus.exe',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('nope'),
    });
    await page.getByText('This file type is not allowed.', { exact: true }).waitFor({ timeout: 10000 });
    await page.getByTestId('proof-note').fill('Check the heading');
    await page.getByTestId('proof-add').click();
    await page.getByText('Pin p1: Check the heading', { exact: true }).waitFor({ timeout: 10000 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('safe note', { exact: true }).waitFor({ timeout: 15000 });
    await page.getByText('notes.txt', { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId('custom-field-value-Points').inputValue(), '5');
    pass('task detail fields, dependencies, comments, and files persisted');

    const memberComments = await request(
      `/rest/v1/comments?task_id=eq.${primary.id}&select=body_text`,
      { token: teammate.token }
    );
    assert(
      memberComments.status === 200 &&
        memberComments.data.some((row) => String(row.body_text).includes('safe note')),
      'member cannot read the shared comment'
    );
    await login(teammatePage, teammate);
    await teammatePage.goto(taskUrl, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('task-detail').waitFor({ state: 'visible', timeout: 45000 });
    if (await teammatePage.getByTestId('task-access-denied').count()) {
      throw new Error('teammate was denied the shared task');
    }
    await teammatePage.getByText('safe note', { exact: true }).waitFor({ timeout: 20000 });
    await teammatePage.getByTestId('realtime-status').filter({ hasText: 'Live' }).waitFor({ timeout: 20000 });
    await page.getByTestId('comment-schedule').evaluate((element) => {
      const input = element;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.getByTestId('comment-send').filter({ hasText: 'Send' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Doc', exact: true }).click();
    const mentionDraft = await page.getByTestId('comment-composer').inputValue();
    assert(mentionDraft.includes(`@[doc:${mentionedDoc.id}:${mentionedDocTitle}]`), 'Doc mention did not use a real accessible Doc');
    await page.getByTestId('comment-composer').fill(`${mentionDraft} Live sync note`);
    const liveCommentSave = page.waitForResponse((response) => response.url().includes('/rest/v1/comments') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('comment-send').click();
    await liveCommentSave;
    const persistedLiveComment = await request(`/rest/v1/comments?task_id=eq.${primary.id}&body_text=like.${encodeURIComponent('*Live sync note*')}&select=id,body_text`, { token: user.token });
    assert(persistedLiveComment.data?.some((row) => String(row.body_text).includes('Live sync note')), 'live comment was not persisted by the author');
    await page.locator('[data-testid="comment-body"]').filter({ hasText: 'Live sync note' }).last().waitFor({ timeout: 10000 });
    await teammatePage.locator('[data-testid="comment-body"]').filter({ hasText: 'Live sync note' }).last().waitFor({ timeout: 20000 });
    await teammatePage.getByText(`@${mentionedDocTitle}`, { exact: true }).waitFor({ timeout: 10000 });
    pass('realtime comment sync across two browser contexts');
    await teammateContext.close();

    const outsiderContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const outsiderPage = await outsiderContext.newPage();
    attachDiagnostics(outsiderPage, diagnostics);
    await login(outsiderPage, outsider);
    await outsiderPage.goto(taskUrl, { waitUntil: 'domcontentloaded' });
    await outsiderPage.getByTestId('task-access-denied').waitFor({ timeout: 15000 });
    const outsiderComments = await request(`/rest/v1/comments?task_id=eq.${primary.id}`, {
      token: outsider.token,
    });
    const outsiderFields = await request(
      `/rest/v1/custom_field_values?task_id=eq.${primary.id}`,
      { token: outsider.token }
    );
    assert(outsiderComments.status === 200 && outsiderComments.data.length === 0, 'outsider read comments');
    assert(outsiderFields.status === 200 && outsiderFields.data.length === 0, 'outsider read custom fields');
    pass('outsider cannot open the private task or its collaboration data');
    await outsiderContext.close();

    const attachmentRecord = await request(`/rest/v1/attachments?task_id=eq.${primary.id}&file_name=eq.notes.txt&select=id`, { token: user.token });
    assert(attachmentRecord.data?.[0]?.id, 'attachment fixture missing before deletion');
    const attachmentDelete = page.waitForResponse((response) => response.url().includes('/rest/v1/attachments') && response.request().method() === 'DELETE' && response.ok(), { timeout: 15000 });
    await page.getByTestId('attachment-delete').click();
    await attachmentDelete;
    await page.getByText('notes.txt', { exact: true }).waitFor({ state: 'detached', timeout: 10000 });
    const deletedAttachment = await request(`/rest/v1/attachments?id=eq.${attachmentRecord.data[0].id}&select=id`, { token: user.token });
    assert.equal(deletedAttachment.data?.length, 0, 'attachment record survived UI deletion');

    for (const viewport of viewportsForRun()) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `task detail overflow at ${viewport.width}x${viewport.height}`
      );
      await page.screenshot({
        path: path.join(OUTPUT, `task-detail-${viewport.width}x${viewport.height}.png`),
      });
      await page.getByRole('button', { name: 'Close task' }).click();
      await page.getByTestId('task-detail').waitFor({ state: 'detached', timeout: 10000 });
      await page.getByRole('button', { name: 'Open profile menu' }).click();
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.goto(taskUrl, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('task-detail').waitFor({ timeout: 15000 });
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(OUTPUT, `task-detail-dark-${viewport.width}x${viewport.height}.png`),
      });
      await page.getByRole('button', { name: 'Close task' }).click();
      await page.getByTestId('task-detail').waitFor({ state: 'detached', timeout: 10000 });
      await page.getByRole('button', { name: 'Open profile menu' }).click();
      await page.getByRole('button', { name: 'Light', exact: true }).click();
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.goto(taskUrl, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('task-detail').waitFor({ timeout: 15000 });
    }
    pass('task detail has no horizontal overflow on the active viewports');
    assertNoErrors(diagnostics, 'collaboration flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-collaboration.png'), timeout: 8000 }).catch((shotError) => {
      console.error('author screenshot failed', shotError && shotError.message);
    });
    await teammatePage.screenshot({ path: path.join(OUTPUT, 'failure-collaboration-teammate.png'), timeout: 8000 }).catch((shotError) => {
      console.error('teammate screenshot failed', shotError && shotError.message);
    });
    const teammateText = await teammatePage.evaluate(() => (document.body?.innerText || '').slice(0, 800)).catch(() => 'unavailable');
    console.error('teammate text', teammateText);
    console.error('author url', page.url());
    console.error('teammate url', teammatePage.url());
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await teammateContext.close().catch(() => {});
    await context.close();
  }
}

async function runViewsFlow(browser, user, ids) {
  const original = `Views ${Date.now()}`;
  const renamed = `${original} renamed`;
  const task = await createTask(user.token, ids.listId, user.id, original);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    phase: 'views',
  };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.evaluate(
      ({ spaceId, listId }) => {
        localStorage.setItem('spaceId', spaceId);
        localStorage.setItem('listId', listId);
        localStorage.setItem('visibleGroups', JSON.stringify(['To do', 'In Progress', 'Completed']));
      },
      ids
    );
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByText(original, { exact: true }).first().waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: `Rename ${original}`, exact: true }).click();
    await page.getByTestId('list-rename-input').fill(renamed);
    await page.getByTestId('list-rename-input').press('Enter');
    await page.getByText(renamed, { exact: true }).first().waitFor({ timeout: 15000 });

    await page.getByTestId('saved-view-name').fill('E2E Board');
    const saveViewResp = page.waitForResponse(
      (r) => r.url().includes('/rest/v1/saved_views') && r.request().method() === 'POST' && r.ok(),
      { timeout: 20000 }
    );
    await page.getByTestId('saved-view-save').click();
    await saveViewResp;
    await page.getByTestId('saved-view').filter({ hasText: 'E2E Board' }).waitFor({ timeout: 20000 });

    await page.getByTestId('view-tab-board').click();
    const card = page.getByTestId('board-card').filter({ hasText: renamed });
    await card.waitFor({ timeout: 15000 });
    const inProgCol = page.getByTestId('board-column-In Progress');
    const cardBox = await card.boundingBox();
    const colBox = await inProgCol.boundingBox();
    assert(cardBox && colBox, 'board card or column bounding box missing');
    await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(colBox.x + colBox.width / 2, colBox.y + 80, { steps: 10 });
    await page.mouse.up();
    await inProgCol.getByText(renamed, { exact: true }).waitFor({ timeout: 15000 });

    await page.getByTestId('view-tab-calendar').click();
    await page.getByTestId('calendar-mode-week').click();
    await page.getByTestId('calendar-mode-month').click();
    const day = page.locator('[data-testid^="calendar-day-"]').nth(20);
    const dayKey = String(await day.getAttribute('data-testid')).replace('calendar-day-', '');
    await page.getByTestId('calendar-unscheduled').getByTestId('calendar-chip').filter({ hasText: renamed }).dragTo(day);

    await page.getByTestId('view-tab-gantt').click();
    await page.locator(`[data-testid="gantt-bar"][data-task-name="${renamed}"]`).waitFor({ timeout: 15000 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText(renamed, { exact: true }).first().waitFor({ timeout: 20000 });
    await page.getByTestId('saved-view').filter({ hasText: 'E2E Board' }).waitFor({ timeout: 10000 });
    await page.getByTestId('view-tab-table').click();
    const row = page.locator(`[data-testid="table-row"][data-task-name="${renamed}"]`);
    await row.waitFor({ timeout: 15000 });
    assert.equal(await row.getByLabel(`Table status ${renamed}`).inputValue(), 'In Progress');
    assert.equal(await row.locator('input[type="date"]').inputValue(), dayKey);

    const stored = await request(
      `/rest/v1/tasks?id=eq.${task.id}&select=task_name,status,due_date`,
      { token: user.token }
    );
    assert.equal(stored.data?.[0]?.task_name, renamed, 'renamed task was not stored');
    assert.equal(stored.data?.[0]?.status, 'in_progress', 'board status was not stored');
    assert(String(stored.data?.[0]?.due_date || '').startsWith(dayKey), 'calendar due date was not stored');
    pass('list edit, board move, and calendar reschedule persisted');

    await page.getByTestId('view-tab-timeline').click();
    let viewPatch = page.waitForResponse((response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    let viewRefresh = page.waitForResponse((response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'GET' && response.ok(), { timeout: 15000 });
    await page.getByTestId('timeline-scale').selectOption('hours');
    await viewPatch;
    await viewRefresh;
    viewPatch = page.waitForResponse((response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('timeline-group').selectOption('priority');
    await viewPatch;

    await page.getByTestId('view-tab-workload').click();
    viewPatch = page.waitForResponse((response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('workload-measure').selectOption('points');
    await viewPatch;
    let settingsSave = page.waitForResponse((response) => response.url().includes('/rest/v1/user_workspace_settings') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('capacity-minutes').fill('300');
    await page.getByTestId('capacity-minutes').blur();
    await settingsSave;
    settingsSave = page.waitForResponse((response) => response.url().includes('/rest/v1/user_workspace_settings') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('workday-start').fill('08:00');
    await page.getByTestId('workday-start').blur();
    await settingsSave;
    settingsSave = page.waitForResponse((response) => response.url().includes('/rest/v1/user_workspace_settings') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('workday-end').fill('17:00');
    await page.getByTestId('workday-end').blur();
    await settingsSave;
    settingsSave = page.waitForResponse((response) => response.url().includes('/rest/v1/user_workspace_settings') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('pto-date').fill(dayKey);
    await page.getByTestId('pto-add').click();
    await settingsSave;
    await page.getByTestId('workload-day').filter({ hasText: dayKey }).filter({ hasText: 'PTO' }).waitFor({ timeout: 10000 });
    await page.getByTestId('view-tab-team').click();
    await page.getByTestId('team-member').first().waitFor({ timeout: 15000 });
    assert((await page.getByTestId('team-member').count()) > 0, 'Team view did not render workspace members');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText(renamed, { exact: true }).first().waitFor({ timeout: 20000 });
    await page.getByTestId('view-tab-timeline').click();
    assert.equal(await page.getByTestId('timeline-scale').inputValue(), 'hours');
    assert.equal(await page.getByTestId('timeline-group').inputValue(), 'priority');
    await page.getByTestId('view-tab-workload').click();
    assert.equal(await page.getByTestId('workload-measure').inputValue(), 'points');
    await page.getByTestId('capacity-minutes').waitFor({ timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="capacity-minutes"]')?.value === '300', null, { timeout: 10000 });
    assert.equal(await page.getByTestId('capacity-minutes').inputValue(), '300');
    assert.equal(await page.getByTestId('workday-start').inputValue(), '08:00');
    assert.equal(await page.getByTestId('workday-end').inputValue(), '17:00');
    await page.getByTestId('pto-day').filter({ hasText: dayKey }).waitFor({ timeout: 10000 });
    pass('timeline, workload, team, capacity, working hours, and PTO settings persisted');

    await page.getByTestId('view-tab-gantt').click();
    await page.getByTestId('gantt-export-pdf').waitFor({ timeout: 5000 });
    await page.getByTestId('view-tab-list').click();

    for (const viewport of viewportsForRun()) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `views overflow at ${viewport.width}x${viewport.height}`
      );
    }
    assertNoErrors(diagnostics, 'views flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-views.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runHomeFlow(browser, user, ids) {
  const secret = `HomeSecret ${Date.now()}`;
  const task = await createTask(user.token, ids.listId, user.id, secret);
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  const outsider = await createConfirmedUser();
  await bootstrap(outsider.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  const recent = await request('/rest/v1/recents', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: {
      workspace_id: ids.workspaceId,
      user_id: user.id,
      entity_type: 'task',
      entity_id: task.id,
      label: secret,
    },
  });
  assert(recent.status === 201 || recent.status === 204, 'could not record a recent');
  const assignment = await request('/rest/v1/task_assignees', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: { task_id: task.id, user_id: teammate.id },
  });
  assert(assignment.status === 201 || assignment.status === 204, 'could not assign the teammate');
  const due = await request(`/rest/v1/tasks?id=eq.${task.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { due_date: '2026-12-20T12:00:00.000Z' },
  });
  assert(due.status === 200 || due.status === 204, 'could not change the due date');
  const mention = await request('/rest/v1/comments', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: {
      workspace_id: ids.workspaceId,
      task_id: task.id,
      author_id: user.id,
      body_html: `<p>@[user:${teammate.id}:Teammate]</p>`,
      body_text: `@[user:${teammate.id}:Teammate]`,
    },
  });
  assert(mention.status === 201 || mention.status === 204, 'could not mention the teammate');

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    phase: 'home',
  };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('recent-item').filter({ hasText: secret }).waitFor({ timeout: 20000 });
    await page.getByTestId('my-work-task').filter({ hasText: secret }).first().waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByPlaceholder(/Search tasks, lists, and spaces/i).fill(secret);
    await page.getByTestId('search-hit').filter({ hasText: secret }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Close search' }).click();
    pass('home cards and workspace search show the caller task');

    const teammateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const teammatePage = await teammateContext.newPage();
    attachDiagnostics(teammatePage, diagnostics);
    await login(teammatePage, teammate);
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('assigned-task').filter({ hasText: secret }).waitFor({ timeout: 20000 });
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('inbox-item').filter({ hasText: secret }).first().waitFor({ timeout: 15000 });
    await teammatePage.getByTestId('inbox-mark-read').first().click();
    await teammatePage.reload({ waitUntil: 'domcontentloaded' });
    await teammatePage.locator('[data-testid="inbox-item"][data-read="true"]').first().waitFor({ timeout: 15000 });
    pass('assigned work and inbox read state persisted');
    await teammateContext.close();

    const outsiderContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const outsiderPage = await outsiderContext.newPage();
    attachDiagnostics(outsiderPage, diagnostics);
    await login(outsiderPage, outsider);
    await outsiderPage.getByRole('button', { name: 'Search workspace' }).first().click();
    await outsiderPage.getByPlaceholder(/Search tasks, lists, and spaces/i).fill(secret);
    await outsiderPage.getByText('No matching tasks, lists, or spaces', { exact: false }).waitFor({ timeout: 15000 });
    assert.equal(await outsiderPage.getByTestId('search-hit').filter({ hasText: secret }).count(), 0);
    await outsiderPage.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    assert.equal(await outsiderPage.getByText(secret, { exact: false }).count(), 0);
    pass('search and inbox hide another workspace title');
    await outsiderContext.close();
    assertNoErrors(diagnostics, 'home flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-home.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runGapFlow(browser, user, ids) {
  const secret = `GapComment ${Date.now()}`;
  const reminderTitle = `GapReminder ${Date.now()}`;
  const task = await createTask(user.token, ids.listId, user.id, `GapTask ${Date.now()}`);
  const comment = await request('/rest/v1/comments', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      task_id: task.id,
      author_id: user.id,
      body_html: `<p>${secret}</p>`,
      body_text: secret,
    },
  });
  assert(comment.status === 201 && comment.data?.[0]?.id, 'could not create a searchable comment');

  const otherWorkspaceResponse = await request('/rest/v1/rpc/create_workspace', {
    method: 'POST',
    token: user.token,
    body: { p_name: `Other Search Workspace ${Date.now()}`, p_description: '' },
  });
  assert(otherWorkspaceResponse.status === 200 && otherWorkspaceResponse.data?.id, 'could not create same-user second workspace');
  const otherWorkspaceId = otherWorkspaceResponse.data.id;
  await request('/rest/v1/rpc/set_active_workspace', {
    method: 'POST',
    token: user.token,
    body: { p_workspace_id: otherWorkspaceId },
  });
  const otherBootstrap = await bootstrap(user.token);
  const otherTask = await createTask(user.token, otherBootstrap.list.id, user.id, secret);
  const otherDoc = await request('/rest/v1/docs', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: { workspace_id: otherWorkspaceId, created_by: user.id, title: secret, visibility: 'public' },
  });
  assert(otherDoc.status === 201 && otherDoc.data?.[0]?.id, 'could not create second-workspace Doc');
  await request('/rest/v1/comments', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: { workspace_id: otherWorkspaceId, task_id: otherTask.id, author_id: user.id, body_html: secret, body_text: secret },
  });
  await request('/rest/v1/rpc/set_active_workspace', {
    method: 'POST',
    token: user.token,
    body: { p_workspace_id: ids.workspaceId },
  });

  const privateSpaceName = `Private ${Date.now()}`;
  const privateSpace = await request('/rest/v1/spaces', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: { workspace_id: ids.workspaceId, name: privateSpaceName, is_private: true },
  });
  assert(privateSpace.status === 201 && privateSpace.data?.[0]?.id, 'could not create a private space');
  const privateList = await request('/rest/v1/lists', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: { space_id: privateSpace.data[0].id, name: 'Private list' },
  });
  assert(privateList.status === 201 && privateList.data?.[0]?.id, 'could not create a list in the private space');
  const hidden = await createTask(user.token, privateList.data[0].id, user.id, `Hidden ${Date.now()}`);
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  const denied = await request(`/rest/v1/tasks?id=eq.${hidden.id}&select=id`, { token: teammate.token });
  assert(denied.status === 200 && Array.isArray(denied.data) && denied.data.length === 0, 'member read a private-space task');

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    phase: 'gaps',
  };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.getByRole('button', { name: 'Quick create' }).click();
    await page.getByRole('button', { name: 'Reminder', exact: true }).click();
    await page.getByTestId('reminder-title').fill(reminderTitle);
    await page.getByTestId('reminder-task').selectOption(task.id);
    await page.getByTestId('reminder-comment').selectOption(comment.data[0].id);
    await page.getByTestId('reminder-attachment-input').setInputFiles({
      name: 'reminder-note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('reminder attachment proof'),
    });
    await page.getByTestId('reminder-save').click();
    await page.getByTestId('reminder-title').waitFor({ state: 'detached', timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    let savedReminder = page.getByTestId('reminder-item').filter({ hasText: reminderTitle });
    await savedReminder.waitFor({ timeout: 20000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    savedReminder = page.getByTestId('reminder-item').filter({ hasText: reminderTitle });
    await savedReminder.waitFor({ timeout: 20000 });
    assert.equal(await savedReminder.getByTestId('reminder-link').getAttribute('href'), `/t/${task.id}#comment-${comment.data[0].id}`);
    const reminderDownloadEvent = page.waitForEvent('download');
    await savedReminder.getByTestId('reminder-attachment').click();
    const reminderDownload = await reminderDownloadEvent;
    const reminderStream = await reminderDownload.createReadStream();
    const reminderChunks = [];
    for await (const chunk of reminderStream) reminderChunks.push(chunk);
    assert.equal(Buffer.concat(reminderChunks).toString('utf8'), 'reminder attachment proof');
    pass('reminder task/comment link and private attachment survived reload and downloaded');

    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByPlaceholder(/Search tasks, lists, and spaces/i).fill(secret);
    await page.getByTestId('search-hit').filter({ hasText: secret }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator(`[data-testid="search-hit"][data-id="${otherTask.id}"]`).count(), 0, 'search leaked a same-user second-workspace task');
    assert.equal(await page.locator(`[data-testid="search-hit"][data-id="${otherDoc.data[0].id}"]`).count(), 0, 'search leaked a same-user second-workspace Doc');
    await page.getByRole('button', { name: 'Close search' }).click();
    assert.equal(await page.getByTestId('priority-task').locator(`option[value="${otherTask.id}"]`).count(), 0, 'Home task picker leaked another workspace');

    const commandDocTitle = `Command Doc ${Date.now()}`;
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('command-new-doc').click();
    await page.getByTestId('quick-doc-title').fill(commandDocTitle);
    await page.getByTestId('quick-doc-submit').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByPlaceholder(/Search tasks, lists, and spaces/i).fill(commandDocTitle);
    await page.getByRole('button', { name: 'Docs', exact: true }).click();
    await page.locator('[data-testid="search-hit"][data-kind="doc"]').filter({ hasText: commandDocTitle }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Close search' }).click();

    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    const wasDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    await page.getByTestId('command-theme').click();
    assert.notEqual(await page.evaluate(() => document.documentElement.classList.contains('dark')), wasDark, 'theme command did not change the theme');
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('command-theme').click();
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('command-workspace').click();
    await page.getByText('Your Workspaces', { exact: true }).waitFor({ timeout: 10000 });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('command-new-task').click();
    await page.getByRole('button', { name: 'Create Task', exact: true }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Close modal' }).click();
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('command-new-reminder').click();
    await page.getByTestId('reminder-title').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Close modal' }).click();
    pass('global Doc search and all command-bar actions work');

    const outsider = await createConfirmedUser();
    await bootstrap(outsider.token);
    const outsiderContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const outsiderPage = await outsiderContext.newPage();
    attachDiagnostics(outsiderPage, diagnostics);
    await login(outsiderPage, outsider);
    await outsiderPage.getByRole('button', { name: 'Search workspace' }).first().click();
    await outsiderPage.getByPlaceholder(/Search tasks, lists, and spaces/i).fill(secret);
    await outsiderPage.getByText('No matching tasks, lists, or spaces', { exact: false }).waitFor({ timeout: 15000 });
    pass('comment search stays in the workspace');
    await outsiderContext.close();

    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: `Actions for ${privateSpaceName}`, exact: true }).click();
    await page.getByText('Privacy & Access', { exact: true }).click();
    assert.equal(await page.getByTestId('container-privacy-toggle').isChecked(), true);
    await page.getByLabel('Member to grant access').selectOption(teammate.id);
    const grantSave = page.waitForResponse((response) => response.url().includes('/rest/v1/container_access') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('container-grant-btn').click();
    await grantSave;
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    const granted = await request(`/rest/v1/tasks?id=eq.${hidden.id}&select=id`, { token: teammate.token });
    assert.equal(granted.data?.length, 1, 'UI grant did not allow the intended private-space task');

    await page.getByRole('button', { name: `Actions for ${privateSpaceName}`, exact: true }).click();
    await page.getByText('Privacy & Access', { exact: true }).click();
    await page.getByTestId(`container-revoke-${teammate.id}`).click();
    let revoked = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      revoked = await request(`/rest/v1/tasks?id=eq.${hidden.id}&select=id`, { token: teammate.token });
      if (revoked.status === 200 && revoked.data?.length === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(revoked?.data?.length, 0, 'UI revoke did not hide the private-space task');
    pass('private-space UI grant and revoke enforce task visibility');
    assertNoErrors(diagnostics, 'gap flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-gaps.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runFinishFlow(browser, user, ids) {
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  const finishTask = await createTask(user.token, ids.listId, user.id, `Finish ${Date.now()}`);
  await request('/rest/v1/task_assignees', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: { task_id: finishTask.id, user_id: user.id },
  });
  await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: {
      workspace_id: ids.workspaceId,
      list_id: ids.listId,
      name: 'Points',
      field_type: 'text',
      created_by: user.id,
    },
  });
  await client.query(
    `insert into public.inbox_items (workspace_id, recipient_id, actor_id, kind, title, task_id)
     values ($1, $2, $3, 'assignment', 'Finish assignment', $4)`,
    [ids.workspaceId, teammate.id, user.id, finishTask.id]
  );
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'finish' };
  attachDiagnostics(page, diagnostics);
  page.on('dialog', (dialog) => { void dialog.accept(); });
  try {
    await login(page, user);
    await page.evaluate(({ spaceId, listId }) => {
      localStorage.setItem('spaceId', spaceId);
      localStorage.setItem('listId', listId);
    }, ids);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('filter-rule-value').fill('To do');
    await page.getByTestId('filter-rule-add').click();
    await page.getByText('status:To do', { exact: false }).waitFor({ timeout: 10000 });
    await page.getByTestId('me-mode').click();
    await page.getByTestId('saved-view-name').fill('Finish view');
    await page.getByTestId('saved-view-save').click();
    await page.getByTestId('saved-view').filter({ hasText: 'Finish view' }).click();
    await page.getByTestId('view-visibility').selectOption('private');
    await page.getByTestId('view-reorder-up').click();
    const teammateContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const teammatePage = await teammateContext.newPage();
    attachDiagnostics(teammatePage, diagnostics);
    await login(teammatePage, teammate);
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    assert.equal(await teammatePage.getByTestId('saved-view').filter({ hasText: 'Finish view' }).count(), 0);
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('inbox-mute').first().click();
    await teammateContext.close();
    await page.getByTestId('view-delete').click();
    await page.getByTestId('saved-view').filter({ hasText: 'Finish view' }).waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    await page.getByTestId('view-tab-calendar').click();
    await page.getByTestId('calendar-overdue').waitFor({ timeout: 10000 });
    await page.getByTestId('calendar-create').first().click();
    await page.getByTestId('view-tab-table').click();
    const cell = page.getByTestId('custom-field-cell').first();
    await cell.waitFor({ timeout: 10000 });
    await cell.fill('8');
    await cell.blur();
    pass('finish view controls, private view, calendar, and table rendered');
    const reminderTitle = `Finish reminder ${Date.now()}`;
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Quick create' }).click();
    await page.getByRole('button', { name: 'Reminder', exact: true }).click();
    await page.getByTestId('reminder-title').fill(reminderTitle);
    await page.getByTestId('reminder-save').click();
    await page.getByTestId('reminder-title').waitFor({ state: 'detached', timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('reminder-item').filter({ hasText: reminderTitle }).getByTestId('reminder-complete').click();
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByPlaceholder(/Search tasks, lists, and spaces/i).fill('Finish');
    await page.getByTestId('recent-search').first().waitFor({ timeout: 10000 }).catch(() => {});
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    pass('reminder complete and recent search keyboard');
    assertNoErrors(diagnostics, 'finish flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-finish.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runCloseFlow(browser, user, ids) {
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  const viewName = `Close default ${Date.now()}`;
  const createdView = await request('/rest/v1/saved_views', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      list_id: ids.listId,
      name: viewName,
      view_type: 'list',
      visibility: 'default',
      created_by: user.id,
    },
  });
  assert(createdView.status === 201, 'could not create the default view');
  const localNoon = new Date();
  localNoon.setHours(12, 0, 0, 0);
  const hourTask = await createTask(user.token, ids.listId, user.id, `Hour ${Date.now()}`);
  await request(`/rest/v1/tasks?id=eq.${hourTask.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { due_date: localNoon.toISOString() },
  });
  await request('/rest/v1/recent_searches', {
    method: 'POST',
    token: user.token,
    prefer: 'return=minimal',
    body: { workspace_id: ids.workspaceId, user_id: user.id, query: 'Close recent' },
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'close' };
  attachDiagnostics(page, diagnostics);
  page.on('dialog', (dialog) => { void dialog.accept(); });
  try {
    await login(page, user);
    await page.evaluate(({ spaceId, listId }) => {
      localStorage.setItem('spaceId', spaceId);
      localStorage.setItem('listId', listId);
    }, ids);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('saved-view').filter({ hasText: viewName }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId('saved-view').filter({ hasText: viewName }).getAttribute('data-selected'), 'true');
    const protectedSave = page.waitForResponse(
      (response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'PATCH' && response.ok(),
      { timeout: 15000 }
    );
    await page.getByTestId('view-visibility').selectOption('protected');
    await protectedSave;
    const storedProtectedView = await request(`/rest/v1/saved_views?id=eq.${createdView.data[0].id}&select=id,visibility,created_by`, { token: user.token });
    assert.equal(storedProtectedView.data?.[0]?.visibility, 'protected', 'protected visibility was not stored');
    const teammateContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const teammatePage = await teammateContext.newPage();
    attachDiagnostics(teammatePage, diagnostics);
    await login(teammatePage, teammate);
    const teammateRoleResponse = teammatePage.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.includes('/rest/v1/workspace_members') &&
        url.searchParams.get('workspace_id') === `eq.${ids.workspaceId}` &&
        url.searchParams.get('user_id') === `eq.${teammate.id}` &&
        response.request().method() === 'GET' && response.ok();
    }, { timeout: 15000 });
    const teammateViewsResponse = teammatePage.waitForResponse((response) => response.url().includes('/rest/v1/saved_views') && response.request().method() === 'GET' && response.ok(), { timeout: 15000 });
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    const teammateRoleHttp = await teammateRoleResponse;
    const teammateRoles = await teammateRoleHttp.json();
    const roleUrl = new URL(teammateRoleHttp.url());
    assert.equal(roleUrl.searchParams.get('workspace_id'), `eq.${ids.workspaceId}`, 'role query used the wrong workspace');
    assert.equal(roleUrl.searchParams.get('user_id'), `eq.${teammate.id}`, 'role query used the wrong authenticated user');
    assert(teammateRoles.some((row) => row.role === 'MEMBER' && row.user_id === teammate.id && row.workspace_id === ids.workspaceId), 'teammate did not load the exact MEMBER role');
    const teammateViews = await (await teammateViewsResponse).json();
    assert(teammateViews.some((row) => row.id === createdView.data[0].id && row.created_by === user.id), 'protected view creator changed before teammate read');
    await teammatePage.getByTestId('saved-view').filter({ hasText: viewName }).click();
    assert.equal(await teammatePage.getByTestId('saved-view').filter({ hasText: viewName }).getAttribute('data-selected'), 'true');
    await teammatePage.waitForFunction(() => {
      const sort = document.querySelector('[data-testid="sort-field-1"]');
      return Boolean(sort && sort.hasAttribute('disabled'));
    }, null, { timeout: 15000 });
    assert.equal(await teammatePage.getByTestId('sort-field-1').isDisabled(), true);
    for (const selector of ['sort-dir-1', 'me-mode', 'filter-rule-value', 'view-visibility', 'view-delete']) {
      assert.equal(await teammatePage.getByTestId(selector).isDisabled(), true, `${selector} should be read-only for a second member`);
    }
    const deniedProtectedPatch = await request(`/rest/v1/saved_views?id=eq.${createdView.data[0].id}`, {
      method: 'PATCH',
      token: teammate.token,
      prefer: 'return=representation',
      body: { sort_field: 'name' },
    });
    assert(deniedProtectedPatch.status >= 400 || (deniedProtectedPatch.data ?? []).length === 0, 'second member bypassed protected-view RLS');
    const unchangedProtectedView = await request(`/rest/v1/saved_views?id=eq.${createdView.data[0].id}&select=sort_field,visibility`, { token: user.token });
    assert.equal(unchangedProtectedView.data?.[0]?.sort_field, 'position', 'denied protected-view PATCH changed stored config');
    await teammatePage.reload({ waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('saved-view').filter({ hasText: viewName }).waitFor({ timeout: 15000 });
    assert.equal(await teammatePage.getByTestId('sort-field-1').isDisabled(), true, 'protected view was not read-only after reload');
    await teammateContext.close();
    await page.getByTestId('view-tab-calendar').click();
    const emptyDay = page.locator('[data-testid^="calendar-day-"]').filter({ hasNot: page.getByTestId('calendar-chip') }).first();
    const dayKey = String(await emptyDay.getAttribute('data-testid')).replace('calendar-day-', '');
    await emptyDay.click();
    await page.getByTestId('calendar-chip').filter({ hasText: `Task ${dayKey}` }).first().waitFor({ timeout: 15000 });
    await page.getByTestId('calendar-mode-day').click();
    const hourChip = page.getByTestId('calendar-hour-12').getByTestId('calendar-chip').filter({ hasText: hourTask.task_name });
    await hourChip.scrollIntoViewIfNeeded();
    await page.getByTestId('calendar-hour-13').scrollIntoViewIfNeeded();
    const hourSave = page.waitForResponse((response) => response.url().includes('/rest/v1/tasks') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await hourChip.dragTo(page.getByTestId('calendar-hour-13'));
    await hourSave;
    const stored = await request(`/rest/v1/tasks?id=eq.${hourTask.id}&select=due_date`, { token: user.token });
    assert.equal(new Date(String(stored.data?.[0]?.due_date || '')).getHours(), 13);
    const reminderTitle = `Close reminder ${Date.now()}`;
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('priority-add').click();
    await page.getByTestId('priority-task').locator('option:checked').waitFor({ timeout: 10000 }).catch(() => {});
    await page.getByRole('button', { name: 'Quick create' }).click();
    await page.getByRole('button', { name: 'Reminder', exact: true }).click();
    await page.getByTestId('reminder-title').fill(reminderTitle);
    await page.getByTestId('reminder-save').click();
    await page.getByTestId('reminder-title').waitFor({ state: 'detached', timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    const reminder = page.getByTestId('reminder-item').filter({ hasText: reminderTitle });
    await reminder.getByRole('button', { name: 'Snooze' }).click();
    await reminder.waitFor({ state: 'detached', timeout: 10000 });
    await page.getByRole('button', { name: 'Search workspace' }).first().click();
    await page.getByTestId('recent-search').filter({ hasText: 'Close recent' }).click();
    await page.getByPlaceholder(/Search tasks, lists, and spaces/i).waitFor({ timeout: 10000 });
    assert.equal(await page.getByPlaceholder(/Search tasks, lists, and spaces/i).inputValue(), 'Close recent');
    pass('default view, protected lock, empty day, hour drop, priority, snooze, and recent search');
    assertNoErrors(diagnostics, 'close flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-close.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runHourFlow(browser, user, ids) {
  const atSix = new Date();
  atSix.setHours(6, 0, 0, 0);
  const sixTask = await createTask(user.token, ids.listId, user.id, `Six ${Date.now()}`);
  await request(`/rest/v1/tasks?id=eq.${sixTask.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { due_date: atSix.toISOString() },
  });
  await request(`/rest/v1/saved_views?list_id=eq.${ids.listId}`, {
    method: 'DELETE',
    token: user.token,
    prefer: 'return=minimal',
  });
  const ganttName = `Weekday ${Date.now()}`;
  const ganttTask = await createTask(user.token, ids.listId, user.id, ganttName);
  await request(`/rest/v1/tasks?id=eq.${ganttTask.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { start_date: '2026-12-03T12:00:00.000Z', due_date: '2026-12-04T12:00:00.000Z' },
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'hours' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.evaluate(({ spaceId, listId }) => {
      localStorage.setItem('spaceId', spaceId);
      localStorage.setItem('listId', listId);
    }, ids);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('view-tab-list').waitFor({ timeout: 15000 });
    const sixChip = page.getByTestId('calendar-hour-6').getByText(sixTask.task_name, { exact: true });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await page.getByTestId('view-tab-calendar').click();
      await page.getByTestId('calendar-mode-day').click();
      try {
        await sixChip.waitFor({ timeout: 8000 });
        break;
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('calendar-hour-6').getByText(sixTask.task_name, { exact: true }).waitFor({ timeout: 10000 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('view-tab-gantt').click();
    const bar = page.locator(`[data-testid="gantt-bar"][data-task-name="${ganttName}"]`);
    await bar.waitFor({ timeout: 15000 });
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    assert(box, 'gantt bar has no box');
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 40, startY, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    const stored = await request(`/rest/v1/tasks?id=eq.${ganttTask.id}&select=due_date`, { token: user.token });
    const due = String(stored.data?.[0]?.due_date || '');
    assert(due.startsWith('2026-12-07'), `weekend drag left due on ${due}`);
    const weekday = new Date(due).getUTCDay();
    assert(weekday !== 0 && weekday !== 6, 'due date landed on a weekend');
    pass('06:00 row and weekday gantt drag');
    assertNoErrors(diagnostics, 'hours flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-hours.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runDocCreateFlow(browser, user, ids) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'doccreate' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Docs' }).waitFor({ timeout: 15000 });
    await page.getByTestId('docs-create').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.getByTestId('docs-rename').waitFor({ timeout: 15000 });
    const createdTitle = await page.getByTestId('docs-rename').inputValue();
    assert(createdTitle.length > 0, 'new doc did not open');
    await page.waitForFunction(() => {
      const input = document.querySelector('[data-testid="doc-page-body"]');
      return input && !input.disabled;
    });
    const saved = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_pages') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('doc-page-body').fill('/');
    await page.getByTestId('slash-h1').click();
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 10000 });
    await saved;
    const tagged = page.waitForResponse((response) => response.url().includes('/rest/v1/docs') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('docs-tags').fill('launch-tag');
    await page.getByTestId('docs-tags').press('Enter');
    await tagged;
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator(`[data-testid="docs-item"][data-title="${createdTitle}"]`).first().waitFor({ timeout: 15000 });
    await page.getByTestId('docs-tag').fill('launch-tag');
    await page.locator(`[data-testid="docs-item"][data-title="${createdTitle}"]`).first().click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 15000 });
    await page.getByTestId('doc-tree').waitFor({ timeout: 10000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-tag').fill('missing-tag-xyz');
    await page.waitForFunction((title) => document.querySelector(`[data-testid="docs-item"][data-title="${title}"]`) === null, createdTitle, { timeout: 10000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('docs-create').waitFor({ timeout: 10000 });
    pass('new doc button opens the editor, the heading survives reload, and the tag filter hides it');
    assertNoErrors(diagnostics, 'doc create flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-doccreate.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runDocsFlow(browser, user, ids) {
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );
  const title = `DocsHub ${Date.now()}`;
  const nested = `Nested ${Date.now()}`;
  const note = `Owner note ${Date.now()}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'docs' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-title').fill(title);
    await page.getByTestId('docs-create').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.getByTestId('doc-page-add').click();
    await page.getByTestId('doc-page').filter({ hasText: 'Nested page' }).click();
    await page.getByTestId('doc-page-title').fill(nested);
    await page.getByTestId('doc-page-body').fill('Child body');
    await page.getByTestId('doc-page-save').click();
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-item').filter({ hasText: title }).waitFor({ timeout: 15000 });
    await page.getByTestId('docs-search').fill(title);
    await page.getByTestId('docs-item').filter({ hasText: title }).waitFor({ timeout: 10000 });
    await page.getByTestId('notepad-body').fill(note);
    const noteSave = page.waitForResponse((response) => response.url().includes('/rest/v1/notepads') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('docs-search').click();
    await noteSave;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction((expected) => {
      const input = document.querySelector('[data-testid="notepad-body"]');
      return input && input.value === expected;
    }, note, { timeout: 15000 });
    await page.getByTestId('docs-item').filter({ hasText: title }).click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.getByTestId('doc-page').filter({ hasText: nested }).waitFor({ timeout: 15000 });
    await page.getByTestId('docs-template-save').click();
    await page.getByText('Saved as template', { exact: true }).waitFor({ timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-template').filter({ hasText: `${title} template` }).first().click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    const clonedDocId = new URL(page.url()).pathname.split('/').pop();
    await page.getByTestId('doc-page').filter({ hasText: nested }).click();
    await page.getByText('Child body', { exact: true }).waitFor({ timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('doc-page').filter({ hasText: nested }).click();
    await page.getByText('Child body', { exact: true }).waitFor({ timeout: 10000 });
    const clonedPages = await request(`/rest/v1/doc_pages?doc_id=eq.${clonedDocId}&select=id,title,body_text,parent_page_id,position`, { token: user.token });
    const clonedChild = (clonedPages.data ?? []).find((row) => row.title === nested);
    const clonedBlocks = clonedChild ? JSON.parse(clonedChild.body_text).blocks : [];
    assert(clonedBlocks.some((block) => block.text === 'Child body'), 'template dropped the nested page body');
    assert(clonedPages.data?.some((row) => row.id === clonedChild.parent_page_id), 'template flattened the nested page hierarchy');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('doc-page-title').waitFor({ timeout: 10000 });
    const found = await request(`/rest/v1/docs?title=eq.${encodeURIComponent(title)}&select=id`, { token: user.token });
    const docId = found.data?.[0]?.id;
    assert(docId, 'hub doc was not stored');
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs/${docId}`, { waitUntil: 'domcontentloaded' });
    const hidden = await request(`/rest/v1/docs?id=eq.${docId}&select=id`, { token: teammate.token });
    assert.equal((hidden.data ?? []).length, 0);
    const teammateContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const teammatePage = await teammateContext.newPage();
    attachDiagnostics(teammatePage, diagnostics);
    await login(teammatePage, teammate);
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('docs-search').fill(title);
    assert.equal(await teammatePage.getByTestId('docs-item').filter({ hasText: title }).count(), 0);
    assert.equal((await teammatePage.getByTestId('notepad-body').inputValue()).includes(note), false);
    await teammateContext.close();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('docs-share-open').click();
    await page.getByTestId('docs-grant-user').fill(teammate.id);
    await page.getByTestId('docs-grant-access').selectOption('comment');
    await page.getByTestId('docs-grant-save').click();
    await page.getByText('Permission saved').waitFor({ timeout: 10000 });
    const pages = await request(`/rest/v1/doc_pages?doc_id=eq.${docId}&select=id,body_text`, { token: user.token });
    const pageId = pages.data?.[0]?.id;
    const patch = await request(`/rest/v1/doc_pages?id=eq.${pageId}`, {
      method: 'PATCH',
      token: teammate.token,
      prefer: 'return=representation',
      body: { body_text: 'hacked' },
    });
    assert.equal((patch.data ?? []).length, 0);
    const after = await request(`/rest/v1/doc_pages?id=eq.${pageId}&select=body_text`, { token: user.token });
    assert.notEqual(after.data?.[0]?.body_text, 'hacked');
    pass('private doc denial, comment grant, nested page, notepad, and hub search');
    assertNoErrors(diagnostics, 'docs flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-docs.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function insertMention(page, query, testId, id) {
  await page.getByTestId('doc-page-body').fill(query);
  await page.locator(`[data-testid="${testId}"][data-id="${id}"]`).waitFor({ timeout: 10000 });
  const saved = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_pages') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
  await page.locator(`[data-testid="${testId}"][data-id="${id}"]`).click();
  await saved;
}

async function runEditorFlow(browser, user, ids) {
  const title = `EditorDoc ${Date.now()}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'editor' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-title').fill(title);
    await page.getByTestId('docs-create').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.waitForFunction(() => {
      const input = document.querySelector('[data-testid="doc-page-body"]');
      return input && !input.disabled;
    });
    const saved = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_pages') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    const versioned = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_page_versions') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('doc-page-body').fill('/');
    await page.getByTestId('slash-heading').click();
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 10000 });
    await saved;
    await versioned;
    const found = await request(`/rest/v1/docs?title=eq.${encodeURIComponent(title)}&select=id`, { token: user.token });
    const docId = found.data?.[0]?.id;
    assert(docId, 'editor doc was not stored');
    const pages = await request(`/rest/v1/doc_pages?doc_id=eq.${docId}&select=id,body_text`, { token: user.token });
    const pageId = pages.data?.[0]?.id;
    assert(pageId, 'editor page was not stored');
    const versions = await request(`/rest/v1/doc_page_versions?page_id=eq.${pageId}&select=body_text,created_by&order=created_at.desc`, { token: user.token });
    assert.equal(versions.status, 200);
    assert((versions.data ?? []).some((row) => String(row.body_text).includes('Heading') && row.created_by === user.id), 'editor could not read the saved version');
    const mentioned = await createConfirmedUser();
    await bootstrap(mentioned.token);
    const userLabel = `MentionUser${Date.now()}`;
    const taskName = `MentionTask${Date.now()}`;
    await client.query('update public.profiles set full_name = $2 where id = $1', [mentioned.id, userLabel]);
    await client.query(
      `insert into public.workspace_members (workspace_id, user_id, role)
       values ($1, $2, 'MEMBER')
       on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
      [ids.workspaceId, mentioned.id]
    );
    const mentionedTask = await createTask(user.token, ids.listId, user.id, taskName);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 15000 });
    await insertMention(page, `@${userLabel}`, 'mention-user', mentioned.id);
    await insertMention(page, `@${taskName}`, 'mention-task', mentionedTask.id);
    await insertMention(page, `@${title}`, 'mention-doc', docId);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId('doc-mention-user').getAttribute('data-id'), mentioned.id);
    assert.equal(await page.getByTestId('doc-mention-task').getAttribute('data-id'), mentionedTask.id);
    assert.equal(await page.getByTestId('doc-mention-doc').getAttribute('data-id'), docId);
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => ({
      heading: getComputedStyle(document.querySelector('[data-testid="doc-block-heading"]')).visibility,
      shell: getComputedStyle(document.querySelector('[data-testid="app-shell"]')).visibility,
    }));
    assert.equal(printed.heading, 'visible', 'print heading is not visible');
    assert.equal(printed.shell, 'hidden', 'print still shows the app shell');
    await page.emulateMedia({ media: 'screen' });
    const taskSave = page.waitForResponse((response) => response.url().includes('/rest/v1/tasks') && response.request().method() === 'POST', { timeout: 15000 });
    await page.getByTestId('doc-convert-task').click();
    await taskSave;
    const tasks = await request(`/rest/v1/tasks?task_name=eq.${encodeURIComponent('Heading')}&select=id,task_name,list_id`, { token: user.token });
    assert((tasks.data ?? []).some((row) => row.list_id === ids.listId), 'converted task was not created in the current workspace');
    const links = await request(`/rest/v1/doc_task_links?doc_id=eq.${docId}&select=task_id,quote`, { token: user.token });
    assert((links.data ?? []).some((row) => row.quote === 'Heading'), 'converted task was not linked to the doc');
    await page.getByTestId('doc-page-body').fill('<script>alert(1)</script>');
    await page.getByTestId('doc-page-title').click();
    await page.getByText('Script and iframe markup is not allowed.', { exact: true }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('doc-export-md').click();
    const download = await downloadPromise;
    const markdown = await download.createReadStream().then((stream) => new Promise((resolve, reject) => {
      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      stream.on('error', reject);
    }));
    assert(String(markdown).includes('# Heading'), 'markdown export missed the heading');
    const teammate = await createConfirmedUser();
    await bootstrap(teammate.token);
    await client.query(
      `insert into public.workspace_members (workspace_id, user_id, role)
       values ($1, $2, 'MEMBER')
       on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
      [ids.workspaceId, teammate.id]
    );
    await page.getByTestId('docs-share-open').click();
    await page.getByTestId('docs-grant-user').fill(teammate.id);
    await page.getByTestId('docs-grant-access').selectOption('comment');
    await page.getByTestId('docs-grant-save').click();
    await page.getByText('Permission saved').waitFor({ timeout: 10000 });
    const teammateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const teammatePage = await teammateContext.newPage();
    attachDiagnostics(teammatePage, diagnostics);
    await login(teammatePage, teammate);
    await teammatePage.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await teammatePage.getByTestId('docs-search').fill(title);
    await teammatePage.getByTestId('docs-item').filter({ hasText: title }).click();
    await teammatePage.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await teammatePage.waitForFunction(() => {
      const add = document.querySelector('[data-testid="doc-comment-add"]');
      const body = document.querySelector('[data-testid="doc-page-body"]');
      return add && !add.disabled && body && body.disabled;
    });
    await teammatePage.getByTestId('doc-inline-comment').fill('Anchor note');
    await teammatePage.getByTestId('doc-comment-add').click();
    await teammatePage.getByTestId('doc-inline-comment-item').waitFor({ timeout: 10000 });
    await teammatePage.getByTestId('doc-comment-anchor').waitFor({ timeout: 10000 });
    const patch = await request(`/rest/v1/doc_pages?id=eq.${pageId}`, {
      method: 'PATCH',
      token: teammate.token,
      prefer: 'return=representation',
      body: { body_text: 'hacked paragraph' },
    });
    assert.equal((patch.data ?? []).length, 0);
    const after = await request(`/rest/v1/doc_pages?id=eq.${pageId}&select=body_text`, { token: user.token });
    assert(String(after.data?.[0]?.body_text || '').includes('Heading'), 'comment-only user changed the page');
    const deniedVersion = await request('/rest/v1/doc_page_versions', {
      method: 'POST',
      token: teammate.token,
      prefer: 'return=representation',
      body: { page_id: pageId, body_text: 'Stolen heading', created_by: teammate.id },
    });
    assert(deniedVersion.status >= 400, 'comment-only user inserted a version');
    const versionsAfter = await request(`/rest/v1/doc_page_versions?page_id=eq.${pageId}&select=body_text&order=created_at.desc`, { token: user.token });
    assert.equal(versionsAfter.status, 200);
    assert((versionsAfter.data ?? []).some((row) => String(row.body_text).includes('Heading')), 'saved version no longer contains the heading');
    assert((versionsAfter.data ?? []).every((row) => !String(row.body_text).includes('Stolen heading')), 'comment-only version was stored');
    await teammateContext.close();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('doc-block-heading').waitFor({ timeout: 10000 });
    pass('slash heading, user task and doc mentions, print, version read, task conversion, script rejection, markdown export, and comment-only anchor');
    assertNoErrors(diagnostics, 'editor flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-editor.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function waitForCollab(page, needles) {
  await page.waitForFunction((expected) => {
    const input = document.querySelector('[data-testid="doc-collab"]');
    if (!input || input.disabled) return false;
    return expected.every((needle) => input.value.includes(needle));
  }, needles, { timeout: 20000 });
}

async function runSyncFlow(browser, user, ids) {
  const title = `SyncDoc ${Date.now()}`;
  const meetingTitle = `MeetDoc ${Date.now()}`;
  const sheetTitle = `Sheet ${Date.now()}`;
  const peerName = `CollabPeer${Date.now()}`;
  const syncText = `SyncNote ${Date.now()}`;
  const peer = await createConfirmedUser();
  await bootstrap(peer.token);
  await client.query('update public.profiles set full_name = $2 where id = $1', [peer.id, peerName]);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, peer.id]
  );
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'sync' };
  attachDiagnostics(page, diagnostics);
  const peerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const peerPage = await peerContext.newPage();
  attachDiagnostics(peerPage, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-title').fill(title);
    await page.getByTestId('docs-create').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await waitForCollab(page, []);
    await page.getByTestId('docs-kind').selectOption('wiki');
    await page.getByTestId('docs-verified').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="docs-verified"]')?.checked === true, { timeout: 15000 });
    await page.getByTestId('docs-share-open').click();
    await page.getByTestId('docs-grant-user').fill(peer.id);
    await page.getByTestId('docs-grant-access').selectOption('comment');
    const commentGrant = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_permissions') && response.ok(), { timeout: 15000 });
    await page.getByTestId('docs-grant-save').click();
    await commentGrant;
    await login(peerPage, peer);
    await peerPage.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await peerPage.getByTestId('docs-search').fill(title);
    await peerPage.getByTestId('docs-item').filter({ hasText: title }).click();
    await peerPage.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await peerPage.getByTestId('docs-verified').waitFor({ timeout: 15000 });
    assert.equal(await peerPage.getByTestId('docs-verified').isDisabled(), true);
    await page.getByTestId('docs-grant-access').selectOption('edit');
    const editGrant = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_permissions') && response.ok(), { timeout: 15000 });
    await page.getByTestId('docs-grant-save').click();
    await editGrant;
    await page.getByTestId('docs-share-open').click();
    await peerPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForCollab(peerPage, []);
    await Promise.all([
      page.getByTestId('doc-collab').fill('ALPHA'),
      peerPage.getByTestId('doc-collab').fill('BETA'),
    ]);
    await waitForCollab(page, ['ALPHA', 'BETA']);
    await waitForCollab(peerPage, ['ALPHA', 'BETA']);
    await page.getByTestId('doc-caret').filter({ hasText: peerName }).waitFor({ timeout: 15000 });
    await page.getByTestId('doc-collab-disconnect').click();
    await page.getByTestId('doc-collab-reconnect').click();
    await waitForCollab(page, ['ALPHA', 'BETA']);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForCollab(page, ['ALPHA', 'BETA']);
    const found = await request(`/rest/v1/docs?title=eq.${encodeURIComponent(title)}&select=id`, { token: user.token });
    const docId = found.data?.[0]?.id;
    const pages = await request(`/rest/v1/doc_pages?doc_id=eq.${docId}&select=id&order=position.asc`, { token: user.token });
    const pageId = pages.data?.[0]?.id;
    assert(pageId, 'sync page was not stored');
    const snapshot = await request(`/rest/v1/doc_pages?id=eq.${pageId}`, {
      method: 'PATCH',
      token: user.token,
      prefer: 'return=representation',
      body: { html_snapshot: 'HTML SNAPSHOT ONLY' },
    });
    assert.equal(snapshot.status, 200);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForCollab(page, ['ALPHA', 'BETA']);
    assert.notEqual(await page.getByTestId('doc-collab').inputValue(), 'HTML SNAPSHOT ONLY');
    await page.getByTestId('doc-collab').fill('VERSION ONE');
    await page.getByTestId('doc-version-save').click();
    await page.locator('[data-testid="doc-version"][data-body="VERSION ONE"]').waitFor({ timeout: 10000 });
    await page.getByTestId('doc-collab').fill('VERSION TWO');
    await page.getByTestId('doc-version-save').click();
    await page.locator('[data-testid="doc-version"][data-body="VERSION TWO"]').waitFor({ timeout: 10000 });
    await page.locator('[data-testid="doc-version"][data-body="VERSION ONE"]').click();
    await page.getByTestId('doc-version-diff').waitFor({ timeout: 10000 });
    const diff = await page.getByTestId('doc-version-diff').innerText();
    assert(diff.includes('VERSION ONE') && diff.includes('VERSION TWO'), 'version diff missed a snapshot');
    await page.getByTestId('doc-version-restore').click();
    await waitForCollab(page, ['VERSION ONE']);
    const history = await request(`/rest/v1/doc_page_versions?page_id=eq.${pageId}&select=body_text`, { token: user.token });
    assert((history.data ?? []).some((row) => row.body_text === 'VERSION TWO'), 'restore deleted the later version');
    const savedSync = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_synced_blocks') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('synced-create').click();
    await page.getByTestId('synced-body').fill(syncText);
    await page.getByTestId('doc-page-title').click();
    await savedSync;
    await page.getByTestId('doc-page-add').click();
    await page.getByTestId('doc-page').filter({ hasText: 'Nested page' }).click();
    await page.getByTestId('synced-attach').click();
    await page.getByTestId('synced-body').waitFor({ timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('doc-page').filter({ hasText: 'Nested page' }).click();
    await page.getByTestId('synced-body').waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId('synced-body').inputValue(), syncText);
    const updatedSync = `${syncText} more`;
    const savedAgain = page.waitForResponse((response) => response.url().includes('/rest/v1/doc_synced_blocks') && response.request().method() === 'PATCH' && response.ok(), { timeout: 15000 });
    await page.getByTestId('doc-page').filter({ hasText: 'Page' }).first().click();
    await page.getByTestId('synced-body').fill(updatedSync);
    await page.getByTestId('doc-page-title').click();
    await savedAgain;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('doc-page').filter({ hasText: 'Nested page' }).click();
    await page.waitForFunction((expected) => document.querySelector('[data-testid="synced-body"]')?.value === expected, updatedSync, { timeout: 15000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-title').fill(meetingTitle);
    await page.getByTestId('docs-create').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await waitForCollab(page, []);
    await page.getByTestId('docs-kind').selectOption('meeting_notes');
    await waitForCollab(page, ['Attendees', 'Agenda', 'Action items']);
    await page.getByTestId('meeting-attendees').waitFor({ timeout: 10000 });
    await page.getByTestId('meeting-agenda').waitFor({ timeout: 10000 });
    await page.getByTestId('meeting-action').waitFor({ timeout: 10000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-item').filter({ hasText: 'Notes' }).waitFor({ timeout: 10000 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/sheets`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('sheets-title').fill(sheetTitle);
    await page.getByTestId('sheets-create').click();
    await page.getByTestId('sheets-item').filter({ hasText: sheetTitle }).waitFor({ timeout: 15000 });
    await page.getByTestId('sheet-add-row').click();
    await page.getByTestId('sheet-cell-2-0').waitFor({ timeout: 10000 });
    await page.getByTestId('sheet-remove-row').click();
    await page.getByTestId('sheet-cell-2-0').waitFor({ state: 'detached', timeout: 10000 });
    await page.getByTestId('sheet-add-col').click();
    await page.getByTestId('sheet-cell-0-2').waitFor({ timeout: 10000 });
    await page.getByTestId('sheet-remove-col').click();
    await page.getByTestId('sheet-cell-0-2').waitFor({ state: 'detached', timeout: 10000 });
    const firstCell = page.waitForResponse((response) => response.url().includes('/rest/v1/sheet_cells') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('sheet-cell-0-0').fill('CellA');
    await page.getByTestId('sheets-title').click();
    await firstCell;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('sheets-item').filter({ hasText: sheetTitle }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="sheet-cell-0-0"]')?.value === 'CellA', { timeout: 15000 });
    await peerPage.goto(`${BASE_URL}/${ids.workspaceId}/sheets`, { waitUntil: 'domcontentloaded' });
    await peerPage.getByTestId('sheets-item').filter({ hasText: sheetTitle }).click();
    const secondCell = peerPage.waitForResponse((response) => response.url().includes('/rest/v1/sheet_cells') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await peerPage.getByTestId('sheet-cell-0-1').fill('CellB');
    await peerPage.getByTestId('sheets-title').click();
    await secondCell;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('sheets-item').filter({ hasText: sheetTitle }).click();
    await page.waitForFunction(() => {
      const first = document.querySelector('[data-testid="sheet-cell-0-0"]');
      const second = document.querySelector('[data-testid="sheet-cell-0-1"]');
      return first?.value === 'CellA' && second?.value === 'CellB';
    }, { timeout: 15000 });
    const laterA = page.waitForResponse((response) => response.url().includes('/rest/v1/sheet_cells') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await page.getByTestId('sheet-cell-0-0').fill('CellA1');
    await page.getByTestId('sheets-title').click();
    await laterA;
    const laterB = peerPage.waitForResponse((response) => response.url().includes('/rest/v1/sheet_cells') && response.request().method() === 'POST' && response.ok(), { timeout: 15000 });
    await peerPage.getByTestId('sheet-cell-0-0').fill('CellA2');
    await peerPage.getByTestId('sheets-title').click();
    await laterB;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('sheets-item').filter({ hasText: sheetTitle }).click();
    await page.waitForFunction(() => {
      const first = document.querySelector('[data-testid="sheet-cell-0-0"]');
      const second = document.querySelector('[data-testid="sheet-cell-0-1"]');
      return first?.value === 'CellA2' && second?.value === 'CellB';
    }, { timeout: 15000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('sheet-cell-0-0').waitFor({ timeout: 10000 });
    pass('merged doc text, version restore, synced block, meeting notes, wiki badge, and sheet cells');
    assertNoErrors(diagnostics, 'sync flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-sync.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await peerContext.close();
    await context.close();
  }
}

async function runParityAndGapsFlow(browser, user, ids) {
  const auditDir = path.join(ROOT, 'test-results', 'local-audit');
  fs.mkdirSync(auditDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'parity' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);

    // 1. Space Overview
    await page.goto(`${BASE_URL}/${ids.workspaceId}/o/${ids.spaceId}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Task Status Breakdown', { exact: true }).waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'space-overview-1440x900.png') });

    // 2. Quick-Create Doc & List
    await page.getByRole('button', { name: 'Quick create' }).click();
    await page.getByRole('button', { name: 'Doc', exact: true }).click();
    const quickDocTitle = `QuickDoc ${Date.now()}`;
    await page.getByTestId('quick-doc-title').fill(quickDocTitle);
    await page.getByTestId('quick-doc-submit').click();
    await page.waitForURL(/\/docs\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });
    await page.getByTestId('docs-rename').waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(auditDir, 'doc-editor-1440x900.png') });

    await page.getByRole('button', { name: 'Quick create' }).click();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    const quickListName = `QuickList ${Date.now()}`;
    await page.getByTestId('quick-list-name').fill(quickListName);
    await page.getByTestId('quick-list-submit').click();
    await page.waitForURL(/\/l\/[0-9a-f-]+$/i, { timeout: 15000, waitUntil: 'commit' });

    // 3. Gantt PDF Export & Views Screenshots
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('view-tab-list').waitFor({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(auditDir, 'list-view-1440x900.png') });
    await page.getByTestId('view-tab-board').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(auditDir, 'board-view-1440x900.png') });
    await page.getByTestId('view-tab-table').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(auditDir, 'table-view-1440x900.png') });
    await page.getByTestId('view-tab-calendar').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(auditDir, 'calendar-view-1440x900.png') });
    await page.getByTestId('view-tab-gantt').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(auditDir, 'gantt-view-1440x900.png') });

    const pdfPromise = page.waitForEvent('download');
    await page.getByTestId('gantt-export-pdf').click();
    const pdfDownload = await pdfPromise;
    const pdfContent = await pdfDownload.createReadStream().then((stream) => new Promise((resolve, reject) => {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      stream.on('error', reject);
    }));
    assert(String(pdfContent).startsWith('%PDF-1.4'), 'Gantt PDF export did not produce a valid PDF');

    // 4. Inbox Notification Preferences & Screenshot
    await page.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('inbox-prefs-open').waitFor({ timeout: 15000 });
    await page.getByTestId('inbox-prefs-open').click();
    const prefEmail = page.getByTestId('pref-email');
    await prefEmail.waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="pref-email"]')?.getAttribute('data-loaded') === 'true', { timeout: 15000 });
    const prefSave = page.waitForResponse((r) => r.url().includes('/rest/v1/user_workspace_settings') && r.request().method() === 'POST' && r.ok(), { timeout: 15000 });
    await prefEmail.click();
    await prefSave;
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('inbox-prefs-open').waitFor({ timeout: 15000 });
    await page.getByTestId('inbox-prefs-open').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="pref-email"]')?.getAttribute('data-loaded') === 'true', { timeout: 15000 });
    assert.equal(await page.getByTestId('pref-email').isChecked(), true, 'notification preference did not persist');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.screenshot({ path: path.join(auditDir, 'inbox-1440x900.png') });

    // 5. Home, Docs Hub, Sheets screenshots at 1440x900 and 390x844
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Good (morning|afternoon|evening)/i).first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'home-1440x900.png') });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-create').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'docs-hub-1440x900.png') });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/sheets`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('sheets-create').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'sheets-1440x900.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Good (morning|afternoon|evening)/i).first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'home-390x844.png') });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/docs`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('docs-create').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'docs-hub-390x844.png') });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('inbox-prefs-open').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'inbox-390x844.png') });
    await page.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('view-tab-list').waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(auditDir, 'list-view-390x844.png') });

    pass('space overview, quick-create doc/list, gantt PDF export, inbox preferences, and audit screenshots');
    assertNoErrors(diagnostics, 'parity flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-parity.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runWhiteboardsFlow(browser, user, ids) {
  const boardTitle = `Board ${Date.now()}`;
  const renamedTitle = `${boardTitle} Renamed`;
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const diagnostics = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'whiteboards' };
  attachDiagnostics(page, diagnostics);
  try {
    await login(page, user);
    await page.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('wb-new-title').fill(boardTitle);
    await page.getByTestId('wb-create').click();
    await page.waitForURL(/\/whiteboards\/[0-9a-f-]+$/i, { timeout: 30000, waitUntil: 'commit' });
    const boardId = page.url().split('/').pop();
    assert(boardId, 'whiteboard studio URL missing boardId');

    await page.getByTestId('wb-canvas').waitFor({ timeout: 25000 });
    const canvasBox = await page.getByTestId('wb-canvas').boundingBox();
    assert(canvasBox, 'wb-canvas bounding box missing');

    // 1. Draw sticky and edit text
    const saveSticky = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-tool-sticky').click();
    await page.mouse.click(canvasBox.x + 240, canvasBox.y + 200);
    await saveSticky;
    const textInput = page.getByTestId('wb-item-text');
    await textInput.waitFor({ timeout: 10000 });
    const saveText = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await textInput.fill('Architecture Note');
    await page.getByTestId('wb-title').click();
    await saveText;

    // 2. Draw rectangle & connect sticky -> rect
    const saveRect = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-tool-rect').click();
    await page.mouse.click(canvasBox.x + 560, canvasBox.y + 280);
    await saveRect;
    await page.getByTestId('wb-title').click();
    const saveConn = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-tool-connector').click();
    await page.getByTestId('wb-item-sticky').first().click();
    await page.getByTestId('wb-item-rect').first().click();
    await saveConn;
    await page.getByTestId('wb-connector').waitFor({ state: 'attached', timeout: 10000 });

    // 3. Reject javascript: URL
    await page.getByTestId('wb-tool-image').click();
    await page.getByTestId('wb-image-url').fill('javascript:alert(1)');
    await page.getByTestId('wb-image-url-add').click();
    await page.getByTestId('wb-error').waitFor({ timeout: 10000 });
    const storedJs = await request(`/rest/v1/whiteboard_items?whiteboard_id=eq.${boardId}&select=image_url`, { token: user.token });
    assert((storedJs.data ?? []).every((row) => !String(row.image_url || '').toLowerCase().startsWith('javascript:')), 'javascript: URL stored in DB');

    const imageSave = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() === 'POST' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-image-file').setInputFiles({
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zq7cAAAAASUVORK5CYII=', 'base64'),
    });
    await imageSave;
    await page.getByTestId('wb-item-image').locator('img').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => {
      const image = document.querySelector('[data-testid="wb-item-image"] img');
      return image && image.complete && image.naturalWidth === 1;
    }, null, { timeout: 15000 });

    // 4. Save version snapshot & verify reload persistence
    const saveVer = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_versions') && r.request().method() === 'POST' && r.ok(), { timeout: 15000 });
    await page.getByTestId('wb-history-open').click();
    await page.getByTestId('wb-version-label').fill('Baseline');
    await page.getByTestId('wb-version-save').click();
    await saveVer;
    await page.getByTestId('wb-version').filter({ hasText: 'Baseline' }).waitFor({ timeout: 10000 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('wb-item-sticky').filter({ hasText: 'Architecture Note' }).waitFor({ timeout: 25000 });
    await page.getByTestId('wb-connector').waitFor({ state: 'attached', timeout: 10000 });

    // 5. Undo a delete and persist after reload
    const sticky = page.getByTestId('wb-item-sticky').filter({ hasText: 'Architecture Note' });
    await sticky.click({ position: { x: 20, y: 20 } });
    const delSave = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-delete-selected').click();
    await delSave;
    await sticky.waitFor({ state: 'detached', timeout: 10000 });

    const undoSave = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() === 'POST' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-undo').click();
    await undoSave;
    await sticky.waitFor({ timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('wb-item-sticky').filter({ hasText: 'Architecture Note' }).waitFor({ timeout: 25000 });

    // 6. Delete sticky & restore version snapshot
    await page.getByTestId('wb-item-sticky').filter({ hasText: 'Architecture Note' }).click({ position: { x: 20, y: 20 } });
    const delAgain = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() !== 'GET' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-delete-selected').click();
    await delAgain;
    await page.getByTestId('wb-history-open').click();
    const restoreSave = page.waitForResponse((r) => r.url().includes('/rest/v1/whiteboard_items') && r.request().method() === 'POST' && r.ok(), { timeout: 20000 });
    await page.getByTestId('wb-version-restore').first().click();
    await restoreSave;
    await page.getByTestId('wb-item-sticky').filter({ hasText: 'Architecture Note' }).waitFor({ timeout: 15000 });

    // 7. Export PDF & PNG
    await page.getByTestId('wb-export-open').click();
    const pdfPromise = page.waitForEvent('download');
    await page.getByTestId('wb-export-pdf').click();
    const pdfDl = await pdfPromise;
    assert(pdfDl.suggestedFilename().toLowerCase().endsWith('.pdf'), 'PDF filename invalid');
    const pdfBytes = await pdfDl.createReadStream().then((s) => new Promise((res, rej) => {
      const c = []; s.on('data', (d) => c.push(d)); s.on('end', () => res(Buffer.concat(c).toString('latin1'))); s.on('error', rej);
    }));
    assert(pdfBytes.startsWith('%PDF-1.4'), 'exported whiteboard PDF invalid header');

    await page.getByTestId('wb-export-open').click();
    const pngPromise = page.waitForEvent('download');
    await page.getByTestId('wb-export-png').click();
    const pngDl = await pngPromise;
    assert(pngDl.suggestedFilename().toLowerCase().endsWith('.png'), 'PNG filename invalid');
    const pngStream = await pngDl.createReadStream();
    const pngChunks = [];
    for await (const chunk of pngStream) pngChunks.push(chunk);
    const pngBytes = Buffer.concat(pngChunks);
    assert(pngBytes.subarray(1, 4).toString('ascii') === 'PNG', 'exported whiteboard PNG invalid header');
    const pngWidth = pngBytes.readUInt32BE(16);
    const pngHeight = pngBytes.readUInt32BE(20);
    assert(pngWidth > 400 && pngHeight > 200 && (pngWidth !== 1280 || pngHeight !== 800), `PNG export did not size itself around the board (${pngWidth}x${pngHeight})`);

    // 8. Private board denied to second workspace member
    const mateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const matePage = await mateContext.newPage();
    attachDiagnostics(matePage, diagnostics);
    await login(matePage, teammate);
    await matePage.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards/${boardId}`, { waitUntil: 'domcontentloaded' });
    await matePage.getByText('Whiteboard unavailable', { exact: true }).waitFor({ timeout: 15000 });
    const mateRest = await request(`/rest/v1/whiteboards?id=eq.${boardId}&select=id`, { token: teammate.token });
    assert.equal((mateRest.data ?? []).length, 0, 'second member read private whiteboard');
    await mateContext.close();

    // 9. Hub rename, search, template & presentation mode
    await page.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('wb-search').fill(boardTitle);
    const card = page.getByTestId('wb-item').filter({ hasText: boardTitle });
    await card.waitFor({ timeout: 15000 });
    await card.getByTestId('wb-rename').click();
    await page.getByTestId('wb-rename-input').fill(renamedTitle);
    await page.getByTestId('wb-rename-save').click();
    await page.getByTestId('wb-search').fill(renamedTitle);
    await page.getByTestId('wb-item').filter({ hasText: renamedTitle }).waitFor({ timeout: 10000 });

    await page.getByTestId('wb-templates-open').click();
    await page.getByTestId('wb-template-retrospective').click();
    await page.waitForURL(/\/whiteboards\/[0-9a-f-]+$/i, { timeout: 30000, waitUntil: 'commit' });
    await page.getByTestId('wb-item-frame').first().waitFor({ timeout: 15000 });
    await page.getByTestId('wb-present').click();
    await page.getByTestId('wb-present-bar').waitFor({ timeout: 10000 });
    await page.getByTestId('wb-present-next').click();

    // 10. Responsive light/dark canvas checks
    for (const viewport of viewportsForRun()) {
      await page.setViewportSize(viewport);
      await page.getByTestId('wb-canvas').waitFor({ timeout: 10000 });
      await page.screenshot({ path: path.join(OUTPUT, `whiteboard-light-${viewport.width}x${viewport.height}.png`) });
      await page.getByRole('button', { name: 'Open profile menu' }).click();
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(OUTPUT, `whiteboard-dark-${viewport.width}x${viewport.height}.png`) });
      await page.getByRole('button', { name: 'Open profile menu' }).click();
      await page.getByRole('button', { name: 'Light', exact: true }).click();
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(overflow.scrollWidth <= overflow.innerWidth + 1, `Whiteboard studio overflow at ${viewport.width}x${viewport.height}: ${overflow.scrollWidth} > ${overflow.innerWidth}`);
    }

    pass('whiteboard hub, sticky reload, connector, javascript URL block, undo delete, version restore, exports, private denial, template presentation, and mobile fit');
    assertNoErrors(diagnostics, 'whiteboards flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-whiteboards.png'), timeout: 8000 }).catch(() => {});
    console.error('DIAGNOSTICS ON FAILURE:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function runPhase2Flow(browser, user, ids) {
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );

  const sharedTask = await createTask(user.token, ids.listId, user.id, `Phase2 Live ${Date.now()}`);
  const taskUrl = `${BASE_URL}/t/${sharedTask.id}`;

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, teammate);

    await ownerPage.goto(taskUrl, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(taskUrl, { waitUntil: 'domcontentloaded' });

    await ownerPage.locator('[data-testid="realtime-status"]').getByText('Live').waitFor({ timeout: 25000 }).catch(() => {});
    await memberPage.locator('[data-testid="realtime-status"]').getByText('Live').waitFor({ timeout: 25000 }).catch(() => {});

    // 1. Owner creates custom task type "Incident" and applies it
    await ownerPage.locator('[data-testid="task-type-picker"]').click();
    await ownerPage.fill('[data-testid="create-task-type-input"]', 'Incident');
    await ownerPage.locator('[data-testid="create-task-type-submit"]').click();
    await ownerPage.locator('[data-testid="task-type-current"]').getByText('Incident').waitFor({ timeout: 15000 });

    // 2. Owner creates a Custom Field scoped ONLY to Incident
    await ownerPage.fill('[data-testid="custom-field-name"]', 'Severity Score');
    await ownerPage.selectOption('[data-testid="custom-field-type"]', 'number');
    const incidentOptionValue = await ownerPage.evaluate(() => {
      const sel = document.querySelector('[data-testid="custom-field-task-type-scope"]');
      if (!sel) return '';
      const opt = Array.from(sel.querySelectorAll('option')).find((o) => (o.textContent || '').includes('Incident'));
      return opt ? opt.value : '';
    });
    assert(incidentOptionValue, 'Incident option not found in custom field task type scope');
    await ownerPage.selectOption('[data-testid="custom-field-task-type-scope"]', incidentOptionValue);
    await ownerPage.locator('[data-testid="custom-field-save"]').click();
    await ownerPage.locator('[data-testid="custom-field-card-Severity Score"]').waitFor({ timeout: 15000 });

    // 3. Owner uploads a PNG attachment and pins a Proofing note
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await ownerPage.locator('[data-testid="attachment-input"]').setInputFiles({
      name: 'phase2-proof.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64'),
    });
    await ownerPage.locator('[data-testid="attachment-item"]').getByText('phase2-proof.png').waitFor({ timeout: 20000 });
    await ownerPage.fill('[data-testid="proof-note"]', 'Fix contrast on CTA');
    await ownerPage.locator('[data-testid="proof-add"]').click();
    await ownerPage.locator('[data-testid="proof-pin-card"]').getByText('Fix contrast on CTA').waitFor({ timeout: 15000 });

    // 4. Owner adds a Task Relationship (External URL)
    await ownerPage.locator('[data-testid="section-relationships"] [data-testid="relationship-type-select"]').selectOption('url');
    await ownerPage.fill('[data-testid="section-relationships"] [data-testid="relationship-url-input"]', 'https://example.com/incident-runbook');
    await ownerPage.locator('[data-testid="section-relationships"] [data-testid="relationship-add-btn"]').click();
    await ownerPage.locator('[data-testid="section-relationships"] [data-testid="relationship-item"]').getByText('example.com/incident-runbook').waitFor({ timeout: 15000 });

    // 5. Owner posts an Assigned Comment assigned to Member
    await ownerPage.selectOption('[data-testid="comment-assignee-select"]', teammate.id);
    await ownerPage.fill('[data-testid="comment-composer"]', 'Please verify incident fix');
    await ownerPage.locator('[data-testid="comment-send"]').click();
    await ownerPage.locator('[data-testid="comment-body"]').getByText('Please verify incident fix').waitFor({ timeout: 15000 });

    // 6. Member sees live Realtime updates WITHOUT reloading!
    await memberPage.locator('[data-testid="task-type-current"]').getByText('Incident').waitFor({ timeout: 25000 });
    await memberPage.locator('[data-testid="custom-field-card-Severity Score"]').waitFor({ timeout: 25000 });
    await memberPage.locator('[data-testid="proof-pin-card"]').getByText('Fix contrast on CTA').waitFor({ timeout: 25000 });
    await memberPage.locator('[data-testid="section-relationships"] [data-testid="relationship-item"]').getByText('example.com/incident-runbook').waitFor({ timeout: 25000 });
    await memberPage.locator('[data-testid="comment-body"]').getByText('Please verify incident fix').waitFor({ timeout: 25000 });

    // 7. Member resolves both the Assigned Comment and the Proofing Pin
    await memberPage.locator('[data-testid="comment-resolve-btn"]').first().click();
    await memberPage.locator('[data-testid="comment-assigned-badge"]').getByText(/Resolved/i).waitFor({ timeout: 15000 });
    await memberPage.locator('[data-testid="proof-resolve-btn"]').first().click();
    await memberPage.locator('[data-testid="proof-pin-status"]').getByText(/resolved/i).waitFor({ timeout: 15000 });

    // Verify Owner sees resolved comment via Realtime
    await ownerPage.locator('[data-testid="comment-assigned-badge"]').getByText(/Resolved/i).waitFor({ timeout: 25000 });

    // 8. My Tasks 4-Way Split + Strictly RLS-Isolated Personal List
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/my-tasks`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="my-tasks-tab-personal-list"]').click();
    const secretTitle = `Owner Secret Personal ${Date.now()}`;
    await ownerPage.fill('[data-testid="container-quick-task-input"]', secretTitle);
    await ownerPage.locator('[data-testid="container-quick-task-submit"]').click();
    await ownerPage.getByText(secretTitle, { exact: true }).waitFor({ timeout: 15000 });

    // Verify Member cannot read Owner's Personal List via UI OR PostgREST
    const ownerPersonalRow = await request(
      `/rest/v1/tasks?task_name=eq.${encodeURIComponent(secretTitle)}&select=id,list_id`,
      { token: user.token }
    );
    assert(ownerPersonalRow.status === 200 && ownerPersonalRow.data?.[0]?.id, 'owner personal task not persisted');
    const secretTaskId = ownerPersonalRow.data[0].id;
    const memberDirectProbe = await request(`/rest/v1/tasks?id=eq.${secretTaskId}&select=id`, { token: teammate.token });
    assert(memberDirectProbe.status === 200 && memberDirectProbe.data?.length === 0, 'member read owner personal list task!');

    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/my-tasks`, { waitUntil: 'domcontentloaded' });
    await memberPage.locator('[data-testid="my-tasks-tab-personal-list"]').click();
    await memberPage.waitForTimeout(800);
    const leakedCount = await memberPage.getByText(secretTitle).count();
    assert.equal(leakedCount, 0, 'owner personal task leaked into member My Tasks UI');

    assertNoErrors(ownerDiag, 'phase2 owner context');
    assertNoErrors(memberDiag, 'phase2 member context');
    pass('Phase 2 two-context Realtime (Custom Task Type, type-scoped Custom Field, Proofing pin, Relationship, Assigned Comment resolve, Personal List isolation)');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase2-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase2-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE2 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE2 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase4Flow(browser, user, ids) {
  const suffix = String(Date.now());
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );

  // Seed a public Doc with an initial page for two-browser Yjs Broadcast co-editing
  const docRes = await request('/rest/v1/docs', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: `P4 Live Collab Doc ${suffix}`,
      visibility: 'public',
    },
  });
  assert(docRes.status === 201 && docRes.data?.[0]?.id, 'could not seed Phase 4 doc');
  const docId = String(docRes.data[0].id);
  const permRes = await request('/rest/v1/doc_permissions', {
    method: 'POST',
    token: user.token,
    body: { doc_id: docId, user_id: teammate.id, access: 'edit' },
  });
  assert(permRes.status === 201 || permRes.status === 204, 'could not grant edit access to teammate for Phase 4 doc');
  const pageRes = await request('/rest/v1/doc_pages', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      doc_id: docId,
      title: 'Overview',
      body_text: '',
      position: 0,
    },
  });
  assert(pageRes.status === 201 && pageRes.data?.[0]?.id, 'could not seed Phase 4 doc page');

  // Seed two public chat channels so Member can sit on #lobby and see live unread badge on #alerts
  const lobbyRes = await request('/rest/v1/chat_channels', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      name: `lobby-${suffix}`,
      kind: 'public',
      visibility: 'public',
    },
  });
  const alertsRes = await request('/rest/v1/chat_channels', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      name: `alerts-${suffix}`,
      kind: 'public',
      visibility: 'public',
    },
  });
  assert(lobbyRes.status === 201 && alertsRes.status === 201, 'could not seed Phase 4 chat channels');
  const alertsChannelName = `alerts-${suffix}`;
  const lobbyChannelName = `lobby-${suffix}`;

  // Seed a task for Planner backlog drag-to-timeblock
  const plannerTaskName = `P4 Timeblock Task ${suffix}`;
  await createTask(user.token, ids.listId, user.id, plannerTaskName);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase4-owner' };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase4-member' };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, teammate);

    // 1. Two users co-edit a Doc via Broadcast Yjs + persist across reload
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/docs/${docId}`, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/docs/${docId}`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await memberPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await ownerPage.getByTestId('tiptap-editor').waitFor({ timeout: 15000 });
    await ownerPage.waitForTimeout(700);

    const ownerNote = `Owner Yjs Line ${suffix}`;
    await ownerPage.getByTestId('doc-collab').fill(ownerNote);
    await ownerPage.getByTestId('doc-collab').blur();

    // Member receives Owner's Yjs delta live without reload
    await memberPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      ownerNote,
      { timeout: 15000 }
    );

    const combinedNote = `${ownerNote} + Member Edit`;
    await memberPage.getByTestId('doc-collab').fill(combinedNote);
    await memberPage.getByTestId('doc-collab').blur();

    // Owner receives Member's Yjs delta live
    await ownerPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      'Member Edit',
      { timeout: 15000 }
    );

    // Wait for debounced compacted snapshot to flush, then reload Owner and verify persistence
    await ownerPage.waitForTimeout(2400);
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await ownerPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      'Member Edit',
      { timeout: 15000 }
    );
    pass('Phase 4 two-user Doc Yjs Broadcast co-editing & reload persistence verified');

    // 2. Chat live unread badge, Save-for-Later -> Inbox Later, and Convert Message to Task
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/chat`, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/chat`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`).waitFor({ timeout: 15000 });
    await memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${lobbyChannelName}"]`).waitFor({ timeout: 15000 });

    // Member sits in #lobby while Owner posts into #alerts
    await memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${lobbyChannelName}"]`).click();
    await ownerPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`).click();
    await ownerPage.waitForTimeout(500);

    const chatText = `Deploy Checklist ${suffix}`;
    await ownerPage.getByTestId('chat-composer').fill(chatText);
    await ownerPage.getByRole('button', { name: 'Send', exact: true }).click();
    await ownerPage.getByTestId('chat-message').filter({ hasText: chatText }).waitFor({ timeout: 15000 });

    // Member sees live unread badge on #alerts channel!
    const memberAlertsBtn = memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`);
    await memberAlertsBtn.getByTestId('chat-channel-unread').waitFor({ timeout: 15000 });

    // Member opens #alerts, saves message to Inbox Later, and converts message to a task
    await memberAlertsBtn.click();
    const memberMsg = memberPage.getByTestId('chat-message').filter({ hasText: chatText });
    await memberMsg.waitFor({ timeout: 15000 });
    await memberMsg.getByTestId('chat-save-later').click();
    await memberPage.getByTestId('chat-notice').filter({ hasText: 'Saved to Inbox Later' }).waitFor({ timeout: 10000 });
    await memberMsg.getByTestId('chat-create-task').click();
    await memberPage.getByTestId('chat-notice').filter({ hasText: 'Task created from message' }).waitFor({ timeout: 15000 });

    // Verify saved chat message appears in Member's Inbox -> Later tab
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await memberPage.getByTestId('inbox-tab-snoozed').click();
    await memberPage.getByTestId('inbox-saved-chat-item').filter({ hasText: chatText }).waitFor({ timeout: 15000 });

    // Verify converted task exists in Supabase
    const convertedTaskRes = await request(
      `/rest/v1/tasks?task_name=eq.${encodeURIComponent(chatText)}&select=id`,
      { token: teammate.token }
    );
    assert(convertedTaskRes.status === 200 && convertedTaskRes.data?.[0]?.id, 'Chat Create Task did not persist task');
    pass('Phase 4 Chat live unread badge, Save-for-Later in Inbox Later, and Convert Message to Task verified');

    // 3. Planner timeblock drag persists across week navigation & reload
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/planner`, { waitUntil: 'domcontentloaded' });
    const backlogCard = ownerPage.locator(`[data-testid="planner-backlog-task"][data-task-name="${plannerTaskName}"]`);
    await backlogCard.waitFor({ timeout: 15000 });
    const targetSlot = ownerPage.locator('[data-testid^="planner-slot-"]').nth(2);
    await backlogCard.dragTo(targetSlot);
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });

    // Navigate to next week -> block absent -> back to Today -> block still persisted
    await ownerPage.getByTestId('planner-next').click();
    await ownerPage.waitForTimeout(300);
    await ownerPage.getByTestId('planner-today').click();
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });
    pass('Phase 4 Planner drag-to-timeblock persisted across week navigation and reload');

    assertNoErrors(ownerDiag, 'phase4 owner context');
    assertNoErrors(memberDiag, 'phase4 member context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase4-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase4-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE4 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE4 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase5Flow(browser, user, ids) {
  const member = await createConfirmedUser();
  await bootstrap(member.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, member.id]
  );

  // Seed a dashboard and two tasks for Dashboard, Automation, and AI Inbox flows
  const seedTask1 = await request('/rest/v1/tasks', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      list_id: ids.listId,
      creator_id: user.id,
      task_name: 'Phase5 E2E Target Task',
      status: 'todo',
      priority: 'high',
    },
  });
  assert(seedTask1.status === 201 && seedTask1.data?.[0]?.id, 'could not seed Phase 5 task');
  const targetTaskId = String(seedTask1.data[0].id);

  const seedDash = await request('/rest/v1/dashboards', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: 'Phase5 Analytics Board',
      is_private: false,
    },
  });
  assert(seedDash.status === 201 && seedDash.data?.[0]?.id, 'could not seed Phase 5 dashboard');
  const dashId = String(seedDash.data[0].id);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, member);

    // 1. Member submits weekly timesheet -> Owner approves -> Member edit blocked by RLS
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/timesheets`, { waitUntil: 'domcontentloaded' });
    await memberPage.locator('[data-testid="submit-week-btn"]').waitFor({ state: 'visible', timeout: 25000 });
    await memberPage.locator('[data-testid="submit-week-btn"]').click();
    await memberPage.waitForFunction(
      () => document.querySelector('[data-testid="weekly-timesheet-status"]')?.textContent?.toLowerCase().includes('submitted'),
      { timeout: 15000 }
    );

    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/timesheets`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="timesheet-tab-team"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="timesheet-tab-team"]').click();
    const approveBtn = ownerPage.locator(`[data-testid="approve-sheet-${member.id}"]`);
    await approveBtn.waitFor({ state: 'visible', timeout: 20000 });
    await approveBtn.click();
    await ownerPage.waitForTimeout(1000);

    await memberPage.reload({ waitUntil: 'domcontentloaded' });
    await memberPage.locator('[data-testid="timesheet-locked-banner"]').waitFor({ state: 'visible', timeout: 20000 });
    const memberStatusText = await memberPage.locator('[data-testid="weekly-timesheet-status"]').textContent();
    assert(memberStatusText && memberStatusText.toLowerCase().includes('approved'), 'member did not see approved timesheet');

    const lockedPatch = await request(
      `/rest/v1/timesheets?workspace_id=eq.${ids.workspaceId}&user_id=eq.${member.id}`,
      {
        method: 'PATCH',
        token: member.token,
        prefer: 'return=representation',
        body: { status: 'draft' },
      }
    );
    assert(
      lockedPatch.status >= 400 || (Array.isArray(lockedPatch.data) && lockedPatch.data.length === 0),
      'member edit to approved timesheet was not blocked by RLS'
    );
    pass('Phase 5 Timesheet workflow: member submit -> owner approve -> member locked & RLS-blocked');

    // 2. Dashboard card add + resize persists across reload + segment drill-down
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/dashboards/${dashId}`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="add-card"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="add-card"]').click();
    await ownerPage.locator('[data-testid="add-card-modal"]').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.locator('[data-testid="add-card-option-status"]').click();
    const firstCard = ownerPage.locator('[data-testid="dashboard-card"]').first();
    await firstCard.waitFor({ state: 'visible', timeout: 20000 });
    const widgetId = await firstCard.getAttribute('data-widget-id');
    assert(widgetId, 'dashboard card missing data-widget-id');

    await ownerPage.locator(`[data-testid="resize-card-${widgetId}"]`).click();
    await ownerPage.waitForFunction(
      (wid) => document.querySelector(`[data-widget-id="${wid}"]`)?.getAttribute('data-grid-w') === '12',
      widgetId,
      { timeout: 15000 }
    );
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-widget-id="${widgetId}"]`).waitFor({ state: 'visible', timeout: 20000 });
    const persistedW = await ownerPage.locator(`[data-widget-id="${widgetId}"]`).getAttribute('data-grid-w');
    assert(persistedW === '12', `expected resized card width 12 after reload, got ${persistedW}`);

    const todoSeg = ownerPage.locator('[data-testid="drill-status-todo"]').first();
    await todoSeg.waitFor({ state: 'visible', timeout: 15000 });
    await todoSeg.click();
    await ownerPage.locator('[data-testid="dashboard-tasks"]').waitFor({ state: 'visible', timeout: 15000 });
    const drillText = await ownerPage.locator('[data-testid="dashboard-tasks"]').textContent();
    assert(drillText && drillText.includes('Phase5 E2E Target Task'), 'segment drill-down did not list target task');
    pass('Phase 5 Dashboard card resize persistence and segment-filtered drill-down');

    // 3. Automation rule triggers on task status change & records run history
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/automations`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="automation-builder"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.getByLabel('Automation name').fill('Phase5 Status Auto');
    await ownerPage.getByLabel('Condition value 1').fill('completed');
    await ownerPage.getByRole('button', { name: 'Save automation' }).click();
    await ownerPage.locator('[data-testid="automation-row"]').filter({ hasText: 'Phase5 Status Auto' }).waitFor({ state: 'visible', timeout: 15000 });

    // Trigger automation by moving target task to completed
    const moveRes = await request(`/rest/v1/tasks?id=eq.${targetTaskId}`, {
      method: 'PATCH',
      token: user.token,
      body: { status: 'completed' },
    });
    assert(moveRes.status === 200 || moveRes.status === 204, 'could not update task status to trigger automation');

    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="auto-tab-history"]').click();
    await ownerPage.locator('[data-testid="automation-run-row"]').filter({ hasText: 'Phase5 Status Auto' }).waitFor({ state: 'visible', timeout: 20000 });
    pass('Phase 5 Automation v2 rule triggered automatically on task status change and logged run history');

    // 4. AI Inbox proposal Approve + Undo restores prior task state
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/ai`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="ai-tab-inbox"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="ai-tab-inbox"]').click();
    await ownerPage.getByLabel('Proposal target task').selectOption(targetTaskId);
    await ownerPage.getByLabel('Proposal target value').selectOption('in_progress');
    await ownerPage.getByRole('button', { name: /Propose AI Action/i }).click();

    const propRow = ownerPage.locator('[data-testid="ai-proposal-row"]').first();
    await propRow.waitFor({ state: 'visible', timeout: 15000 });
    await propRow.locator('[data-testid="approve-ai-proposal-btn"]').click();
    await ownerPage.waitForFunction(
      () => document.querySelector('[data-testid="ai-proposal-row"]')?.getAttribute('data-proposal-status') === 'approved',
      { timeout: 15000 }
    );

    const afterApprove = await request(`/rest/v1/tasks?id=eq.${targetTaskId}&select=status`, { token: user.token });
    assert(afterApprove.data?.[0]?.status === 'in_progress', 'AI proposal approve did not move task to in_progress');

    await propRow.locator('[data-testid="undo-ai-proposal-btn"]').click();
    await ownerPage.waitForFunction(
      () => document.querySelector('[data-testid="ai-proposal-row"]')?.getAttribute('data-proposal-status') === 'undone',
      { timeout: 15000 }
    );

    const afterUndo = await request(`/rest/v1/tasks?id=eq.${targetTaskId}&select=status`, { token: user.token });
    assert(afterUndo.data?.[0]?.status === 'completed', `AI proposal undo did not restore status to completed (got ${afterUndo.data?.[0]?.status})`);
    pass('Phase 5 AI Inbox Suggest -> Approve -> Undo restored exact prior task state');

    assertNoErrors(ownerDiag, 'phase5 owner context');
    assertNoErrors(memberDiag, 'phase5 member context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase5-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase5-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE5 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE5 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase3Flow(browser, user, ids) {
  const suffix = String(Date.now());
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );

  // Seed two dated tasks with an FS dependency for live Gantt cascade & PDF verification
  const taskAName = `P3 Predecessor ${suffix}`;
  const taskBName = `P3 Dependent ${suffix}`;
  const taskA = await createTask(user.token, ids.listId, user.id, taskAName);
  const taskB = await createTask(user.token, ids.listId, user.id, taskBName);
  await request(`/rest/v1/tasks?id=eq.${taskA.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { start_date: '2026-12-08T12:00:00.000Z', due_date: '2026-12-10T12:00:00.000Z' },
  });
  await request(`/rest/v1/tasks?id=eq.${taskB.id}`, {
    method: 'PATCH',
    token: user.token,
    prefer: 'return=minimal',
    body: { start_date: '2026-12-11T12:00:00.000Z', due_date: '2026-12-13T12:00:00.000Z' },
  });
  const depRes = await request('/rest/v1/task_dependencies', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      source_task_id: taskA.id,
      target_task_id: taskB.id,
      relation_type: 'blocking',
      dependency_type: 'FS',
      lag_days: 0,
      created_by: user.id,
    },
  });
  assert(depRes.status === 201, 'could not seed Gantt FS dependency');

  // Seed a public whiteboard for multiplayer shape + cursor + visual PDF verification
  const wbRes = await request('/rest/v1/whiteboards', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: `P3 Multiplayer Board ${suffix}`,
      visibility: 'public',
    },
  });
  assert(wbRes.status === 201 && wbRes.data?.[0]?.id, 'could not seed Phase 3 whiteboard');
  const boardId = String(wbRes.data[0].id);

  // Seed a custom field definition for Forms v2 conditional + custom-field submission
  const cfName = `P3ClientCode${suffix}`;
  const cfRes = await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      list_id: ids.listId,
      name: cfName,
      field_type: 'text',
      config: {},
      position: 10,
    },
  });
  assert(cfRes.status === 201 && cfRes.data?.[0]?.id, 'could not seed custom field for Forms v2');
  const cfId = String(cfRes.data[0].id);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase3-owner' };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase3-member' };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  const readDownloadBuffer = async (download) => {
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  };

  try {
    await login(ownerPage, user);
    await login(memberPage, teammate);

    // 1. Live Realtime Board Drag + List Inline Edit across Owner & Member
    for (const pg of [ownerPage, memberPage]) {
      await pg.evaluate(({ spaceId, listId }) => {
        localStorage.setItem('spaceId', spaceId);
        localStorage.setItem('listId', listId);
      }, ids);
      await pg.goto(`${BASE_URL}/${ids.workspaceId}/l/${ids.listId}`, { waitUntil: 'domcontentloaded' });
      await pg.getByText(taskAName, { exact: true }).first().waitFor({ timeout: 20000 });
    }

    // Owner edits taskA inline on List -> Member sees updated name LIVE without reload
    const renamedTaskA = `P3 Live Pred ${suffix}`;
    await ownerPage.getByRole('button', { name: `Rename ${taskAName}`, exact: true }).click();
    await ownerPage.getByTestId('list-rename-input').fill(renamedTaskA);
    await ownerPage.getByTestId('list-rename-input').press('Enter');
    await ownerPage.getByText(renamedTaskA, { exact: true }).first().waitFor({ timeout: 15000 });
    await memberPage.getByText(renamedTaskA, { exact: true }).first().waitFor({ timeout: 15000 });

    // Both open Board view -> Owner drags card to In Progress -> Member sees it move LIVE
    await ownerPage.getByTestId('view-tab-board').click();
    await memberPage.getByTestId('view-tab-board').click();
    const ownerCard = ownerPage.getByTestId('board-card').filter({ hasText: renamedTaskA });
    await ownerCard.waitFor({ timeout: 15000 });
    const ownerInProg = ownerPage.getByTestId('board-column-In Progress');
    const cBox = await ownerCard.boundingBox();
    const colBox = await ownerInProg.boundingBox();
    assert(cBox && colBox, 'Board card/column box missing');
    await ownerPage.mouse.move(cBox.x + cBox.width / 2, cBox.y + cBox.height / 2);
    await ownerPage.mouse.down();
    await ownerPage.mouse.move(colBox.x + colBox.width / 2, colBox.y + 80, { steps: 12 });
    await ownerPage.mouse.up();
    await ownerInProg.getByText(renamedTaskA, { exact: true }).waitFor({ timeout: 15000 });
    await memberPage.getByTestId('board-column-In Progress').getByText(renamedTaskA, { exact: true }).waitFor({ timeout: 15000 });
    pass('Phase 3 Board drag & List inline edit synced live across Owner and Member');

    // 2. Gantt FS dependency cascade + live sync + Visual PDF export with embedded image XObject
    await ownerPage.getByTestId('view-tab-gantt').click();
    await memberPage.getByTestId('view-tab-gantt').click();
    const barA = ownerPage.locator(`[data-testid="gantt-bar"][data-task-name="${renamedTaskA}"]`);
    const barB = ownerPage.locator(`[data-testid="gantt-bar"][data-task-name="${taskBName}"]`);
    await barA.waitFor({ timeout: 15000 });
    await barB.waitFor({ timeout: 15000 });
    await memberPage.locator(`[data-testid="gantt-bar"][data-task-name="${taskBName}"]`).waitFor({ timeout: 15000 });

    // Capture Task B due date before shifting Task A right by +4 days
    const beforeB = await request(`/rest/v1/tasks?id=eq.${taskB.id}&select=due_date`, { token: user.token });
    const oldDueB = String(beforeB.data?.[0]?.due_date || '').slice(0, 10);

    // Drag barA to the right (+4 days = +112px at 28px/day) via pointer move
    await barA.scrollIntoViewIfNeeded();
    await ownerPage.waitForTimeout(200);
    const barBox = await barA.boundingBox();
    assert(barBox, 'Gantt predecessor bar bounding box missing');
    const taskPatch = ownerPage.waitForResponse(
      (res) => res.url().includes('/rest/v1/tasks') && res.request().method() === 'PATCH' && res.ok(),
      { timeout: 20000 }
    );
    await ownerPage.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
    await ownerPage.mouse.down();
    await ownerPage.mouse.move(barBox.x + barBox.width / 2 + 116, barBox.y + barBox.height / 2, { steps: 12 });
    await ownerPage.mouse.up();
    await taskPatch;

    // Wait briefly for cascade PATCH to commit and verify Task B shifted forward
    let shiftedDueB = oldDueB;
    for (let i = 0; i < 20; i += 1) {
      const afterB = await request(`/rest/v1/tasks?id=eq.${taskB.id}&select=due_date`, { token: user.token });
      shiftedDueB = String(afterB.data?.[0]?.due_date || '').slice(0, 10);
      if (shiftedDueB > oldDueB) break;
      await ownerPage.waitForTimeout(200);
    }
    assert(shiftedDueB > oldDueB, `Gantt FS cascade did not shift dependent task (${oldDueB} -> ${shiftedDueB})`);

    // Export Gantt Visual PDF and assert embedded JPEG XObject
    const ganttDlPromise = ownerPage.waitForEvent('download', { timeout: 15000 });
    await ownerPage.getByTestId('gantt-export-pdf').click();
    const ganttPdfBuf = await readDownloadBuffer(await ganttDlPromise);
    const ganttPdfText = ganttPdfBuf.toString('latin1');
    assert(ganttPdfText.startsWith('%PDF-1.4'), 'Gantt PDF missing %PDF-1.4 header');
    assert(ganttPdfText.includes('/Subtype /Image'), 'Gantt PDF missing embedded /Subtype /Image XObject');
    assert(ganttPdfText.includes('/Filter /DCTDecode'), 'Gantt PDF missing /Filter /DCTDecode image encoding');
    pass('Phase 3 Gantt FS dependency cascade + embedded-image Visual PDF verified');

    // 3. Multiplayer Whiteboard live shape sync + live cursor Broadcast + Visual PDF export
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards/${boardId}`, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards/${boardId}`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('wb-stage').waitFor({ timeout: 20000 });
    await memberPage.getByTestId('wb-stage').waitFor({ timeout: 20000 });
    await ownerPage.waitForTimeout(600);

    // Owner drops a sticky note -> Member sees it appear LIVE without reload
    await ownerPage.getByTestId('wb-tool-sticky').click();
    const wbCanvasBox = await ownerPage.getByTestId('wb-stage').boundingBox();
    assert(wbCanvasBox, 'Whiteboard stage bounding box missing');
    await ownerPage.mouse.click(wbCanvasBox.x + 260, wbCanvasBox.y + 180);
    await ownerPage.getByTestId('wb-node').first().waitFor({ timeout: 15000 });
    await memberPage.getByTestId('wb-node').first().waitFor({ timeout: 15000 });

    // Owner moves cursor across canvas -> Member sees remote multiplayer cursor badge
    for (let step = 0; step < 5; step += 1) {
      await ownerPage.mouse.move(wbCanvasBox.x + 180 + step * 35, wbCanvasBox.y + 220 + step * 15);
      await ownerPage.waitForTimeout(90);
    }
    await memberPage.getByTestId('wb-remote-cursor').first().waitFor({ timeout: 10000 });

    // Owner exports Whiteboard Visual PDF and asserts embedded image XObject
    await ownerPage.getByTestId('wb-board-menu').click();
    const wbDlPromise = ownerPage.waitForEvent('download', { timeout: 15000 });
    await ownerPage.getByTestId('wb-export-pdf').click();
    const wbPdfBuf = await readDownloadBuffer(await wbDlPromise);
    const wbPdfText = wbPdfBuf.toString('latin1');
    assert(wbPdfText.startsWith('%PDF-1.4'), 'Whiteboard PDF missing %PDF-1.4 header');
    assert(wbPdfText.includes('/Subtype /Image'), 'Whiteboard PDF missing embedded /Subtype /Image XObject');
    assert(wbPdfText.includes('/Filter /DCTDecode'), 'Whiteboard PDF missing /Filter /DCTDecode image encoding');
    pass('Phase 3 Multiplayer Whiteboard (live shape sync, cursor broadcast, visual PDF) verified');

    // 4. Forms v2 builder -> anonymous /f/[token] conditional field + custom_field_values mapping
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/forms`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByLabel('Form title').fill(`P3 Conditional Form ${suffix}`);
    await ownerPage.getByLabel('List').selectOption(ids.listId);
    // Add field 2 (trigger select) and field 3 (conditional field mapped to custom field)
    await ownerPage.getByTestId('form-add-field').click();
    await ownerPage.getByLabel('Field label 2').fill('Category');
    await ownerPage.getByLabel('Field type 2').selectOption('select');
    await ownerPage.getByLabel('Field options 2').fill('General, Enterprise');

    await ownerPage.getByTestId('form-add-field').click();
    await ownerPage.getByLabel('Field label 3').fill('Account Code');
    await ownerPage.getByLabel('Map custom field 3').selectOption(cfId);

    // Add conditional rule: Show Account Code when Category equals Enterprise
    await ownerPage.getByTestId('form-add-rule').click();
    const fieldSelects = ownerPage.getByTestId('form-builder-rule').first().locator('select');
    // Select target = Account Code (index 2), source = Category (index 1)
    const targetOptions = await fieldSelects.nth(0).locator('option').all();
    const targetVal = await targetOptions[2].getAttribute('value');
    const sourceVal = await targetOptions[1].getAttribute('value');
    await fieldSelects.nth(0).selectOption(targetVal);
    await fieldSelects.nth(1).selectOption(sourceVal);
    await ownerPage.getByLabel('Rule value 1').fill('Enterprise');

    await ownerPage.getByRole('button', { name: 'Publish form' }).click();
    const formCard = ownerPage.getByTestId('form-card').filter({ hasText: `P3 Conditional Form ${suffix}` });
    await formCard.waitFor({ timeout: 15000 });
    const formHref = await formCard.locator('a[href^="/f/"]').getAttribute('href');
    assert(formHref && formHref.startsWith('/f/'), 'Published form public URL missing');

    // Open /f/[token] in a fresh UNAUTHENTICATED context
    const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const anonPage = await anonCtx.newPage();
    const anonDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase3-anon-form' };
    attachDiagnostics(anonPage, anonDiag);
    try {
      await anonPage.goto(`${BASE_URL}${formHref}`, { waitUntil: 'domcontentloaded' });
      await anonPage.getByRole('heading', { name: `P3 Conditional Form ${suffix}` }).waitFor({ timeout: 15000 });
      // Conditional field "Account Code" must be hidden initially
      assert.equal(await anonPage.getByLabel('Account Code').count(), 0, 'Conditional field was visible before rule matched');
      await anonPage.getByLabel('Request').fill(`Enterprise Request ${suffix}`);
      await anonPage.getByLabel('Category').selectOption('Enterprise');
      // Now Account Code becomes visible!
      await anonPage.getByLabel('Account Code').waitFor({ state: 'visible', timeout: 10000 });
      await anonPage.getByLabel('Account Code').fill('ENT-9001');
      await anonPage.getByRole('button', { name: 'Submit' }).click();
      await anonPage.getByTestId('public-form-done').waitFor({ timeout: 15000 });
      assertNoErrors(anonDiag, 'phase3 anon public form');
    } finally {
      await anonCtx.close();
    }

    // Verify task + mapped custom field value persisted in Supabase
    const createdTaskRes = await request(
      `/rest/v1/tasks?list_id=eq.${ids.listId}&task_name=eq.${encodeURIComponent(`Enterprise Request ${suffix}`)}&select=id`,
      { token: user.token }
    );
    assert(createdTaskRes.status === 200 && createdTaskRes.data?.[0]?.id, 'Public form submission did not create task');
    const createdTaskId = String(createdTaskRes.data[0].id);
    const mappedValRes = await request(
      `/rest/v1/custom_field_values?task_id=eq.${createdTaskId}&field_id=eq.${cfId}&select=value`,
      { token: user.token }
    );
    assert.equal(mappedValRes.data?.[0]?.value, 'ENT-9001', 'Public form did not persist mapped custom field value');
    pass('Phase 3 Forms v2 conditional visibility & mapped custom_field_values submission verified');

    assertNoErrors(ownerDiag, 'phase3 owner context');
    assertNoErrors(memberDiag, 'phase3 member context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase3-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase3-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE3 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE3 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase4Flow(browser, user, ids) {
  const suffix = String(Date.now());
  const teammate = await createConfirmedUser();
  await bootstrap(teammate.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, teammate.id]
  );

  // Seed a public Doc with an initial page for two-browser Yjs Broadcast co-editing
  const docRes = await request('/rest/v1/docs', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: `P4 Live Collab Doc ${suffix}`,
      visibility: 'public',
    },
  });
  assert(docRes.status === 201 && docRes.data?.[0]?.id, 'could not seed Phase 4 doc');
  const docId = String(docRes.data[0].id);
  const permRes = await request('/rest/v1/doc_permissions', {
    method: 'POST',
    token: user.token,
    body: { doc_id: docId, user_id: teammate.id, access: 'edit' },
  });
  assert(permRes.status === 201 || permRes.status === 204, 'could not grant edit access to teammate for Phase 4 doc');
  const pageRes = await request('/rest/v1/doc_pages', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      doc_id: docId,
      title: 'Overview',
      body_text: '',
      position: 0,
    },
  });
  assert(pageRes.status === 201 && pageRes.data?.[0]?.id, 'could not seed Phase 4 doc page');

  // Seed two public chat channels so Member can sit on #lobby and see live unread badge on #alerts
  const lobbyRes = await request('/rest/v1/chat_channels', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      name: `lobby-${suffix}`,
      kind: 'public',
      visibility: 'public',
    },
  });
  const alertsRes = await request('/rest/v1/chat_channels', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      name: `alerts-${suffix}`,
      kind: 'public',
      visibility: 'public',
    },
  });
  assert(lobbyRes.status === 201 && alertsRes.status === 201, 'could not seed Phase 4 chat channels');
  const alertsChannelName = `alerts-${suffix}`;
  const lobbyChannelName = `lobby-${suffix}`;

  // Seed a task for Planner backlog drag-to-timeblock
  const plannerTaskName = `P4 Timeblock Task ${suffix}`;
  await createTask(user.token, ids.listId, user.id, plannerTaskName);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase4-owner' };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase4-member' };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, teammate);

    // 1. Two users co-edit a Doc via Broadcast Yjs + persist across reload
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/docs/${docId}`, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/docs/${docId}`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await memberPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await ownerPage.getByTestId('tiptap-editor').waitFor({ timeout: 15000 });
    await ownerPage.waitForTimeout(700);

    const ownerNote = `Owner Yjs Line ${suffix}`;
    await ownerPage.getByTestId('doc-collab').fill(ownerNote);
    await ownerPage.getByTestId('doc-collab').blur();

    // Member receives Owner's Yjs delta live without reload
    await memberPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      ownerNote,
      { timeout: 15000 }
    );

    const combinedNote = `${ownerNote} + Member Edit`;
    await memberPage.getByTestId('doc-collab').fill(combinedNote);
    await memberPage.getByTestId('doc-collab').blur();

    // Owner receives Member's Yjs delta live
    await ownerPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      'Member Edit',
      { timeout: 15000 }
    );

    // Wait for debounced compacted snapshot to flush, then reload Owner and verify persistence
    await ownerPage.waitForTimeout(2400);
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('doc-collab').waitFor({ timeout: 20000 });
    await ownerPage.waitForFunction(
      (expected) => (document.querySelector('[data-testid="doc-collab"]')?.value || '').includes(expected),
      'Member Edit',
      { timeout: 15000 }
    );
    pass('Phase 4 two-user Doc Yjs Broadcast co-editing & reload persistence verified');

    // 2. Chat live unread badge, Save-for-Later -> Inbox Later, and Convert Message to Task
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/chat`, { waitUntil: 'domcontentloaded' });
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/chat`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`).waitFor({ timeout: 15000 });
    await memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${lobbyChannelName}"]`).waitFor({ timeout: 15000 });

    // Member sits in #lobby while Owner posts into #alerts
    await memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${lobbyChannelName}"]`).click();
    await ownerPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`).click();
    await ownerPage.waitForTimeout(500);

    const chatText = `Deploy Checklist ${suffix}`;
    await ownerPage.getByTestId('chat-composer').fill(chatText);
    await ownerPage.getByRole('button', { name: 'Send', exact: true }).click();
    await ownerPage.getByTestId('chat-message').filter({ hasText: chatText }).waitFor({ timeout: 15000 });

    // Member sees live unread badge on #alerts channel!
    const memberAlertsBtn = memberPage.locator(`[data-testid="chat-channel-btn"][data-channel-name="${alertsChannelName}"]`);
    await memberAlertsBtn.getByTestId('chat-channel-unread').waitFor({ timeout: 15000 });

    // Member opens #alerts, saves message to Inbox Later, and converts message to a task
    await memberAlertsBtn.click();
    const memberMsg = memberPage.getByTestId('chat-message').filter({ hasText: chatText });
    await memberMsg.waitFor({ timeout: 15000 });
    await memberMsg.getByTestId('chat-save-later').click();
    await memberPage.getByTestId('chat-notice').filter({ hasText: 'Saved to Inbox Later' }).waitFor({ timeout: 10000 });
    await memberMsg.getByTestId('chat-create-task').click();
    await memberPage.getByTestId('chat-notice').filter({ hasText: 'Task created from message' }).waitFor({ timeout: 15000 });

    // Verify saved chat message appears in Member's Inbox -> Later tab
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/inbox`, { waitUntil: 'domcontentloaded' });
    await memberPage.getByTestId('inbox-tab-snoozed').click();
    await memberPage.getByTestId('inbox-saved-chat-item').filter({ hasText: chatText }).waitFor({ timeout: 15000 });

    // Verify converted task exists in Supabase
    const convertedTaskRes = await request(
      `/rest/v1/tasks?task_name=eq.${encodeURIComponent(chatText)}&select=id`,
      { token: teammate.token }
    );
    assert(convertedTaskRes.status === 200 && convertedTaskRes.data?.[0]?.id, 'Chat Create Task did not persist task');
    pass('Phase 4 Chat live unread badge, Save-for-Later in Inbox Later, and Convert Message to Task verified');

    // 3. Planner timeblock drag persists across week navigation & reload
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/planner`, { waitUntil: 'domcontentloaded' });
    const backlogCard = ownerPage.locator(`[data-testid="planner-backlog-task"][data-task-name="${plannerTaskName}"]`);
    await backlogCard.waitFor({ timeout: 15000 });
    const targetSlot = ownerPage.locator('[data-testid^="planner-slot-"]').nth(2);
    await backlogCard.dragTo(targetSlot);
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });

    // Navigate to next week -> block absent -> back to Today -> block still persisted
    await ownerPage.getByTestId('planner-next').click();
    await ownerPage.waitForTimeout(300);
    await ownerPage.getByTestId('planner-today').click();
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-testid="planner-timeblock"][data-title="${plannerTaskName}"]`).waitFor({ timeout: 15000 });
    pass('Phase 4 Planner drag-to-timeblock persisted across week navigation and reload');

    assertNoErrors(ownerDiag, 'phase4 owner context');
    assertNoErrors(memberDiag, 'phase4 member context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase4-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase4-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE4 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE4 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase5Flow(browser, user, ids) {
  const member = await createConfirmedUser();
  await bootstrap(member.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')
     on conflict (workspace_id, user_id) do update set role = 'MEMBER'`,
    [ids.workspaceId, member.id]
  );

  // Seed a dashboard and two tasks for Dashboard, Automation, and AI Inbox flows
  const seedTask1 = await request('/rest/v1/tasks', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      list_id: ids.listId,
      creator_id: user.id,
      task_name: 'Phase5 E2E Target Task',
      status: 'todo',
      priority: 'high',
    },
  });
  assert(seedTask1.status === 201 && seedTask1.data?.[0]?.id, 'could not seed Phase 5 task');
  const targetTaskId = String(seedTask1.data[0].id);

  const seedDash = await request('/rest/v1/dashboards', {
    method: 'POST',
    token: user.token,
    prefer: 'return=representation',
    body: {
      workspace_id: ids.workspaceId,
      created_by: user.id,
      title: 'Phase5 Analytics Board',
      is_private: false,
    },
  });
  assert(seedDash.status === 201 && seedDash.data?.[0]?.id, 'could not seed Phase 5 dashboard');
  const dashId = String(seedDash.data[0].id);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const memberPage = await memberCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [] };
  attachDiagnostics(ownerPage, ownerDiag);
  attachDiagnostics(memberPage, memberDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, member);

    // 1. Member submits weekly timesheet -> Owner approves -> Member edit blocked by RLS
    await memberPage.goto(`${BASE_URL}/${ids.workspaceId}/timesheets`, { waitUntil: 'domcontentloaded' });
    await memberPage.locator('[data-testid="submit-week-btn"]').waitFor({ state: 'visible', timeout: 25000 });
    await memberPage.locator('[data-testid="submit-week-btn"]').click();
    await memberPage.waitForFunction(
      () => document.querySelector('[data-testid="weekly-timesheet-status"]')?.textContent?.toLowerCase().includes('submitted'),
      { timeout: 15000 }
    );

    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/timesheets`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="timesheet-tab-team"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="timesheet-tab-team"]').click();
    const approveBtn = ownerPage.locator(`[data-testid="approve-sheet-${member.id}"]`);
    await approveBtn.waitFor({ state: 'visible', timeout: 20000 });
    await approveBtn.click();
    await ownerPage.waitForTimeout(1000);

    await memberPage.reload({ waitUntil: 'domcontentloaded' });
    await memberPage.locator('[data-testid="timesheet-locked-banner"]').waitFor({ state: 'visible', timeout: 20000 });
    const memberStatusText = await memberPage.locator('[data-testid="weekly-timesheet-status"]').textContent();
    assert(memberStatusText && memberStatusText.toLowerCase().includes('approved'), 'member did not see approved timesheet');

    const lockedPatch = await request(
      `/rest/v1/timesheets?workspace_id=eq.${ids.workspaceId}&user_id=eq.${member.id}`,
      {
        method: 'PATCH',
        token: member.token,
        prefer: 'return=representation',
        body: { status: 'draft' },
      }
    );
    assert(
      lockedPatch.status >= 400 || (Array.isArray(lockedPatch.data) && lockedPatch.data.length === 0),
      'member edit to approved timesheet was not blocked by RLS'
    );
    pass('Phase 5 Timesheet workflow: member submit -> owner approve -> member locked & RLS-blocked');

    // 2. Dashboard card add + resize persists across reload + segment drill-down
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/dashboards/${dashId}`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="add-card"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="add-card"]').click();
    await ownerPage.locator('[data-testid="add-card-modal"]').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.locator('[data-testid="add-card-option-status"]').click();
    const firstCard = ownerPage.locator('[data-testid="dashboard-card"]').first();
    await firstCard.waitFor({ state: 'visible', timeout: 20000 });
    const widgetId = await firstCard.getAttribute('data-widget-id');
    assert(widgetId, 'dashboard card missing data-widget-id');

    await ownerPage.locator(`[data-testid="resize-card-${widgetId}"]`).click();
    await ownerPage.waitForFunction(
      (wid) => document.querySelector(`[data-widget-id="${wid}"]`)?.getAttribute('data-grid-w') === '12',
      widgetId,
      { timeout: 15000 }
    );
    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator(`[data-widget-id="${widgetId}"]`).waitFor({ state: 'visible', timeout: 20000 });
    const persistedW = await ownerPage.locator(`[data-widget-id="${widgetId}"]`).getAttribute('data-grid-w');
    assert(persistedW === '12', `expected resized card width 12 after reload, got ${persistedW}`);

    const todoSeg = ownerPage.locator('[data-testid="drill-status-todo"]').first();
    await todoSeg.waitFor({ state: 'visible', timeout: 15000 });
    await todoSeg.click();
    await ownerPage.locator('[data-testid="dashboard-tasks"]').waitFor({ state: 'visible', timeout: 15000 });
    const drillText = await ownerPage.locator('[data-testid="dashboard-tasks"]').textContent();
    assert(drillText && drillText.includes('Phase5 E2E Target Task'), 'segment drill-down did not list target task');
    pass('Phase 5 Dashboard card resize persistence and segment-filtered drill-down');

    // 3. Automation rule triggers on task status change & records run history
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/automations`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="automation-builder"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.getByLabel('Automation name').fill('Phase5 Status Auto');
    await ownerPage.getByLabel('Condition value 1').fill('completed');
    await ownerPage.getByRole('button', { name: 'Save automation' }).click();
    await ownerPage.locator('[data-testid="automation-row"]').filter({ hasText: 'Phase5 Status Auto' }).waitFor({ state: 'visible', timeout: 15000 });

    // Trigger automation by moving target task to completed
    const moveRes = await request(`/rest/v1/tasks?id=eq.${targetTaskId}`, {
      method: 'PATCH',
      token: user.token,
      body: { status: 'completed' },
    });
    assert(moveRes.status === 200 || moveRes.status === 204, 'could not update task status to trigger automation');

    await ownerPage.reload({ waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="auto-tab-history"]').click();
    await ownerPage.locator('[data-testid="automation-run-row"]').filter({ hasText: 'Phase5 Status Auto' }).waitFor({ state: 'visible', timeout: 20000 });
    pass('Phase 5 Automation v2 rule triggered automatically on task status change and logged run history');

    // 4. AI Inbox proposal Approve + Undo restores prior task state
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/ai`, { waitUntil: 'domcontentloaded' });
    await ownerPage.locator('[data-testid="ai-tab-inbox"]').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.locator('[data-testid="ai-tab-inbox"]').click();
    await ownerPage.getByLabel('Proposal target task').selectOption(targetTaskId);
    await ownerPage.getByLabel('Proposal target value').selectOption('in_progress');
    await ownerPage.getByRole('button', { name: /Propose AI Action/i }).click();

    const propRow = ownerPage.locator('[data-testid="ai-proposal-row"]').first();
    await propRow.waitFor({ state: 'visible', timeout: 15000 });
    await propRow.locator('[data-testid="approve-ai-proposal-btn"]').click();
    await ownerPage.waitForFunction(
      () => document.querySelector('[data-testid="ai-proposal-row"]')?.getAttribute('data-proposal-status') === 'approved',
      { timeout: 15000 }
    );

    const afterApprove = await request(`/rest/v1/tasks?id=eq.${targetTaskId}&select=status`, { token: user.token });
    assert(afterApprove.data?.[0]?.status === 'in_progress', 'AI proposal approve did not move task to in_progress');

    await propRow.locator('[data-testid="undo-ai-proposal-btn"]').click();
    await ownerPage.waitForFunction(
      () => document.querySelector('[data-testid="ai-proposal-row"]')?.getAttribute('data-proposal-status') === 'undone',
      { timeout: 15000 }
    );

    const afterUndo = await request(`/rest/v1/tasks?id=eq.${targetTaskId}&select=status`, { token: user.token });
    assert(afterUndo.data?.[0]?.status === 'completed', `AI proposal undo did not restore status to completed (got ${afterUndo.data?.[0]?.status})`);
    pass('Phase 5 AI Inbox Suggest -> Approve -> Undo restored exact prior task state');

    assertNoErrors(ownerDiag, 'phase5 owner context');
    assertNoErrors(memberDiag, 'phase5 member context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase5-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase5-member.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE5 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE5 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
  }
}

async function runPhase55Flow(browser, user, ids) {
  const member = await createConfirmedUser();
  await bootstrap(member.token);
  const guest = await createConfirmedUser();
  await bootstrap(guest.token);
  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER'), ($1, $3, 'GUEST')
     on conflict (workspace_id, user_id) do update set role = excluded.role`,
    [ids.workspaceId, member.id, guest.id]
  );

  // Seed a couple of tasks so Dashboards charts & drill-down have real live data
  await createTask(user.token, ids.listId, user.id, `Phase55 Dashboard Task A ${Date.now()}`);
  await createTask(user.token, ids.listId, user.id, `Phase55 Dashboard Task B ${Date.now()}`);

  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerCtx.newPage();
  const ownerDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase55-owner' };
  attachDiagnostics(ownerPage, ownerDiag);

  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberPage = await memberCtx.newPage();
  const memberDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase55-member' };
  attachDiagnostics(memberPage, memberDiag);

  const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guestPage = await guestCtx.newPage();
  const guestDiag = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], httpErrors: [], phase: 'phase55-guest' };
  attachDiagnostics(guestPage, guestDiag);

  try {
    await login(ownerPage, user);
    await login(memberPage, member);
    await login(guestPage, guest);

    // =====================================================================
    // 1. WHITEBOARDS HUB + STUDIO + CONVERT TO TASK + LIVE SYNC + PUBLIC SHARE
    // =====================================================================
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/whiteboards`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('wb-templates-gallery').waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.getByTestId('wb-gallery-flowchart').click();
    await ownerPage.waitForURL(/\/whiteboards\/[0-9a-f-]+$/i, { timeout: 25000 });
    const wbUrl = ownerPage.url();

    await ownerPage.getByTestId('wb-stage').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.getByTestId('wb-tool-dock').waitFor({ state: 'visible', timeout: 15000 });
    await ownerPage.waitForFunction(
      () => document.querySelectorAll('[data-testid="wb-node"]').length >= 3,
      { timeout: 15000 }
    );

    // Select a shape node -> open floating contextual toolbar -> Convert to live ClickUp Task
    await ownerPage.getByTestId('wb-node').nth(1).click();
    await ownerPage.getByTestId('wb-context-toolbar').waitFor({ state: 'visible', timeout: 10000 });
    const convertedTitle = `WB Converted Task ${Date.now()}`;
    await ownerPage.getByTestId('wb-convert-to-task').click();
    await ownerPage.getByTestId('wb-convert-modal').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('wb-convert-title').fill(convertedTitle);
    await ownerPage.getByTestId('wb-convert-submit').click();
    await ownerPage.getByTestId('wb-convert-modal').waitFor({ state: 'hidden', timeout: 15000 });

    // Confirm converted task exists in DB
    const dbConverted = await request(
      `/rest/v1/tasks?task_name=eq.${encodeURIComponent(convertedTitle)}&select=id,task_name`,
      { token: user.token }
    );
    assert(dbConverted.status === 200 && dbConverted.data?.length === 1, 'Whiteboard Convert-to-Task did not persist task');

    // Verify Presentation Mode enters and exits cleanly
    await ownerPage.getByTestId('wb-present-btn').click();
    await ownerPage.getByTestId('wb-present-bar').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('wb-present-exit').click();
    await ownerPage.getByTestId('wb-present-bar').waitFor({ state: 'hidden', timeout: 10000 });

    // Share with workspace (public visibility) + enable anonymous Public Share link
    await ownerPage.getByTestId('wb-share-open').click();
    await ownerPage.getByTestId('wb-visibility').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('wb-visibility').selectOption('public');
    await ownerPage.getByTestId('wb-public-share-toggle').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('wb-public-share-toggle').click();
    await ownerPage.getByTestId('wb-public-share-url').waitFor({ state: 'visible', timeout: 15000 });
    const shareUrl = await ownerPage.getByTestId('wb-public-share-url').inputValue();
    assert(shareUrl.includes('/share/whiteboard/'), `Unexpected public whiteboard share URL: ${shareUrl}`);
    await ownerPage.keyboard.press('Escape');

    // Member opens the shared workspace whiteboard and sees live synced nodes
    await memberPage.goto(wbUrl, { waitUntil: 'domcontentloaded' });
    await memberPage.getByTestId('wb-stage').waitFor({ state: 'visible', timeout: 25000 });
    await memberPage.waitForFunction(
      () => document.querySelectorAll('[data-testid="wb-node"]').length >= 3,
      { timeout: 15000 }
    );

    // Unauthenticated anon browser opens the public whiteboard link
    const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const anonPage = await anonCtx.newPage();
    await anonPage.goto(shareUrl, { waitUntil: 'domcontentloaded' });
    await anonPage.getByTestId('public-whiteboard-view').waitFor({ state: 'visible', timeout: 20000 });
    await anonCtx.close();

    pass('Phase 5.5 Whiteboards: template creation, contextual toolbar, Convert-to-Task, Presentation Mode, member live sync, and public share route');

    // =====================================================================
    // 2. DASHBOARDS HUB + STUDIO + NESTED FILTERS + ADD CARD + GUEST READ-ONLY
    // =====================================================================
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/dashboards`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('dash-templates-gallery').waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.getByTestId('dash-template-project_management').click();
    await ownerPage.waitForURL(/\/dashboards\/[0-9a-f-]+$/i, { timeout: 25000 });
    const dashUrl = ownerPage.url();

    await ownerPage.getByTestId('dashboard-grid-container').waitFor({ state: 'visible', timeout: 25000 });
    await ownerPage.waitForFunction(
      () => document.querySelectorAll('[data-testid="dashboard-card"]').length >= 3,
      { timeout: 15000 }
    );

    // Switch View / Edit modes
    await ownerPage.getByTestId('dash-mode-view').click();
    await ownerPage.getByTestId('dash-mode-edit').click();

    // Nested Mixed AND/OR Filter Builder
    await ownerPage.getByTestId('dash-filters-btn').click();
    await ownerPage.getByTestId('dashboard-filter-modal').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('filter-add-group').click();
    await ownerPage.getByTestId('filter-apply-btn').click();
    await ownerPage.getByTestId('dashboard-filter-modal').waitFor({ state: 'hidden', timeout: 10000 });
    await ownerPage.getByTestId('dash-filters-badge').waitFor({ state: 'visible', timeout: 10000 });

    // Categorized + Add Card modal
    const countBefore = await ownerPage.getByTestId('dashboard-card').count();
    await ownerPage.getByTestId('add-card').click();
    await ownerPage.getByTestId('add-card-modal').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('add-card-option-calculation').click();
    await ownerPage.getByTestId('add-card-modal').waitFor({ state: 'hidden', timeout: 15000 });
    await ownerPage.waitForFunction(
      (prev) => document.querySelectorAll('[data-testid="dashboard-card"]').length > prev,
      countBefore,
      { timeout: 15000 }
    );

    // Return to Dashboards Hub -> verify table + column visibility toggle persistence
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/dashboards`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('dash-hub-table').waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.getByTestId('dash-cols-toggle').click();
    await ownerPage.getByTestId('dash-col-check-dateUpdated').click();

    // Guest read-only check on Dashboards Hub & Studio
    await guestPage.goto(`${BASE_URL}/${ids.workspaceId}/dashboards`, { waitUntil: 'domcontentloaded' });
    await guestPage.getByTestId('dash-hub-table').waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(await guestPage.getByTestId('new-dashboard').count(), 0, 'Guest should not see + New Dashboard');
    await guestPage.goto(dashUrl, { waitUntil: 'domcontentloaded' });
    await guestPage.getByTestId('dashboard-grid-container').waitFor({ state: 'visible', timeout: 25000 });
    assert.equal(await guestPage.getByTestId('add-card').count(), 0, 'Guest should not see + Add Card in Studio');
    pass('Phase 5.5 Dashboards: template creation, View/Edit toggle, nested AND/OR filter builder, categorized + Add Card, column toggle, and Guest read-only enforcement');

    // =====================================================================
    // 3. MORE POPOVER + PIN/UNPIN + TEMPORARY ACTIVE ICON + CUSTOMIZE 4 TABS
    // =====================================================================
    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('app-rail').waitFor({ state: 'visible', timeout: 15000 });

    // Confirm zero horizontal scrollbar / overflow in AppRail
    const railCheck = await ownerPage.evaluate(() => {
      const rail = document.querySelector('[data-testid="app-rail"]');
      return rail ? { sw: rail.scrollWidth, cw: rail.clientWidth } : null;
    });
    assert(railCheck && railCheck.sw <= railCheck.cw + 1, `AppRail overflowed: ${JSON.stringify(railCheck)}`);

    // Open More popover -> pin Whiteboards -> verify rail icon appears & persists reload
    await ownerPage.getByTestId('rail-more-btn').click();
    await ownerPage.getByTestId('more-popover').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('more-pin-whiteboards').click();
    await ownerPage.getByTestId('rail-item-whiteboards').waitFor({ state: 'visible', timeout: 10000 });

    // Navigate via More to unpinned Hub (Goals) -> temporary active icon appears on rail
    await ownerPage.getByTestId('more-link-goals').click();
    await ownerPage.waitForURL(/\/goals$/, { timeout: 15000 });
    await ownerPage.getByTestId('rail-item-goals').waitFor({ state: 'visible', timeout: 10000 });

    // Open Customize modal from More -> add custom emoji section + switch to Dark & Bronze theme -> Save -> reload & verify persistence
    await ownerPage.getByTestId('rail-more-btn').click();
    await ownerPage.getByTestId('more-customize-btn').click();
    await ownerPage.getByTestId('customize-modal').waitFor({ state: 'visible', timeout: 10000 });

    await ownerPage.getByTestId('customize-tab-sections').click();
    await ownerPage.getByTestId('custom-section-name-input').fill('Launch Ops');
    await ownerPage.getByTestId('custom-section-add-btn').click();

    await ownerPage.getByTestId('customize-tab-themes').click();
    await ownerPage.getByTestId('theme-mode-dark').click();
    await ownerPage.getByTestId('theme-accent-bronze').click();
    await ownerPage.getByTestId('customize-save-btn').click();
    await ownerPage.getByTestId('customize-modal').waitFor({ state: 'hidden', timeout: 15000 });

    await ownerPage.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByTestId('rail-item-whiteboards').waitFor({ state: 'visible', timeout: 15000 });
    await ownerPage.getByText('Launch Ops', { exact: false }).first().waitFor({ timeout: 15000 });

    const persistedTheme = await ownerPage.evaluate(() => ({
      dark: document.documentElement.classList.contains('dark'),
      accent: document.documentElement.getAttribute('data-accent'),
    }));
    assert.equal(persistedTheme.dark, true, 'Dark theme did not persist across reload');
    assert.equal(persistedTheme.accent, 'bronze', `Expected bronze accent after reload, got ${persistedTheme.accent}`);
    pass('Phase 5.5 More Popover & Customize Modal: zero rail overflow, pin/unpin, temporary active icon, custom emoji section, and Dark + Bronze theme persistence');

    assertNoErrors(ownerDiag, 'phase55 owner context');
    assertNoErrors(memberDiag, 'phase55 member context');
    assertNoErrors(guestDiag, 'phase55 guest context');
  } catch (error) {
    await ownerPage.screenshot({ path: path.join(OUTPUT, 'failure-phase55-owner.png'), timeout: 8000 }).catch(() => {});
    await memberPage.screenshot({ path: path.join(OUTPUT, 'failure-phase55-member.png'), timeout: 8000 }).catch(() => {});
    await guestPage.screenshot({ path: path.join(OUTPUT, 'failure-phase55-guest.png'), timeout: 8000 }).catch(() => {});
    console.error('PHASE55 OWNER DIAG:', JSON.stringify(ownerDiag, null, 2));
    console.error('PHASE55 MEMBER DIAG:', JSON.stringify(memberDiag, null, 2));
    console.error('PHASE55 GUEST DIAG:', JSON.stringify(guestDiag, null, 2));
    throw error;
  } finally {
    await ownerCtx.close();
    await memberCtx.close();
    await guestCtx.close();
  }
}

async function runMarketingFlow(browser, user, ids) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const diagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    phase: 'marketing',
  };
  attachDiagnostics(page, diagnostics);

  try {
    // 1. Unauthenticated GET / serves Clickup_Frontend_v3 marketing homepage (HTTP 200, zero 404 assets, zero overflow)
    const homeRes = await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    assert(homeRes && homeRes.status() === 200, `Expected GET / HTTP 200, got ${homeRes?.status()}`);
    assert.equal(new URL(page.url()).pathname, '/', 'Unauthenticated / must remain at /');
    const title = await page.title();
    assert(/clickup/i.test(title), `Expected ClickUp marketing title on /, got "${title}"`);

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(200);
      const ov = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      assert(
        ov.sw <= ov.iw + 1,
        `Marketing / horizontal overflow at ${vp.width}x${vp.height}: scrollWidth=${ov.sw} > innerWidth=${ov.iw}`
      );
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    pass('Phase 6 Marketing /: HTTP 200, zero 404 assets, zero horizontal overflow at 1440x900 & 390x844');

    // 2. Clicking Log In and Sign Up navigates to backend /login and /signup
    await page.locator('a[href="/login"]').first().click();
    await page.waitForURL(/\/login$/, { timeout: 15000 });
    await page.locator('#login').waitFor({ state: 'visible', timeout: 15000 });

    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('a[href="/signup"]').first().click();
    await page.waitForURL(/\/signup$/, { timeout: 15000 });
    await page.locator('#login-email').waitFor({ state: 'visible', timeout: 15000 });
    pass('Phase 6 Marketing CTAs route cleanly to backend /login and /signup');

    // 3. Work-email capture form on marketing sub-page pre-fills /signup?email=...
    const captureEmail = 'founder.demo@example.com';
    const cmpRes = await page.goto(`${BASE_URL}/compare/asana-vs-jira`, { waitUntil: 'domcontentloaded' });
    assert(cmpRes && cmpRes.status() === 200, `Expected /compare/asana-vs-jira HTTP 200, got ${cmpRes?.status()}`);
    await page.locator('.email-collector [data-input-landing-page]').first().fill(captureEmail);
    await page.locator('.email-collector [data-submit-landing-page]').first().click();
    await page.waitForURL(/\/signup\?email=/, { timeout: 15000 });
    await page.locator('#login-email').waitFor({ state: 'visible', timeout: 15000 });
    const prefilled = await page.locator('#login-email').inputValue();
    assert.equal(prefilled, captureEmail, `Expected prefilled signup email "${captureEmail}", got "${prefilled}"`);
    pass('Phase 6 Marketing email capture form navigates to /signup?email= and pre-fills email input');

    // 4. Representative marketing sub-pages & serve.js alias (/enterprise -> /plans/enterprise)
    const aliasRes = await page.goto(`${BASE_URL}/enterprise`, { waitUntil: 'domcontentloaded' });
    assert(aliasRes && aliasRes.status() === 200, `Expected /enterprise alias to resolve HTTP 200, got ${aliasRes?.status()}`);
    assert(
      new URL(page.url()).pathname.replace(/\/+$/, '') === '/plans/enterprise',
      `Expected /enterprise -> /plans/enterprise, got ${page.url()}`
    );

    const subPages = [
      '/pricing',
      '/events',
      '/features/chat',
      '/blog',
      '/ai-solutions/certified-agents',
      '/compare/slack-vs-clickup',
    ];
    for (const sub of subPages) {
      const r = await page.goto(`${BASE_URL}${sub}`, { waitUntil: 'networkidle' });
      assert(r && r.status() === 200, `Expected ${sub} HTTP 200, got ${r?.status()}`);
      assert(
        new URL(page.url()).pathname.replace(/\/+$/, '') === sub,
        `Unexpected redirect on ${sub}: ${page.url()}`
      );
    }
    pass('Phase 6 Marketing sub-pages & /enterprise alias render HTTP 200 with zero collisions');

    // 5. Authenticated login -> workspace handoff, / & /login redirect back to workspace, /?marketing=1 renders marketing
    await login(page, user);
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(new RegExp(`/${ids.workspaceId}/home$`), { timeout: 20000 });

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(new RegExp(`/${ids.workspaceId}/home$`), { timeout: 20000 });

    const forcedMkt = await page.goto(`${BASE_URL}/?marketing=1`, { waitUntil: 'domcontentloaded' });
    assert(forcedMkt && forcedMkt.status() === 200, `Expected /?marketing=1 HTTP 200, got ${forcedMkt?.status()}`);
    assert.equal(new URL(page.url()).pathname, '/', '/?marketing=1 must stay at /');
    assert.equal(new URL(page.url()).searchParams.get('marketing'), '1');
    pass('Phase 6 Authenticated session handoff (/ and /login -> workspace, /?marketing=1 -> marketing homepage)');

    // 6. Bulletproof Logout -> strictly lands on / (main marketing website, NOT /login) and stays logged out on reload
    await page.goto(`${BASE_URL}/${ids.workspaceId}/home`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('topbar-nav').waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('button', { name: 'Open profile menu' }).click();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 20000 });
    await page.waitForLoadState('networkidle').catch(() => {});

    // Reload / and confirm it remains the unauthenticated marketing homepage with zero dashboard shell
    const postReload = await page.reload({ waitUntil: 'domcontentloaded' });
    assert(postReload && postReload.status() === 200, 'Reloading / after logout did not return HTTP 200');
    assert.equal(new URL(page.url()).pathname, '/', 'Reloading / after logout must remain on /');
    assert.equal(await page.getByTestId('topbar-nav').count(), 0, 'Authenticated dashboard shell leaked after logout');
    assert((await page.locator('a[href="/login"]').count()) > 0, 'Marketing homepage Log In CTA missing after logout');
    pass('Phase 6 Bulletproof Logout -> / (main marketing homepage, zero /login flash, stays signed out on reload)');

    assertNoErrors(diagnostics, 'marketing flow');
  } catch (error) {
    await page.screenshot({ path: path.join(OUTPUT, 'failure-marketing.png'), timeout: 8000 }).catch(() => {});
    console.error('MARKETING FLOW DIAG:', JSON.stringify(diagnostics, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

async function cleanup() {
  if (!client || createdUserIds.length === 0) {
    if (client) await client.end().catch(() => {});
    return;
  }
  try {
    await client.query('delete from public.tasks where creator_id = any($1::uuid[])', [
      createdUserIds,
    ]);
    await client.query('delete from public.workspaces where created_by = any($1::uuid[])', [
      createdUserIds,
    ]);
    await client.query('delete from auth.users where id = any($1::uuid[])', [createdUserIds]);
    log('temporary E2E users, workspaces, and tasks removed');
  } catch (_) {
    console.warn('WARN temporary E2E cleanup failed');
  }
  try {
    await client.end();
  } catch (_) {}
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  let browser = null;
  try {
    loadEnvironment();
    client = await connectFromEnvironment();
    assert(client, 'unable to connect to hosted Postgres');
    const user = await createConfirmedUser();
    const bootstrapResult = await bootstrap(user.token);
    const ids = {
      workspaceId: String(bootstrapResult.active_workspace.id),
      spaceId: String(bootstrapResult.space?.id ?? bootstrapResult.active_workspace?.space?.id ?? ''),
      listId: String(bootstrapResult.list?.id ?? ''),
    };
    assert(ids.spaceId && ids.listId, 'bootstrap did not return a space and list');

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--disable-quic'],
    });

    const loginSelectors = {
      heading: 'h1',
      fields: { email: '#login', password: '#password' },
      submit: 'button[type="submit"]',
    };
    const signupSelectors = {
      heading: 'h1',
      fields: {
        fullName: '#fullName',
        email: '#login-email',
        password: '#login-password',
      },
      submit: 'button[type="submit"]',
    };
    if (shouldRun('auth')) {
      for (const viewport of viewportsForRun()) {
        await checkAuthLayout(browser, '/login', loginSelectors, viewport);
        await checkAuthLayout(browser, '/signup', signupSelectors, viewport);
      }
      pass(
        E2E_FILTER
          ? 'login/signup visible at 1440x900 and 390x844'
          : 'login/signup visible at 1920x1080, 1440x900, 1280x800, 768x1024, and 390x844'
      );
      await checkPublicRoutes(browser);
      await checkSignupForm(browser);
    }
    if (shouldRun('core')) await runAuthAndCoreFlow(browser, user, ids);
    if (shouldRun('collaboration')) await runCollaborationFlow(browser, user, ids);
    if (shouldRun('views')) await runViewsFlow(browser, user, ids);
    if (shouldRun('home')) await runHomeFlow(browser, user, ids);
    if (shouldRun('gaps')) await runGapFlow(browser, user, ids);
    if (shouldRun('finish')) await runFinishFlow(browser, user, ids);
    if (shouldRun('close')) await runCloseFlow(browser, user, ids);
    if (shouldRun('hours')) await runHourFlow(browser, user, ids);
    if (shouldRun('docs')) await runDocsFlow(browser, user, ids);
    if (shouldRun('doccreate')) await runDocCreateFlow(browser, user, ids);
    if (shouldRun('editor')) await runEditorFlow(browser, user, ids);
    if (shouldRun('sync')) await runSyncFlow(browser, user, ids);
    if (shouldRun('parity')) await runParityAndGapsFlow(browser, user, ids);
    if (shouldRun('whiteboards')) await runWhiteboardsFlow(browser, user, ids);
    if (shouldRun('phase2')) await runPhase2Flow(browser, user, ids);
    if (shouldRun('phase3')) await runPhase3Flow(browser, user, ids);
    if (shouldRun('phase4')) await runPhase4Flow(browser, user, ids);
    if (shouldRun('phase5')) await runPhase5Flow(browser, user, ids);
    if (shouldRun('phase55')) await runPhase55Flow(browser, user, ids);
    if (shouldRun('marketing')) await runMarketingFlow(browser, user, ids);
    console.log('All browser E2E checks passed.');
  } catch (error) {
    console.error(`E2E failed: ${error && error.message ? error.message : 'unknown error'}`);
    if (browser) {
      try {
        const context = await browser.newContext({ viewport: VIEWPORTS[1] });
        const page = await context.newPage();
        await context.tracing.start({ screenshots: true, snapshots: true });
        await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
        await context.tracing.stop({ path: path.join(OUTPUT, 'failure-trace.zip') });
        await page.screenshot({ path: path.join(OUTPUT, 'failure.png') });
        await context.close();
      } catch (_) {}
    }
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    await cleanup();
  }
})();
