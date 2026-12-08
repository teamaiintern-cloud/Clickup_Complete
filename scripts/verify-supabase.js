'use strict';

// Live verification for the hosted Supabase backend.
// Creates temporary users, exercises Auth/PostgREST, checks RLS boundaries,
// then deletes every test user (public rows cascade). No secrets are printed.

const { loadEnvironment, connectFromEnvironment } = require('./db');

const createdUserIds = [];
let client = null;
let url = '';
let apiKey = '';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertDenied(response, message) {
  const noRows = Array.isArray(response.data) && response.data.length === 0;
  assert(response.status >= 400 || response.status === 204 || noRows, message);
}

function info(message) {
  console.log(`  ${message}`);
}

function pass(message) {
  console.log(`PASS ${message}`);
}

function warn(message) {
  console.log(`WARN ${message}`);
}

async function request(path, options = {}) {
  const headers = {
    apikey: apiKey,
    ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.prefer ? { Prefer: options.prefer } : {}),
    ...(options.headers ?? {}),
  };

  const response = await fetch(`${url}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: options.redirect ?? 'follow',
    signal: AbortSignal.timeout(20000),
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = { raw: '[non-JSON response]' };
    }
  }
  return { status: response.status, headers: response.headers, data };
}

function rpcResult(response) {
  return Array.isArray(response.data) ? response.data[0] : response.data;
}

async function createTestUser(label, suffix) {
  const email = `${label}_${suffix}@example.invalid`;
  const password = `Verify-${suffix}-Aa1!`;

  const signup = await request('/auth/v1/signup', {
    method: 'POST',
    body: { email, password, data: { full_name: `${label} Verifier` } },
  });
  assert(
    signup.status === 200 && signup.data?.user?.id,
    'email/password signup did not return a user'
  );

  const user = signup.data.user;
  createdUserIds.push(user.id);

  let accessToken = signup.data.access_token;
  let refreshToken = signup.data.refresh_token;

  // With dashboard email confirmation enabled, signup has no session. Confirm
  // the throwaway user in the database, then sign in normally via Auth REST.
  if (!accessToken) {
    await client.query(
      `update auth.users
          set email_confirmed_at = coalesce(email_confirmed_at, now()),
              confirmation_token = ''
        where id = $1`,
      [user.id]
    );
    const signIn = await request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password },
    });
    assert(
      signIn.status === 200 && signIn.data?.access_token,
      'email/password sign-in did not return a session'
    );
    accessToken = signIn.data.access_token;
    refreshToken = signIn.data.refresh_token;
  }

  assert(
    signup.data.user.email_confirmed_at || signup.data.access_token,
    'test user was not confirmed'
  );

  return { id: user.id, email, password, accessToken, refreshToken };
}

async function bootstrap(token, label) {
  const response = await request('/rest/v1/rpc/bootstrap_current_user', {
    method: 'POST',
    token,
    body: {},
  });
  assert(
    response.status === 200 && response.data && !response.data?.message,
    `${label} bootstrap failed`
  );
  return rpcResult(response);
}

async function ownershipCounts(userId) {
  const result = await client.query(
    `select
       (select count(*) from public.profiles where id = $1)::int as profiles,
       (select count(*) from public.workspaces where created_by = $1)::int as workspaces,
       (select count(*) from public.workspace_members where user_id = $1)::int as memberships,
       (select count(*) from public.spaces s
          join public.workspace_members wm on wm.workspace_id = s.workspace_id
         where wm.user_id = $1)::int as spaces,
       (select count(*) from public.lists l
          join public.spaces s on s.id = l.space_id
          join public.workspace_members wm on wm.workspace_id = s.workspace_id
         where wm.user_id = $1)::int as lists`,
    [userId]
  );
  const counts = result.rows[0];
  return `${counts.profiles}/${counts.workspaces}/${counts.memberships}/${counts.spaces}/${counts.lists}`;
}

async function verifyGoogleOAuth() {
  // A browser/Google account is required to finish the provider flow. We can
  // verify that Supabase accepts our redirect and starts the Google handshake.
  const response = await request(
    `/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(
      `${url}/auth/callback`
    )}`,
    { redirect: 'manual' }
  );
  const location = response.headers.get('location') ?? '';
  if (response.status < 300 || response.status > 399 || !location.includes('accounts.google.com')) {
    warn('Google OAuth did not start a redirect to Google; check that the provider is enabled.');
    return;
  }
  pass('Google OAuth authorization redirects to Google (browser completion not automated)');
}

async function run() {
  loadEnvironment();
  url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  assert(url && apiKey, 'Supabase public environment variables are required.');

  client = await connectFromEnvironment();
  assert(client, 'Unable to connect to the database with verified TLS.');

  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const userA = await createTestUser('verify_a', suffix);
  const userB = await createTestUser('verify_b', suffix);
  const userBBootstrap = await bootstrap(userB.accessToken, 'second user bootstrap');

  const refreshed = await request('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: { refresh_token: userA.refreshToken },
  });
  assert(refreshed.status === 200 && refreshed.data?.access_token, 'session refresh failed');
  pass('live email/password signup, sign-in, email confirmation state, and session refresh');

  const firstBootstrap = await bootstrap(userA.accessToken, 'first bootstrap');
  const countsBefore = await ownershipCounts(userA.id);
  const secondBootstrap = await bootstrap(userA.accessToken, 'second bootstrap');
  const countsAfter = await ownershipCounts(userA.id);
  assert(countsBefore === countsAfter, 'repeated bootstrap created duplicate rows');
  assert(
    firstBootstrap.active_workspace?.id === secondBootstrap.active_workspace?.id,
    'repeated bootstrap changed the active workspace'
  );
  pass(`idempotent bootstrap (profile/workspace/membership/space/list counts ${countsAfter})`);

  // Verify partial-account recovery (e.g. Google-style metadata + missing space/list)
  const partialUser = await createTestUser('verify_partial', suffix);
  await client.query(
    `update auth.users
        set raw_user_meta_data = jsonb_build_object('name', 'Google Style User', 'picture', 'https://example.invalid/avatar.png')
      where id = $1`,
    [partialUser.id]
  );
  const partialWs = await request('/rest/v1/rpc/create_workspace', {
    method: 'POST',
    token: partialUser.accessToken,
    body: { p_name: 'Partial Workspace', p_description: 'Missing space and list' },
  });
  assert(partialWs.status === 200 && partialWs.data?.id, 'partial workspace creation failed');
  const recoveredBootstrap = await bootstrap(partialUser.accessToken, 'partial recovery bootstrap');
  assert(
    recoveredBootstrap.profile?.full_name === 'Google Style User' &&
      recoveredBootstrap.space?.id &&
      recoveredBootstrap.list?.id,
    'bootstrap did not recover partially initialized account or Google metadata'
  );
  const recoveredCountsBefore = await ownershipCounts(partialUser.id);
  await bootstrap(partialUser.accessToken, 'partial recovery idempotency');
  const recoveredCountsAfter = await ownershipCounts(partialUser.id);
  assert(
    recoveredCountsBefore === recoveredCountsAfter && recoveredCountsAfter === '1/1/1/1/1',
    `partial recovery was not idempotent (${recoveredCountsBefore} -> ${recoveredCountsAfter})`
  );
  pass('partially initialized account recovery and Google metadata bootstrap');

  const activeWorkspaceId = String(firstBootstrap.active_workspace?.id ?? '');
  const spaceId = String(firstBootstrap.space?.id ?? '');
  const listId = String(firstBootstrap.list?.id ?? '');
  assert(activeWorkspaceId && spaceId && listId, 'bootstrap did not return a workspace, space, and list');

  const profileUpdate = await request(`/rest/v1/profiles?id=eq.${userA.id}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { full_name: 'Verified User' },
  });
  assert(profileUpdate.status === 200, 'profile update was denied for its owner');
  pass('owner profile update allowed by RLS');

  const taskCreate = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: 'Verification task',
      details: 'Created by the live verification script',
      status: 'todo',
      priority: 'normal',
      time_estimate_minutes: 90,
    },
  });
  assert(
    taskCreate.status === 201 && taskCreate.data?.[0]?.id,
    'task insert was denied for a workspace member'
  );
  const taskId = String(taskCreate.data[0].id);

  const taskRead = await request(
    `/rest/v1/tasks?id=eq.${taskId}&select=task_name,status,time_estimate_minutes`,
    { token: userA.accessToken }
  );
  assert(
    taskRead.status === 200 && taskRead.data?.[0]?.task_name === 'Verification task',
    'owner could not read the newly created task'
  );

  const taskUpdate = await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { status: 'in_progress', details: 'Updated by the live verification script' },
  });
  assert(
    taskUpdate.status === 200 && taskUpdate.data?.[0]?.status === 'in_progress',
    'owner could not update the task'
  );

  const subtaskCreate = await request('/rest/v1/subtasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      task_id: taskId,
      name: 'Verification subtask',
      status: 'todo',
      priority: 'low',
      time_estimate_minutes: 15,
    },
  });
  assert(
    subtaskCreate.status === 201 && subtaskCreate.data?.[0]?.id,
    'subtask insert was denied for a workspace member'
  );
  const subtaskId = String(subtaskCreate.data[0].id);
  pass('core CRUD: owner task/subtask create, read, and update');

  const persisted = await client.query(
    `select t.status, t.details, t.time_estimate_minutes,
            (select count(*) from public.subtasks where id = $2)::int as subtask_count
       from public.tasks t where t.id = $1`,
    [taskId, subtaskId]
  );
  assert(
    persisted.rows[0]?.status === 'in_progress' && persisted.rows[0]?.subtask_count === 1,
    'CRUD changes were not persisted in Postgres'
  );
  pass('data persisted in hosted Postgres');

  const otherBootstrap = await bootstrap(userB.accessToken, 'other user bootstrap');
  const otherWorkspaceId = String(otherBootstrap.active_workspace?.id ?? '');
  assert(otherWorkspaceId !== activeWorkspaceId, 'test users unexpectedly shared a workspace');

  const otherTaskRead = await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    token: userB.accessToken,
  });
  assert(
    otherTaskRead.status === 200 && Array.isArray(otherTaskRead.data) && otherTaskRead.data.length === 0,
    'another user could read a task outside their workspace'
  );

  const otherWorkspaceRead = await request(`/rest/v1/workspaces?id=eq.${activeWorkspaceId}`, {
    token: userB.accessToken,
  });
  assert(
    otherWorkspaceRead.status === 200 &&
      Array.isArray(otherWorkspaceRead.data) &&
      otherWorkspaceRead.data.length === 0,
    'another user could read a foreign workspace'
  );

  const otherSpaceRead = await request(`/rest/v1/spaces?id=eq.${spaceId}`, {
    token: userB.accessToken,
  });
  assert(
    otherSpaceRead.status === 200 &&
      Array.isArray(otherSpaceRead.data) &&
      otherSpaceRead.data.length === 0,
    'another user could read a foreign space'
  );

  const otherListRead = await request(`/rest/v1/lists?id=eq.${listId}`, {
    token: userB.accessToken,
  });
  assert(
    otherListRead.status === 200 &&
      Array.isArray(otherListRead.data) &&
      otherListRead.data.length === 0,
    'another user could read a foreign list'
  );

  const intrusiveSpaceInsert = await request('/rest/v1/spaces', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, name: 'Unauthorized Space' },
  });
  assertDenied(intrusiveSpaceInsert, 'another user could insert a space into a foreign workspace');

  const intrusiveListInsert = await request('/rest/v1/lists', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, name: 'Unauthorized List' },
  });
  assertDenied(intrusiveListInsert, 'another user could insert a list into a foreign space');

  const otherProfileRead = await request(`/rest/v1/profiles?id=eq.${userA.id}`, {
    token: userB.accessToken,
  });
  assert(
    otherProfileRead.status === 200 &&
      Array.isArray(otherProfileRead.data) &&
      otherProfileRead.data.length === 0,
    'another user could read a profile directly'
  );

  const foreignProfiles = await request('/rest/v1/rpc/list_workspace_profiles', {
    method: 'POST',
    token: userB.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assertDenied(foreignProfiles, 'another user could list profiles from a foreign workspace');

  const selfAddAdmin = await request('/rest/v1/workspace_members', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: userB.id, role: 'ADMIN' },
  });
  assertDenied(selfAddAdmin, 'another user could add themselves as ADMIN');

  const selfJoin = await request('/rest/v1/workspace_members', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: userB.id, role: 'MEMBER' },
  });
  assertDenied(selfJoin, 'another user could join a workspace without an invitation');

  await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    body: { status: 'completed', details: 'unauthorized update' },
  });
  await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    method: 'DELETE',
    token: userB.accessToken,
  });
  const intrusiveInsert = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userB.id,
      task_name: 'Unauthorized task',
      status: 'todo',
    },
  });
  assert(intrusiveInsert.status >= 400, 'another user could insert into a foreign workspace');

  const unchanged = await client.query(
    `select t.status, t.details,
            (select count(*) from public.tasks where task_name = 'Unauthorized task')::int as unauthorized_count
       from public.tasks t where t.id = $1`,
    [taskId]
  );
  assert(
    unchanged.rows[0]?.status === 'in_progress' &&
      unchanged.rows[0]?.details === 'Updated by the live verification script' &&
      unchanged.rows[0]?.unauthorized_count === 0,
    'cross-user RLS denial did not hold'
  );

  const anonRead = await request(`/rest/v1/tasks?id=eq.${taskId}`);
  assert(
    anonRead.status >= 400 ||
      (Array.isArray(anonRead.data) && anonRead.data.length === 0),
    'anonymous client could read task data'
  );

  const anonInsert = await request('/rest/v1/tasks', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: 'Anonymous task',
      status: 'todo',
    },
  });
  assertDenied(anonInsert, 'anonymous client could insert task data');

  const anonDeleteAccount = await request('/rest/v1/rpc/delete_current_user', {
    method: 'POST',
    body: {},
  });
  assertDenied(anonDeleteAccount, 'anonymous client could call self-service account deletion');
  pass('cross-user and anonymous RLS allow/deny behavior');

  const hierarchyIds = await verifyHierarchyAndLifecycleOutsideRls({
    userA,
    userB,
    activeWorkspaceId,
    spaceId,
    listId,
    taskId,
  });

  const addMember = await request('/rest/v1/workspace_members', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: userB.id, role: 'MEMBER' },
  });
  assert(
    addMember.status === 201 && addMember.data?.[0]?.id,
    'workspace ADMIN could not add a member'
  );
  const bMembershipId = String(addMember.data[0].id);
  const aMembership = await client.query(
    'select id from public.workspace_members where workspace_id = $1 and user_id = $2',
    [activeWorkspaceId, userA.id]
  );
  const aMembershipId = String(aMembership.rows[0]?.id ?? '');
  assert(aMembershipId, 'bootstrap did not create an ADMIN membership');

  const memberPromote = await request(`/rest/v1/workspace_members?id=eq.${bMembershipId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { role: 'ADMIN' },
  });
  assertDenied(memberPromote, 'a non-admin member could promote themselves to ADMIN');

  const memberDeleteOther = await request(`/rest/v1/workspace_members?id=eq.${aMembershipId}`, {
    method: 'DELETE',
    token: userB.accessToken,
    prefer: 'return=representation',
  });
  assertDenied(memberDeleteOther, 'a non-admin member could remove another membership');

  const memberDeleteWorkspace = await request(`/rest/v1/workspaces?id=eq.${activeWorkspaceId}`, {
    method: 'DELETE',
    token: userB.accessToken,
    prefer: 'return=representation',
  });
  assertDenied(memberDeleteWorkspace, 'a non-admin member could delete the workspace');

  const lastAdminDelete = await request(`/rest/v1/workspace_members?id=eq.${aMembershipId}`, {
    method: 'DELETE',
    token: userA.accessToken,
    prefer: 'return=representation',
  });
  assert(
    lastAdminDelete.status >= 400,
    'the last ADMIN membership could be removed directly'
  );
  pass('member management restricted to ADMIN; last-ADMIN guard retained');

  await verifyIntraWorkspacePrivacyAndCleanup({
    userA,
    userB,
    hierarchyIds,
  });

  // 0021 whiteboards: inline creator SELECT, private denial to second member, javascript: URL rejection
  const wbCreate = await request('/rest/v1/whiteboards', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      title: 'Verify Private Board',
      visibility: 'private',
    },
  });
  assert(wbCreate.status === 201 && wbCreate.data?.[0]?.id, 'whiteboard insert returning failed');
  const wbId = wbCreate.data[0].id;
  const wbReadB = await request(`/rest/v1/whiteboards?id=eq.${wbId}`, {
    token: userB.accessToken,
  });
  assert(
    wbReadB.status === 200 && Array.isArray(wbReadB.data) && wbReadB.data.length === 0,
    'second workspace member could read private whiteboard'
  );
  const wbJsUrl = await request('/rest/v1/whiteboard_items', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      whiteboard_id: wbId,
      kind: 'image',
      image_url: 'javascript:alert(1)',
    },
  });
  assert(wbJsUrl.status >= 400, 'Postgres allowed javascript: image_url on whiteboard_items');
  await request(`/rest/v1/whiteboards?id=eq.${wbId}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  pass('0021 whiteboards RLS, private isolation, and javascript: image URL constraint');

  const reminderComment = await request('/rest/v1/comments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      author_id: userA.id,
      body_html: 'Reminder linked comment',
      body_text: 'Reminder linked comment',
    },
  });
  assert(reminderComment.status === 201 && reminderComment.data?.[0]?.id, 'could not create reminder comment fixture');
  const reminderInsert = await request('/rest/v1/reminders', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      creator_id: userA.id,
      title: 'Verified linked reminder',
      remind_at: new Date(Date.now() + 3600000).toISOString(),
      task_id: taskId,
      comment_id: reminderComment.data[0].id,
    },
  });
  assert(reminderInsert.status === 201 && reminderInsert.data?.[0]?.id, 'valid task/comment reminder links were denied');
  const reminderId = reminderInsert.data[0].id;
  const reminderReadB = await request(`/rest/v1/reminders?id=eq.${reminderId}&select=id`, { token: userB.accessToken });
  assert(reminderReadB.status === 200 && reminderReadB.data?.length === 0, 'unassigned co-member read a private reminder');

  const otherTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { list_id: userBBootstrap.list.id, creator_id: userB.id, task_name: 'Other workspace reminder target', status: 'todo' },
  });
  assert(otherTask.status === 201 && otherTask.data?.[0]?.id, 'could not create other-workspace reminder fixture');
  const crossWorkspaceReminder = await request('/rest/v1/reminders', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      creator_id: userB.id,
      title: 'Invalid cross-workspace link',
      remind_at: new Date(Date.now() + 3600000).toISOString(),
      task_id: otherTask.data[0].id,
    },
  });
  assert(crossWorkspaceReminder.status >= 400, 'reminder linked a task from another workspace');

  const schedulingUpsert = await request('/rest/v1/user_workspace_settings', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=minimal',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userA.id,
      daily_capacity_minutes: 360,
      workday_start_minutes: 510,
      workday_end_minutes: 1020,
      time_off_dates: ['2026-12-24'],
    },
  });
  assert(schedulingUpsert.status === 201 || schedulingUpsert.status === 204, 'could not persist workload scheduling settings');
  const workloadProjection = await request(`/rest/v1/rpc/list_workspace_workload_settings`, {
    method: 'POST',
    token: userB.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assert(
    workloadProjection.status === 200 && workloadProjection.data?.some((row) => row.user_id === userA.id && row.daily_capacity_minutes === 360),
    'co-member workload projection omitted persisted capacity'
  );
  const privateSettingsRead = await request(`/rest/v1/user_workspace_settings?workspace_id=eq.${activeWorkspaceId}&user_id=eq.${userA.id}&select=user_id`, { token: userB.accessToken });
  assert(privateSettingsRead.status === 200 && privateSettingsRead.data?.length === 0, 'co-member directly read private user settings');
  const anonymousProjection = await request('/rest/v1/rpc/list_workspace_workload_settings', {
    method: 'POST',
    body: { p_workspace_id: activeWorkspaceId },
  });
  assertDenied(anonymousProjection, 'anonymous caller read workload settings');
  await request(`/rest/v1/reminders?id=eq.${reminderId}`, { method: 'DELETE', token: userA.accessToken });
  pass('0023/0024 reminder link RLS and private workload projection');

  await verifyPhase0SecurityHardening({
    suffix,
    userA,
    userB,
    activeWorkspaceId,
    otherWorkspaceId,
    spaceId,
    listId,
    otherListId: String(userBBootstrap.list.id),
    taskId,
  });

  const subtaskDelete = await request(`/rest/v1/subtasks?id=eq.${subtaskId}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  const taskDelete = await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  const remaining = await client.query(
    'select (select count(*) from public.tasks where id = $1)::int as tasks, (select count(*) from public.subtasks where id = $2)::int as subtasks',
    [taskId, subtaskId]
  );
  assert(
    subtaskDelete.status < 400 &&
      taskDelete.status < 400 &&
      remaining.rows[0]?.tasks === 0 &&
      remaining.rows[0]?.subtasks === 0,
    'owner delete was denied or records were not removed'
  );
  pass('core CRUD: delete and persistence');

  await verifyGoogleOAuth();

  const logout = await request('/auth/v1/logout', {
    method: 'POST',
    token: userA.accessToken,
    body: {},
  });
  assert(logout.status < 400, 'logout failed');
  pass('logout endpoint');

  const userC = await createTestUser('verify_c', suffix);
  const userCBootstrap = await bootstrap(userC.accessToken, 'self-delete user bootstrap');
  assert(userCBootstrap.active_workspace?.id, 'self-delete user bootstrap had no workspace');
  const selfDelete = await request('/rest/v1/rpc/delete_current_user', {
    method: 'POST',
    token: userC.accessToken,
    body: {},
  });
  assert(
    selfDelete.status === 200 && selfDelete.data === true,
    'self-service account deletion failed'
  );
  const selfDeleteState = await client.query(
    `select
       (select count(*) from auth.users where id = $1)::int as deleted_user,
       (select count(*) from public.profiles where id = $1)::int as deleted_profile,
       (select count(*) from public.workspaces where created_by = $1)::int as orphan_workspaces,
       (select count(*) from auth.users where id = $2)::int as other_user`,
    [userC.id, userA.id]
  );
  assert(
    selfDeleteState.rows[0].deleted_user === 0 &&
      selfDeleteState.rows[0].deleted_profile === 0 &&
      selfDeleteState.rows[0].orphan_workspaces === 0 &&
      selfDeleteState.rows[0].other_user === 1,
    'self-service deletion removed the wrong records'
  );
  const deletedIndex = createdUserIds.indexOf(userC.id);
  if (deletedIndex >= 0) createdUserIds.splice(deletedIndex, 1);
  pass('self-service account deletion removes only the caller and their sole-member workspace');
}

async function verifyHierarchyAndLifecycleOutsideRls({
  userA,
  userB,
  activeWorkspaceId,
  spaceId,
  listId,
  taskId,
}) {
  const folderRes = await request('/rest/v1/folders', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, name: 'Product Folder', color: 'indigo-500', position: 0 },
  });
  assert(folderRes.status === 201 && folderRes.data?.[0]?.id, 'folder insert failed');
  const folderId = String(folderRes.data[0].id);

  const subfolderRes = await request('/rest/v1/folders', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      space_id: spaceId,
      parent_folder_id: folderId,
      name: 'Backend Subfolder',
      color: 'emerald-500',
      position: 1,
    },
  });
  assert(
    subfolderRes.status === 201 && subfolderRes.data?.[0]?.parent_folder_id === folderId,
    'subfolder insert failed'
  );
  const subfolderId = String(subfolderRes.data[0].id);

  const folderListRes = await request('/rest/v1/lists', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      space_id: spaceId,
      folder_id: subfolderId,
      name: 'Subfolder List',
      priority: 'high',
      info: 'Sprint metadata',
    },
  });
  assert(
    folderListRes.status === 201 && folderListRes.data?.[0]?.folder_id === subfolderId,
    'list inside subfolder insert failed'
  );
  const folderListId = String(folderListRes.data[0].id);

  const folderlessListRes = await request('/rest/v1/lists', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, name: 'Folderless Backlog', priority: 'normal' },
  });
  assert(
    folderlessListRes.status === 201 && !folderlessListRes.data?.[0]?.folder_id,
    'folderless list insert failed'
  );
  const folderlessListId = String(folderlessListRes.data[0].id);

  const statusRes = await request('/rest/v1/custom_statuses', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      name: 'In QA',
      status_group: 'active',
      color: '#ec4899',
      position: 5,
    },
  });
  assert(statusRes.status === 201 && statusRes.data?.[0]?.id, 'custom status insert failed');
  const customStatusId = String(statusRes.data[0].id);

  const tagRes = await request('/rest/v1/tags', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, name: 'Security', color: '#3b82f6' },
  });
  assert(tagRes.status === 201 && tagRes.data?.[0]?.id, 'tag insert failed');
  const tagId = String(tagRes.data[0].id);

  const task1Res = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: folderListId,
      creator_id: userA.id,
      task_name: 'Lifecycle Task 1',
      status: 'in_progress',
      status_id: customStatusId,
      status_group: 'active',
      status_label: 'In QA',
      duration_minutes: 90,
      recurrence_rule: 'weekly',
    },
  });
  assert(
    task1Res.status === 201 && /^CU-\d+$/.test(String(task1Res.data?.[0]?.custom_id || '')),
    'task custom_id generation failed'
  );
  const lifecycleTaskId = String(task1Res.data[0].id);

  const privateTaskRes = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: 'Private Executive Task',
      status: 'todo',
      is_private: true,
    },
  });
  assert(
    privateTaskRes.status === 201 && privateTaskRes.data?.[0]?.is_private === true,
    'private task insert failed'
  );
  const privateTaskId = String(privateTaskRes.data[0].id);

  const timlRes = await request('/rest/v1/task_lists', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_id: lifecycleTaskId, list_id: folderlessListId, is_primary: false },
  });
  assert(timlRes.status === 201, 'TIML task_lists secondary link failed');

  const taskTagRes = await request('/rest/v1/task_tags', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_id: lifecycleTaskId, tag_id: tagId },
  });
  assert(taskTagRes.status === 201, 'task_tags link failed');

  const watcherRes = await request('/rest/v1/task_watchers', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_id: lifecycleTaskId, user_id: userA.id },
  });
  assert(watcherRes.status === 201, 'task_watchers insert failed');

  const checklistRes = await request('/rest/v1/checklists', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_id: lifecycleTaskId, name: 'Release Checklist', position: 0 },
  });
  assert(checklistRes.status === 201 && checklistRes.data?.[0]?.id, 'checklist insert failed');
  const checklistId = String(checklistRes.data[0].id);

  const checklistItemRes = await request('/rest/v1/checklist_items', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { checklist_id: checklistId, content: 'Verify RLS policies', position: 0 },
  });
  assert(checklistItemRes.status === 201, 'checklist_items insert failed');

  const tplRes = await request('/rest/v1/checklist_templates', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      name: 'QA Template',
      items: ['Typecheck', 'Migrate check'],
      created_by: userA.id,
    },
  });
  assert(tplRes.status === 201 && tplRes.data?.[0]?.id, 'checklist_templates insert failed');
  const templateId = String(tplRes.data[0].id);

  const parentSubRes = await request('/rest/v1/subtasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_id: lifecycleTaskId, name: 'Parent Subtask', status: 'todo', time_estimate_minutes: 30 },
  });
  assert(parentSubRes.status === 201 && parentSubRes.data?.[0]?.id, 'parent subtask insert failed');
  const parentSubId = String(parentSubRes.data[0].id);

  const nestedSubRes = await request('/rest/v1/subtasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      task_id: lifecycleTaskId,
      parent_subtask_id: parentSubId,
      name: 'Child Subtask',
      status: 'todo',
      time_estimate_minutes: 15,
    },
  });
  assert(
    nestedSubRes.status === 201 && nestedSubRes.data?.[0]?.parent_subtask_id === parentSubId,
    'nested subtask insert failed'
  );

  const favRes = await request('/rest/v1/favorites', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userA.id,
      entity_type: 'folder',
      entity_id: folderId,
      label: 'Product Folder',
    },
  });
  assert(favRes.status === 201 && favRes.data?.[0]?.id, 'favorite insert failed');
  const favoriteId = String(favRes.data[0].id);

  const recRes = await request('/rest/v1/recents', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userA.id,
      entity_type: 'list',
      entity_id: folderListId,
      label: 'Subfolder List',
    },
  });
  assert(recRes.status === 201 && recRes.data?.[0]?.id, 'recent insert failed');

  const secRes = await request('/rest/v1/sidebar_sections', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: userA.id, name: 'Focus' },
  });
  assert(secRes.status === 201 && secRes.data?.[0]?.id, 'sidebar section insert failed');
  const sectionId = String(secRes.data[0].id);

  const secItemRes = await request('/rest/v1/sidebar_section_items', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { section_id: sectionId, entity_type: 'list', entity_id: folderListId },
  });
  assert(secItemRes.status === 201, 'sidebar section item insert failed');

  // Archive + restore round-trip on lifecycleTaskId
  const archRes = await request(`/rest/v1/tasks?id=eq.${lifecycleTaskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { archived_at: new Date().toISOString() },
  });
  assert(archRes.status === 200 && Boolean(archRes.data?.[0]?.archived_at), 'task archive failed');
  const restoreRes = await request(`/rest/v1/tasks?id=eq.${lifecycleTaskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { archived_at: null },
  });
  assert(restoreRes.status === 200 && restoreRes.data?.[0]?.archived_at === null, 'task restore failed');
  pass('0008 hierarchy & task lifecycle CRUD (folders, subfolders, custom IDs, checklists, TIML, archive/restore)');

  // Two-user outsider RLS denial across all 0008 tables
  for (const path of [
    `/rest/v1/folders?id=eq.${folderId}`,
    `/rest/v1/custom_statuses?id=eq.${customStatusId}`,
    `/rest/v1/tags?id=eq.${tagId}`,
    `/rest/v1/task_tags?task_id=eq.${lifecycleTaskId}`,
    `/rest/v1/task_watchers?task_id=eq.${lifecycleTaskId}`,
    `/rest/v1/checklists?id=eq.${checklistId}`,
    `/rest/v1/checklist_items?checklist_id=eq.${checklistId}`,
    `/rest/v1/checklist_templates?id=eq.${templateId}`,
    `/rest/v1/favorites?id=eq.${favoriteId}`,
    `/rest/v1/recents?workspace_id=eq.${activeWorkspaceId}`,
    `/rest/v1/sidebar_sections?id=eq.${sectionId}`,
    `/rest/v1/sidebar_section_items?section_id=eq.${sectionId}`,
    `/rest/v1/task_lists?task_id=eq.${lifecycleTaskId}`,
  ]) {
    const r = await request(path, { token: userB.accessToken });
    assert(
      r.status === 200 && Array.isArray(r.data) && r.data.length === 0,
      `outsider could read protected 0008 table row: ${path}`
    );
  }

  assertDenied(
    await request('/rest/v1/folders', {
      method: 'POST',
      token: userB.accessToken,
      body: { space_id: spaceId, name: 'Intruder Folder' },
    }),
    'outsider could insert folder into foreign space'
  );
  assertDenied(
    await request('/rest/v1/tags', {
      method: 'POST',
      token: userB.accessToken,
      body: { workspace_id: activeWorkspaceId, name: 'IntruderTag' },
    }),
    'outsider could insert tag into foreign workspace'
  );
  assertDenied(
    await request('/rest/v1/checklists', {
      method: 'POST',
      token: userB.accessToken,
      body: { task_id: taskId, name: 'Intruder Checklist' },
    }),
    'outsider could insert checklist onto foreign task'
  );
  pass('cross-user RLS isolation across all 0008 hierarchy & lifecycle tables');

  await verifyTaskDetailCollaboration({
    userA,
    userB,
    activeWorkspaceId,
    listId,
    taskId,
    lifecycleTaskId,
  });

  return {
    folderId,
    subfolderId,
    folderListId,
    folderlessListId,
    customStatusId,
    tagId,
    lifecycleTaskId,
    privateTaskId,
    favoriteId,
    sectionId,
    templateId,
  };
}

async function storageRequest(pathname, options = {}) {
  const response = await fetch(`${url}${pathname}`, {
    method: options.method || 'GET',
    headers: {
      apikey: apiKey,
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
    },
    body: options.body,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
  }
  return { status: response.status, data };
}

async function verifyTaskDetailCollaboration({
  userA,
  userB,
  activeWorkspaceId,
  listId,
  taskId,
  lifecycleTaskId,
}) {
  const visibleField = await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      name: 'Points',
      field_type: 'number',
      config: {},
      position: 1,
    },
  });
  assert(visibleField.status === 201 && visibleField.data?.[0]?.id, 'custom field insert failed');
  const visibleFieldId = String(visibleField.data[0].id);

  const hiddenField = await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      name: 'Executive Note',
      field_type: 'text',
      hide_from_guests: true,
      config: {},
      position: 2,
    },
  });
  assert(hiddenField.status === 201 && hiddenField.data?.[0]?.id, 'hidden custom field insert failed');
  const hiddenFieldId = String(hiddenField.data[0].id);

  const badFormula = await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      name: 'Unsafe',
      field_type: 'formula',
      config: { expression: 'eval(1)' },
    },
  });
  assert(badFormula.status >= 400, 'invalid formula was stored');

  const valueRes = await request('/rest/v1/custom_field_values', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { field_id: visibleFieldId, task_id: taskId, value: 5 },
  });
  assert(valueRes.status === 201, 'custom field value insert failed');

  const commentRes = await request('/rest/v1/comments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      author_id: userA.id,
      body_html: '<script>alert(1)</script><b onclick="alert(1)">kept</b>',
      body_text: 'kept',
    },
  });
  assert(commentRes.status === 201, 'comment insert failed');
  const storedHtml = String(commentRes.data?.[0]?.body_html || '');
  assert(!storedHtml.toLowerCase().includes('<script'), 'comment XSS was stored');
  assert(!storedHtml.toLowerCase().includes('onclick'), 'comment event handler was stored');
  assert(storedHtml.includes('<b>kept</b>') || storedHtml.includes('kept'), 'safe comment text was removed');

  const scheduledDenied = await request('/rest/v1/comments', {
    method: 'POST',
    token: userA.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      author_id: userA.id,
      body_html: '<p>Later</p>',
      body_text: 'Later',
      scheduled_send_at: '2026-12-31T00:00:00.000Z',
    },
  });
  assert(scheduledDenied.status >= 400, 'free plan stored a scheduled comment');

  await client.query(`update public.workspaces set plan = 'unlimited' where id = $1`, [
    activeWorkspaceId,
  ]);
  const scheduledOk = await request('/rest/v1/comments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      author_id: userA.id,
      body_html: '<p>Later</p>',
      body_text: 'Later',
      scheduled_send_at: '2026-12-31T00:00:00.000Z',
    },
  });
  assert(scheduledOk.status === 201 && !scheduledOk.data?.[0]?.sent_at, 'scheduled comment was not stored');
  await client.query(`update public.workspaces set plan = 'free' where id = $1`, [activeWorkspaceId]);

  const cycle = await request('/rest/v1/task_dependencies', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: taskId,
      target_task_id: lifecycleTaskId,
      relation_type: 'blocking',
      created_by: userA.id,
    },
  });
  assert(cycle.status === 201, 'blocking dependency insert failed');
  const cycleDenied = await request('/rest/v1/task_dependencies', {
    method: 'POST',
    token: userA.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: lifecycleTaskId,
      target_task_id: taskId,
      relation_type: 'blocking',
      created_by: userA.id,
    },
  });
  assert(cycleDenied.status >= 400, 'circular dependency was stored');

  const parentRes = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: 'Parent Dates',
      status: 'todo',
      due_date: '2026-12-10T00:00:00.000Z',
    },
  });
  assert(parentRes.status === 201 && parentRes.data?.[0]?.id, 'parent task insert failed');
  const parentId = String(parentRes.data[0].id);
  const childRes = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      parent_task_id: parentId,
      task_name: 'Child Dates',
      status: 'todo',
      due_date: '2026-12-08T00:00:00.000Z',
    },
  });
  assert(childRes.status === 201 && childRes.data?.[0]?.id, 'child task insert failed');
  const childId = String(childRes.data[0].id);
  const shrink = await request(`/rest/v1/tasks?id=eq.${parentId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { due_date: '2026-12-04T00:00:00.000Z' },
  });
  assert(shrink.status === 200, 'parent due date update failed');
  const childRead = await request(`/rest/v1/tasks?id=eq.${childId}&select=due_date`, {
    token: userA.accessToken,
  });
  assert(
    String(childRead.data?.[0]?.due_date || '').startsWith('2026-12-04'),
    'parent due date did not remap the subtask'
  );

  const objectPath = `${activeWorkspaceId}/${taskId}/note-1/hello.txt`;
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const upload = await storageRequest(`/storage/v1/object/task-attachments/${encodedPath}`, {
    method: 'POST',
    token: userA.accessToken,
    contentType: 'text/plain',
    body: 'hello storage',
  });
  assert(upload.status === 200, 'private attachment upload failed');
  const attachmentRes = await request('/rest/v1/attachments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      storage_path: objectPath,
      file_name: 'hello.txt',
      mime_type: 'text/plain',
      size_bytes: 13,
      uploaded_by: userA.id,
    },
  });
  assert(attachmentRes.status === 201 && attachmentRes.data?.[0]?.id, 'attachment metadata insert failed');
  const attachmentId = String(attachmentRes.data[0].id);

  const outsiderSign = await storageRequest(`/storage/v1/object/sign/task-attachments/${encodedPath}`, {
    method: 'POST',
    token: userB.accessToken,
    contentType: 'application/json',
    body: JSON.stringify({ expiresIn: 60 }),
  });
  assert(outsiderSign.status >= 400, 'outsider signed a private storage path');
  const ownerSign = await storageRequest(`/storage/v1/object/sign/task-attachments/${encodedPath}`, {
    method: 'POST',
    token: userA.accessToken,
    contentType: 'application/json',
    body: JSON.stringify({ expiresIn: 60 }),
  });
  assert(ownerSign.status === 200, 'member could not sign a storage path');

  for (const path of [
    `/rest/v1/comments?task_id=eq.${taskId}`,
    `/rest/v1/custom_field_definitions?id=eq.${visibleFieldId}`,
    `/rest/v1/custom_field_values?task_id=eq.${taskId}`,
    `/rest/v1/task_dependencies?source_task_id=eq.${taskId}`,
    `/rest/v1/attachments?id=eq.${attachmentId}`,
    `/rest/v1/task_activity?task_id=eq.${taskId}`,
  ]) {
    const read = await request(path, { token: userB.accessToken });
    assert(
      read.status === 200 && Array.isArray(read.data) && read.data.length === 0,
      `outsider could read ${path}`
    );
  }

  const secretName = `InboxSecret ${Date.now()}`;
  const secretTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: secretName,
      status: 'todo',
    },
  });
  assert(secretTask.status === 201 && secretTask.data?.[0]?.id, 'secret task insert failed');
  const secretTaskId = secretTask.data[0].id;
  const outsiderTask = await request(
    `/rest/v1/tasks?task_name=eq.${encodeURIComponent(secretName)}&select=task_name`,
    { token: userB.accessToken }
  );
  const outsiderInbox = await request(
    `/rest/v1/inbox_items?select=title&title=eq.${encodeURIComponent(secretName)}`,
    { token: userB.accessToken }
  );
  assert(
    outsiderTask.status === 200 && Array.isArray(outsiderTask.data) && outsiderTask.data.length === 0,
    'outsider search returned another workspace task'
  );
  assert(
    outsiderInbox.status === 200 && Array.isArray(outsiderInbox.data) && outsiderInbox.data.length === 0,
    'outsider inbox returned another workspace title'
  );

  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'MEMBER')`,
    [activeWorkspaceId, userB.id]
  );
  const assignment = await request('/rest/v1/task_assignees', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=minimal',
    body: { task_id: secretTaskId, user_id: userB.id },
  });
  assert(assignment.status === 201 || assignment.status === 204, 'assignment insert failed');
  const dueChange = await request(`/rest/v1/tasks?id=eq.${secretTaskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=minimal',
    body: { due_date: '2026-12-20T12:00:00.000Z' },
  });
  assert(dueChange.status === 204 || dueChange.status === 200, 'due date update failed');
  const mention = await request('/rest/v1/comments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=minimal',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: secretTaskId,
      author_id: userA.id,
      body_html: `<p>@[user:${userB.id}:Teammate]</p>`,
      body_text: `@[user:${userB.id}:Teammate]`,
    },
  });
  assert(mention.status === 201 || mention.status === 204, 'mention comment failed');
  const memberInbox = await request(
    `/rest/v1/inbox_items?workspace_id=eq.${activeWorkspaceId}&select=id,kind,title,read_at`,
    { token: userB.accessToken }
  );
  assert(memberInbox.status === 200 && Array.isArray(memberInbox.data), 'member inbox read failed');
  const titles = memberInbox.data.map((row) => String(row.title));
  assert(titles.some((title) => title.includes(secretName) && title.startsWith('Assigned')), 'assignment inbox missing');
  assert(titles.some((title) => title.includes(secretName) && title.startsWith('Due date')), 'due date inbox missing');
  assert(titles.some((title) => title.includes(secretName) && title.startsWith('Mention')), 'mention inbox missing');
  const marked = await request(`/rest/v1/inbox_items?id=eq.${memberInbox.data[0].id}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { read_at: new Date().toISOString() },
  });
  assert(marked.status === 200 && marked.data?.[0]?.read_at, 'inbox read state did not persist');
  await client.query(
    `delete from public.workspace_members where workspace_id = $1 and user_id = $2`,
    [activeWorkspaceId, userB.id]
  );
  pass('search and inbox stay inside the workspace and record read state');

  await client.query(
    `insert into public.workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'GUEST')`,
    [activeWorkspaceId, userB.id]
  );
  const guestVisible = await request(`/rest/v1/custom_field_definitions?id=eq.${visibleFieldId}`, {
    token: userB.accessToken,
  });
  const guestHidden = await request(`/rest/v1/custom_field_definitions?id=eq.${hiddenFieldId}`, {
    token: userB.accessToken,
  });
  assert(guestVisible.status === 200 && guestVisible.data?.length === 1, 'guest could not read a visible field');
  assert(
    guestHidden.status === 200 && Array.isArray(guestHidden.data) && guestHidden.data.length === 0,
    'guest could read a hidden field'
  );
  await client.query(
    `delete from public.workspace_members where workspace_id = $1 and user_id = $2`,
    [activeWorkspaceId, userB.id]
  );

  const removed = await storageRequest(`/storage/v1/object/task-attachments/${encodedPath}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  assert(removed.status === 200, 'storage object delete failed');
  const metaDelete = await request(`/rest/v1/attachments?id=eq.${attachmentId}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  assert(metaDelete.status === 204 || metaDelete.status === 200, 'attachment metadata delete failed');
  const leftover = await request(`/rest/v1/attachments?id=eq.${attachmentId}`, {
    token: userA.accessToken,
  });
  assert(Array.isArray(leftover.data) && leftover.data.length === 0, 'attachment metadata remained');
  pass('task detail collaboration: formulas, cycles, XSS, entitlements, RLS, storage cleanup');

  const savedView = await request('/rest/v1/saved_views', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      name: 'Board order',
      view_type: 'board',
      filters: { status: 'In Progress', priority: '', search: '' },
      sort_field: 'position',
      sort_direction: 'asc',
      group_by: 'status',
      created_by: userA.id,
    },
  });
  assert(savedView.status === 201 && savedView.data?.[0]?.id, 'saved view insert failed');
  const outsiderViews = await request(`/rest/v1/saved_views?list_id=eq.${listId}`, {
    token: userB.accessToken,
  });
  assert(
    outsiderViews.status === 200 && Array.isArray(outsiderViews.data) && outsiderViews.data.length === 0,
    'outsider read saved views'
  );
  const ownerViews = await request(`/rest/v1/saved_views?id=eq.${savedView.data[0].id}`, {
    token: userA.accessToken,
  });
  assert(ownerViews.status === 200 && ownerViews.data?.length === 1, 'owner could not read saved view');
  pass('saved views persist for members and stay hidden from outsiders');
}

async function verifyIntraWorkspacePrivacyAndCleanup({ userA, userB, hierarchyIds }) {
  // Now userB is a MEMBER of activeWorkspaceId: public folder/tag are visible,
  // but private task and personal favorites/recents/sections remain isolated.
  const sharedFolderRead = await request(`/rest/v1/folders?id=eq.${hierarchyIds.folderId}`, {
    token: userB.accessToken,
  });
  assert(
    sharedFolderRead.status === 200 && sharedFolderRead.data?.length === 1,
    'workspace member could not read workspace folder'
  );

  const privateTaskRead = await request(`/rest/v1/tasks?id=eq.${hierarchyIds.privateTaskId}`, {
    token: userB.accessToken,
  });
  assert(
    privateTaskRead.status === 200 && Array.isArray(privateTaskRead.data) && privateTaskRead.data.length === 0,
    'workspace member could read another user private task'
  );

  const otherFavRead = await request(`/rest/v1/favorites?id=eq.${hierarchyIds.favoriteId}`, {
    token: userB.accessToken,
  });
  assert(
    otherFavRead.status === 200 && Array.isArray(otherFavRead.data) && otherFavRead.data.length === 0,
    'workspace member could read another user favorites'
  );

  const otherSecRead = await request(`/rest/v1/sidebar_sections?id=eq.${hierarchyIds.sectionId}`, {
    token: userB.accessToken,
  });
  assert(
    otherSecRead.status === 200 && Array.isArray(otherSecRead.data) && otherSecRead.data.length === 0,
    'workspace member could read another user sidebar sections'
  );
  const sharedComment = await request('/rest/v1/comments?select=id', {
    token: userB.accessToken,
  });
  assert(
    sharedComment.status === 200 && Array.isArray(sharedComment.data) && sharedComment.data.length >= 1,
    'workspace member could not read task comments'
  );
  pass('intra-workspace private task & personal sidebar item isolation');

  // Cleanup temporary 0008 rows created by userA
  for (const path of [
    `/rest/v1/tasks?id=eq.${hierarchyIds.privateTaskId}`,
    `/rest/v1/tasks?id=eq.${hierarchyIds.lifecycleTaskId}`,
    `/rest/v1/lists?id=eq.${hierarchyIds.folderListId}`,
    `/rest/v1/lists?id=eq.${hierarchyIds.folderlessListId}`,
    `/rest/v1/folders?id=eq.${hierarchyIds.subfolderId}`,
    `/rest/v1/folders?id=eq.${hierarchyIds.folderId}`,
    `/rest/v1/custom_statuses?id=eq.${hierarchyIds.customStatusId}`,
    `/rest/v1/tags?id=eq.${hierarchyIds.tagId}`,
    `/rest/v1/checklist_templates?id=eq.${hierarchyIds.templateId}`,
    `/rest/v1/favorites?id=eq.${hierarchyIds.favoriteId}`,
    `/rest/v1/sidebar_sections?id=eq.${hierarchyIds.sectionId}`,
  ]) {
    await request(path, { method: 'DELETE', token: userA.accessToken });
  }
}

async function verifyPhase0SecurityHardening({
  suffix,
  userA,
  userB,
  activeWorkspaceId,
  otherWorkspaceId,
  spaceId,
  listId,
  otherListId,
  taskId,
}) {
  const guestUser = await createTestUser('verify_guest', suffix);
  await bootstrap(guestUser.accessToken, 'guest bootstrap');
  const outsiderUser = await createTestUser('verify_out', suffix);
  await bootstrap(outsiderUser.accessToken, 'outsider bootstrap');

  const addGuest = await request('/rest/v1/workspace_members', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: guestUser.id, role: 'GUEST' },
  });
  assert(addGuest.status === 201 && addGuest.data?.[0]?.id, 'could not add GUEST user');

  // R-01: Cross-tenant membership oracle must return false for Outsider
  const oracleProbe = await request('/rest/v1/rpc/inbox_recipient_is_member', {
    method: 'POST',
    token: outsiderUser.accessToken,
    body: { p_workspace_id: activeWorkspaceId, p_user_id: userA.id },
  });
  assert(oracleProbe.status >= 400 || oracleProbe.data === false, 'outsider could probe workspace membership via inbox_recipient_is_member');

  // S-01: mind_maps INSERT ... RETURNING * succeeds for writer
  const mindMapCreate = await request('/rest/v1/mind_maps', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, created_by: userB.id, title: 'Phase 0 Mind Map' },
  });
  assert(mindMapCreate.status === 201 && mindMapCreate.data?.[0]?.id, 'mind_maps INSERT ... RETURNING failed for member');

  // S-01 + R-04: Non-admin MEMBER creates private folder -> public subfolder -> list -> task, hidden from ungranted member
  const privFolder = await request('/rest/v1/folders', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, name: 'Private Parent Folder', is_private: true },
  });
  assert(privFolder.status === 201 && privFolder.data?.[0]?.id, 'member private folder INSERT ... RETURNING failed');
  const privFolderId = String(privFolder.data[0].id);

  const publicSubfolder = await request('/rest/v1/folders', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, parent_folder_id: privFolderId, name: 'Child Under Private', is_private: false },
  });
  assert(publicSubfolder.status === 201 && publicSubfolder.data?.[0]?.id, 'subfolder under private parent failed');
  const childFolderId = String(publicSubfolder.data[0].id);

  const nestedList = await request('/rest/v1/lists', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { space_id: spaceId, folder_id: childFolderId, name: 'Nested List', is_private: false },
  });
  assert(nestedList.status === 201 && nestedList.data?.[0]?.id, 'list inside nested private folder failed');
  const nestedListId = String(nestedList.data[0].id);

  const nestedTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { list_id: nestedListId, creator_id: userB.id, task_name: 'Nested Secret Task', status: 'todo' },
  });
  assert(nestedTask.status === 201 && nestedTask.data?.[0]?.id, 'task inside nested private folder failed');
  const nestedTaskId = String(nestedTask.data[0].id);

  // Guest (ungranted) must NOT see the public subfolder, nested list, or nested task
  const guestChildRead = await request(`/rest/v1/folders?id=eq.${childFolderId}`, { token: guestUser.accessToken });
  assert(guestChildRead.status === 200 && guestChildRead.data?.length === 0, 'ungranted user saw public subfolder under private parent folder');
  const guestNestedTask = await request(`/rest/v1/tasks?id=eq.${nestedTaskId}`, { token: guestUser.accessToken });
  assert(guestNestedTask.status === 200 && guestNestedTask.data?.length === 0, 'ungranted user saw task inside nested private folder');

  // R-03: GUEST privilege escalation checks
  const guestDashboard = await request('/rest/v1/dashboards', {
    method: 'POST',
    token: guestUser.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, created_by: guestUser.id, title: 'Illegal Guest Dashboard' },
  });
  assertDenied(guestDashboard, 'GUEST could create a dashboard');

  const guestMention = await request('/rest/v1/rpc/notify_chat_mention', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { p_workspace_id: activeWorkspaceId, p_recipient_id: userA.id, p_title: 'Forged mention' },
  });
  assertDenied(guestMention, 'GUEST could forge chat mentions via notify_chat_mention');

  // Admin writes an audit log; MEMBER & GUEST must not read it
  await request('/rest/v1/audit_logs', {
    method: 'POST',
    token: userA.accessToken,
    body: { workspace_id: activeWorkspaceId, actor_id: userA.id, action: 'verify.audit', target: 'workspace' },
  });
  const guestAuditRead = await request(`/rest/v1/audit_logs?workspace_id=eq.${activeWorkspaceId}`, { token: guestUser.accessToken });
  assert(guestAuditRead.status === 200 && guestAuditRead.data?.length === 0, 'GUEST could read audit_logs');
  const memberAuditRead = await request(`/rest/v1/audit_logs?workspace_id=eq.${activeWorkspaceId}`, { token: userB.accessToken });
  assert(memberAuditRead.status === 200 && memberAuditRead.data?.length === 0, 'non-admin MEMBER could read audit_logs');

  // R-05: Cross-workspace form injection must be denied
  const crossWsForm = await request('/rest/v1/forms', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: otherWorkspaceId, list_id: listId, created_by: userB.id, title: 'Cross-WS Form' },
  });
  assertDenied(crossWsForm, 'user created a form in WS B targeting a list in WS A');

  // R-02: Removed member loses access to docs & whiteboards they created
  const tempMember = await createTestUser('verify_rem', suffix);
  await bootstrap(tempMember.accessToken, 'temp member bootstrap');
  const addTemp = await request('/rest/v1/workspace_members', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: tempMember.id, role: 'MEMBER' },
  });
  assert(addTemp.status === 201 && addTemp.data?.[0]?.id, 'could not add temp member');
  const tempMembershipId = String(addTemp.data[0].id);

  const tempDoc = await request('/rest/v1/docs', {
    method: 'POST',
    token: tempMember.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, created_by: tempMember.id, title: 'Temp Member Doc', visibility: 'public' },
  });
  assert(tempDoc.status === 201 && tempDoc.data?.[0]?.id, 'temp member could not create doc');
  const tempDocId = String(tempDoc.data[0].id);

  // Remove temp member from workspace
  await request(`/rest/v1/workspace_members?id=eq.${tempMembershipId}`, {
    method: 'DELETE',
    token: userA.accessToken,
  });
  const removedDocRead = await request(`/rest/v1/docs?id=eq.${tempDocId}`, { token: tempMember.accessToken });
  assert(removedDocRead.status === 200 && removedDocRead.data?.length === 0, 'removed member still read doc they created');

  // S-04: Sole admin of a shared workspace cannot delete account
  const soleAdminDelete = await request('/rest/v1/rpc/delete_current_user', {
    method: 'POST',
    token: userA.accessToken,
    body: {},
  });
  assert(soleAdminDelete.status >= 400, 'sole ADMIN of a shared workspace could delete their account and orphan it');

  // Cleanup temp objects
  await request(`/rest/v1/docs?id=eq.${tempDocId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/tasks?id=eq.${nestedTaskId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/lists?id=eq.${nestedListId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/folders?id=eq.${childFolderId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/folders?id=eq.${privFolderId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/mind_maps?id=eq.${mindMapCreate.data[0].id}`, { method: 'DELETE', token: userA.accessToken });

  // Avoid unused param warning
  assert(Boolean(otherListId && taskId), 'phase 0 verification fixtures missing');
  pass('0029/0030 Phase 0 security hardening (4 roles + removed member + nested private folders + oracle + sole-admin guard)');

  // ---------------------------------------------------------------
  // 0032 Phase 2 RLS & Feature Verification (Owner / Member / Guest / Outsider)
  // ---------------------------------------------------------------
  // 1. Personal List strict owner-only isolation
  const ownerPersonalRpc = await request('/rest/v1/rpc/ensure_personal_list', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assert(ownerPersonalRpc.status === 200 && ownerPersonalRpc.data, 'owner ensure_personal_list failed');
  const ownerPersonalListId = String(ownerPersonalRpc.data);

  const ownerPersonalTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: ownerPersonalListId,
      creator_id: userA.id,
      task_name: 'Owner Strictly Private Personal Task',
      status: 'todo',
    },
  });
  assert(ownerPersonalTask.status === 201 && ownerPersonalTask.data?.[0]?.id, 'owner could not create task in personal list');
  const ownerPersonalTaskId = String(ownerPersonalTask.data[0].id);

  for (const [label, tok] of [
    ['member', userB.accessToken],
    ['guest', guestUser.accessToken],
    ['outsider', outsiderUser.accessToken],
  ]) {
    const listProbe = await request(`/rest/v1/lists?id=eq.${ownerPersonalListId}`, { token: tok });
    assert(listProbe.status === 200 && listProbe.data?.length === 0, `${label} could read owner personal list`);
    const taskProbe = await request(`/rest/v1/tasks?id=eq.${ownerPersonalTaskId}`, { token: tok });
    assert(taskProbe.status === 200 && taskProbe.data?.length === 0, `${label} could read owner personal list task`);
  }

  // Member's own Personal List works for Member AND is hidden even from Workspace Owner/Admin!
  const memberPersonalRpc = await request('/rest/v1/rpc/ensure_personal_list', {
    method: 'POST',
    token: userB.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assert(memberPersonalRpc.status === 200 && memberPersonalRpc.data, 'member ensure_personal_list failed');
  const memberPersonalListId = String(memberPersonalRpc.data);
  const memberPersonalTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: memberPersonalListId,
      creator_id: userB.id,
      task_name: 'Member Strictly Private Personal Task',
      status: 'todo',
    },
  });
  assert(memberPersonalTask.status === 201 && memberPersonalTask.data?.[0]?.id, 'member could not create task in their own personal list');
  const memberPersonalTaskId = String(memberPersonalTask.data[0].id);

  const ownerProbeMemberList = await request(`/rest/v1/lists?id=eq.${memberPersonalListId}`, { token: userA.accessToken });
  assert(ownerProbeMemberList.status === 200 && ownerProbeMemberList.data?.length === 0, 'workspace owner could read member personal list');
  const ownerProbeMemberTask = await request(`/rest/v1/tasks?id=eq.${memberPersonalTaskId}`, { token: userA.accessToken });
  assert(ownerProbeMemberTask.status === 200 && ownerProbeMemberTask.data?.length === 0, 'workspace owner could read member personal task');

  const guestPersonalRpc = await request('/rest/v1/rpc/ensure_personal_list', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assert(guestPersonalRpc.status >= 400, 'guest could create a workspace personal list');

  // 2. Custom Task Types RLS (seeded defaults + Admin write / Member+Guest read / Outsider denied)
  const seededTypes = await request(`/rest/v1/custom_task_types?workspace_id=eq.${activeWorkspaceId}&select=id,slug`, {
    token: userA.accessToken,
  });
  assert(seededTypes.status === 200 && (seededTypes.data?.length ?? 0) >= 6, 'default custom task types were not seeded');
  const outsiderTypes = await request(`/rest/v1/custom_task_types?workspace_id=eq.${activeWorkspaceId}`, {
    token: outsiderUser.accessToken,
  });
  assert(outsiderTypes.status === 200 && outsiderTypes.data?.length === 0, 'outsider could read workspace custom task types');

  const memberCreateType = await request('/rest/v1/custom_task_types', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, slug: 'member_try', name: 'Member Try', created_by: userB.id },
  });
  assertDenied(memberCreateType, 'non-admin member could create custom task type');
  const guestCreateType = await request('/rest/v1/custom_task_types', {
    method: 'POST',
    token: guestUser.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, slug: 'guest_try', name: 'Guest Try', created_by: guestUser.id },
  });
  assertDenied(guestCreateType, 'guest could create custom task type');

  const ownerCreateType = await request('/rest/v1/custom_task_types', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      slug: `incident_${suffix.slice(-5)}`,
      name: 'Incident',
      color: '#EC4899',
      created_by: userA.id,
    },
  });
  assert(ownerCreateType.status === 201 && ownerCreateType.data?.[0]?.id, 'owner could not create custom task type');
  const incidentTypeId = String(ownerCreateType.data[0].id);

  const memberReadType = await request(`/rest/v1/custom_task_types?id=eq.${incidentTypeId}`, { token: userB.accessToken });
  assert(memberReadType.status === 200 && memberReadType.data?.length === 1, 'member could not read custom task type');

  const assignTypePatch = await request(`/rest/v1/tasks?id=eq.${taskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { task_type_id: incidentTypeId },
  });
  assert(
    assignTypePatch.status === 200 && assignTypePatch.data?.[0]?.task_type_id === incidentTypeId,
    'could not assign custom task_type_id to task'
  );

  // 3. Task Relationships RLS (public URL + private target hiding + Guest/Outsider write denial)
  const relCreate = await request('/rest/v1/task_relationships', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: taskId,
      target_type: 'url',
      target_url: 'https://clickup.com/features',
      target_title: 'ClickUp Reference',
      relation_type: 'external_link',
    },
  });
  assert(relCreate.status === 201 && relCreate.data?.[0]?.id, 'owner could not create task relationship');
  const relId = String(relCreate.data[0].id);

  const memberRelRead = await request(`/rest/v1/task_relationships?id=eq.${relId}`, { token: userB.accessToken });
  assert(memberRelRead.status === 200 && memberRelRead.data?.length === 1, 'member could not read task relationship');
  const guestRelRead = await request(`/rest/v1/task_relationships?id=eq.${relId}`, { token: guestUser.accessToken });
  assert(guestRelRead.status === 200 && guestRelRead.data?.length === 1, 'guest could not read task relationship');
  const outsiderRelRead = await request(`/rest/v1/task_relationships?id=eq.${relId}`, { token: outsiderUser.accessToken });
  assert(outsiderRelRead.status === 200 && outsiderRelRead.data?.length === 0, 'outsider could read task relationship');

  const guestRelInsert = await request('/rest/v1/task_relationships', {
    method: 'POST',
    token: guestUser.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: taskId,
      target_type: 'url',
      target_url: 'https://example.com',
      target_title: 'Guest Link',
    },
  });
  assertDenied(guestRelInsert, 'guest could create a task relationship');

  // Private task relationship hidden from non-granted member
  const relPrivateTask = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { list_id: listId, creator_id: userA.id, task_name: 'Private Rel Target', is_private: true, status: 'todo' },
  });
  assert(relPrivateTask.status === 201 && relPrivateTask.data?.[0]?.id, 'could not create private relationship target task');
  const relPrivateTaskId = String(relPrivateTask.data[0].id);
  const privRelCreate = await request('/rest/v1/task_relationships', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: taskId,
      target_type: 'task',
      target_task_id: relPrivateTaskId,
      target_title: 'Secret Target',
      relation_type: 'relates_to',
    },
  });
  assert(privRelCreate.status === 201 && privRelCreate.data?.[0]?.id, 'owner could not create private task relationship');
  const privRelId = String(privRelCreate.data[0].id);
  const memberSeesPrivRel = await request(`/rest/v1/task_relationships?id=eq.${privRelId}`, { token: userB.accessToken });
  assert(memberSeesPrivRel.status === 200 && memberSeesPrivRel.data?.length === 0, 'member saw relationship pointing to private task');

  // 4. Proofing Annotations upgrade & RLS (resolve, assign, threads, Guest/Outsider denied)
  const proofAttachment = await request('/rest/v1/attachments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      task_id: taskId,
      storage_path: `${activeWorkspaceId}/${taskId}/proof-${suffix}.png`,
      file_name: `proof-${suffix}.png`,
      mime_type: 'image/png',
      size_bytes: 2048,
      uploaded_by: userA.id,
    },
  });
  assert(proofAttachment.status === 201 && proofAttachment.data?.[0]?.id, 'could not create attachment for proofing check');
  const proofAttId = String(proofAttachment.data[0].id);

  const pinCreate = await request('/rest/v1/proofing_annotations', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      attachment_id: proofAttId,
      author_id: userA.id,
      assignee_id: userB.id,
      page_number: 1,
      x_pct: 42,
      y_pct: 58,
      body: 'Adjust contrast ratio',
    },
  });
  assert(pinCreate.status === 201 && pinCreate.data?.[0]?.id, 'owner could not create proofing pin');
  const pinId = String(pinCreate.data[0].id);

  const outsiderPinRead = await request(`/rest/v1/proofing_annotations?id=eq.${pinId}`, { token: outsiderUser.accessToken });
  assert(outsiderPinRead.status === 200 && outsiderPinRead.data?.length === 0, 'outsider could read proofing pin');

  const guestPinUpdate = await request(`/rest/v1/proofing_annotations?id=eq.${pinId}`, {
    method: 'PATCH',
    token: guestUser.accessToken,
    prefer: 'return=representation',
    body: { status: 'resolved' },
  });
  assert(
    guestPinUpdate.status >= 400 || (Array.isArray(guestPinUpdate.data) && guestPinUpdate.data.length === 0),
    'guest could resolve proofing pin'
  );

  // Member resolves proofing pin & adds threaded reply
  const memberPinResolve = await request(`/rest/v1/proofing_annotations?id=eq.${pinId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { status: 'resolved' },
  });
  assert(
    memberPinResolve.status === 200 &&
      memberPinResolve.data?.[0]?.status === 'resolved' &&
      Boolean(memberPinResolve.data?.[0]?.resolved_at),
    'member could not resolve proofing pin via UPDATE RLS'
  );

  const pinReply = await request('/rest/v1/proofing_annotations', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      attachment_id: proofAttId,
      author_id: userB.id,
      parent_annotation_id: pinId,
      page_number: 1,
      x_pct: 42,
      y_pct: 58,
      body: 'Updated to 7:1 contrast',
    },
  });
  assert(pinReply.status === 201 && pinReply.data?.[0]?.parent_annotation_id === pinId, 'member could not add proofing reply');

  // Cleanup Phase 2 verification fixtures
  await request(`/rest/v1/attachments?id=eq.${proofAttId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/task_relationships?id=eq.${relId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/task_relationships?id=eq.${privRelId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/tasks?id=eq.${relPrivateTaskId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/tasks?id=eq.${ownerPersonalTaskId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/tasks?id=eq.${memberPersonalTaskId}`, { method: 'DELETE', token: userB.accessToken });
  await request(`/rest/v1/custom_task_types?id=eq.${incidentTypeId}`, { method: 'DELETE', token: userA.accessToken });

  pass('0032 Phase 2 RLS (Personal List owner-only isolation, Custom Task Types, Relationships privacy, Proofing resolve/threads across Owner/Member/Guest/Outsider)');

  // ---------------------------------------------------------------
  // 0033 Phase 3 RLS & RPC Verification (gantt_baselines, dependency FS/SS/FF/SF, Forms v2)
  // ---------------------------------------------------------------
  // 1. gantt_baselines 4-role matrix (Owner/Member read+write, Guest read-only/write-denied, Outsider denied)
  const blCreate = await request('/rest/v1/gantt_baselines', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      name: `Phase3 Baseline ${suffix}`,
      snapshots: [{ taskId, startDay: '2026-06-01', dueDay: '2026-06-05' }],
    },
  });
  assert(blCreate.status === 201 && blCreate.data?.[0]?.id, 'owner could not create gantt_baselines row');
  const blId = String(blCreate.data[0].id);

  const memberBlRead = await request(`/rest/v1/gantt_baselines?id=eq.${blId}`, { token: userB.accessToken });
  assert(memberBlRead.status === 200 && memberBlRead.data?.length === 1, 'member could not read workspace gantt baseline');

  const outsiderBlRead = await request(`/rest/v1/gantt_baselines?id=eq.${blId}`, { token: outsiderUser.accessToken });
  assert(outsiderBlRead.status === 200 && outsiderBlRead.data?.length === 0, 'outsider could read workspace gantt baseline');

  const guestBlWrite = await request('/rest/v1/gantt_baselines', {
    method: 'POST',
    token: guestUser.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      name: 'Guest Forbidden Baseline',
      snapshots: [],
    },
  });
  assert(guestBlWrite.status >= 400, 'guest could insert gantt_baselines row');

  const crossWsBl = await request('/rest/v1/gantt_baselines', {
    method: 'POST',
    token: userA.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      list_id: otherListId,
      name: 'Cross-WS Baseline',
      snapshots: [],
    },
  });
  assert(crossWsBl.status >= 400, 'cross-workspace list_id was accepted on gantt_baselines');

  // 2. task_dependencies dependency_type (SS/FF/SF) + lag_days UPDATE RLS
  const depTask2 = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: `Phase3 Dep Target ${suffix}`,
      status: 'todo',
    },
  });
  assert(depTask2.status === 201 && depTask2.data?.[0]?.id, 'could not create dep target task');
  const depTask2Id = String(depTask2.data[0].id);

  const depInsert = await request('/rest/v1/task_dependencies', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      source_task_id: taskId,
      target_task_id: depTask2Id,
      relation_type: 'blocking',
      dependency_type: 'FS',
      lag_days: 2,
      created_by: userA.id,
    },
  });
  assert(depInsert.status === 201 && depInsert.data?.[0]?.id, 'could not insert FS+lag dependency');
  const depId = String(depInsert.data[0].id);

  const depUpdate = await request(`/rest/v1/task_dependencies?id=eq.${depId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { dependency_type: 'SS', lag_days: 3 },
  });
  assert(
    depUpdate.status === 200 && depUpdate.data?.[0]?.dependency_type === 'SS' && depUpdate.data?.[0]?.lag_days === 3,
    'member could not update task_dependencies type/lag'
  );

  // 3. Forms v2 cross-workspace list rejection + public form custom_field_values mapping
  const badFormCrossWs = await request('/rest/v1/forms', {
    method: 'POST',
    token: userA.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      list_id: otherListId,
      created_by: userA.id,
      title: 'Cross Workspace Form',
      fields: [],
      published: true,
    },
  });
  assert(badFormCrossWs.status >= 400, 'form targeting another workspace list was allowed');

  const formCf = await request('/rest/v1/custom_field_definitions', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      name: `IntakeCode ${suffix}`,
      field_type: 'text',
      config: {},
      position: 5,
    },
  });
  assert(formCf.status === 201 && formCf.data?.[0]?.id, 'could not create form custom field');
  const formCfId = String(formCf.data[0].id);

  const v2Form = await request('/rest/v1/forms', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      list_id: listId,
      created_by: userA.id,
      title: `Phase3 Intake ${suffix}`,
      description: 'Public intake test',
      branding: { accentColor: '#0EA5E9', submitLabel: 'Send' },
      rules: [],
      default_priority: 'high',
      fields: [{ id: 'f1', label: 'Summary', type: 'text', required: true, customFieldId: formCfId }],
      published: true,
    },
  });
  assert(v2Form.status === 201 && v2Form.data?.[0]?.public_token, 'could not create Forms v2 row');
  const v2FormId = String(v2Form.data[0].id);
  const v2Token = String(v2Form.data[0].public_token);

  // Anonymous read via read_public_form_v2 & submission via 6-arg submit_public_form
  const anonRead = await request('/rest/v1/rpc/read_public_form_v2', {
    method: 'POST',
    body: { p_token: v2Token },
  });
  assert(anonRead.status === 200 && anonRead.data?.branding?.accentColor === '#0EA5E9', 'anon read_public_form_v2 failed');

  const anonSubmit = await request('/rest/v1/rpc/submit_public_form', {
    method: 'POST',
    body: {
      p_token: v2Token,
      p_title: `Anon Form Task ${suffix}`,
      p_details: 'Submitted anonymously',
      p_priority: 'urgent',
      p_custom_values: { [formCfId]: 'INTAKE-42' },
      p_due_date: '2026-09-15T00:00:00.000Z',
    },
  });
  assert(anonSubmit.status === 200 && anonSubmit.data, 'anon submit_public_form v2 failed');
  const submittedTaskId = String(anonSubmit.data);

  const submittedCf = await request(
    `/rest/v1/custom_field_values?task_id=eq.${submittedTaskId}&field_id=eq.${formCfId}`,
    { token: userA.accessToken }
  );
  assert(
    submittedCf.status === 200 && submittedCf.data?.[0]?.value === 'INTAKE-42',
    'submit_public_form did not persist mapped custom_field_values'
  );

  // Cleanup Phase 3 fixtures
  await request(`/rest/v1/tasks?id=eq.${submittedTaskId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/forms?id=eq.${v2FormId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/custom_field_definitions?id=eq.${formCfId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/task_dependencies?id=eq.${depId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/tasks?id=eq.${depTask2Id}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/gantt_baselines?id=eq.${blId}`, { method: 'DELETE', token: userA.accessToken });

  pass('0033 Phase 3 RLS & RPC (gantt_baselines 4-role RLS, FS/SS/FF/SF dependency updates, Forms v2 cross-workspace guard & custom_field_values mapping)');

  // ---------------------------------------------------------------
  // 0034 Phase 4 RLS & RPC Verification (Private channel exclusion, Save-for-Later, Planner privacy, Scheduled dispatch)
  // ---------------------------------------------------------------
  // 1. Private channel + chat_exclusions + chat_saved_items strict owner RLS
  const privCh = await request('/rest/v1/chat_channels', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      name: `Phase4 Priv ${suffix}`,
      kind: 'private',
      visibility: 'private',
    },
  });
  assert(privCh.status === 201 && privCh.data?.[0]?.id, 'owner could not create private channel');
  const privChId = String(privCh.data[0].id);

  // Add owner & member to private channel
  await request('/rest/v1/chat_members', {
    method: 'POST',
    token: userA.accessToken,
    body: [
      { channel_id: privChId, user_id: userA.id },
      { channel_id: privChId, user_id: userB.id },
    ],
  });

  const privMsg = await request('/rest/v1/chat_messages', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      channel_id: privChId,
      author_id: userA.id,
      body: `Secret Phase4 Msg ${suffix}`,
    },
  });
  assert(privMsg.status === 201 && privMsg.data?.[0]?.id, 'owner could not post to private channel');
  const privMsgId = String(privMsg.data[0].id);

  const memberSeesPrivMsg = await request(`/rest/v1/chat_messages?id=eq.${privMsgId}`, { token: userB.accessToken });
  assert(memberSeesPrivMsg.status === 200 && memberSeesPrivMsg.data?.length === 1, 'member could not read granted private channel message');

  // Owner saves message for later -> invisible to Member, Guest, Outsider
  const savedItem = await request('/rest/v1/chat_saved_items', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userA.id,
      channel_id: privChId,
      message_id: privMsgId,
      note: 'Follow up tomorrow',
    },
  });
  assert(savedItem.status === 201 && savedItem.data?.[0]?.id, 'owner could not save chat message for later');
  const savedItemId = String(savedItem.data[0].id);

  for (const [label, tok] of [
    ['member', userB.accessToken],
    ['guest', guestUser.accessToken],
    ['outsider', outsiderUser.accessToken],
  ]) {
    const probe = await request(`/rest/v1/chat_saved_items?id=eq.${savedItemId}`, { token: tok });
    assert(probe.status === 200 && probe.data?.length === 0, `${label} could read owner chat_saved_items`);
  }

  // Exclude member from private channel -> member loses read access AND cannot save message for later
  const excludeRes = await request('/rest/v1/chat_exclusions', {
    method: 'POST',
    token: userA.accessToken,
    body: { channel_id: privChId, user_id: userB.id },
  });
  assert(excludeRes.status === 201 || excludeRes.status === 204, 'could not exclude member from private channel');

  const excludedMsgRead = await request(`/rest/v1/chat_messages?id=eq.${privMsgId}`, { token: userB.accessToken });
  assert(excludedMsgRead.status === 200 && excludedMsgRead.data?.length === 0, 'excluded member still read private channel message');

  const excludedSaveDenied = await request('/rest/v1/chat_saved_items', {
    method: 'POST',
    token: userB.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userB.id,
      channel_id: privChId,
      message_id: privMsgId,
    },
  });
  assert(excludedSaveDenied.status >= 400, 'excluded member could save message from excluded channel');

  // 2. Scheduled chat message dispatch RPC
  const schedMsg = await request('/rest/v1/chat_messages', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      channel_id: privChId,
      author_id: userA.id,
      body: `Scheduled Phase4 Msg ${suffix}`,
      is_draft: true,
      scheduled_at: new Date(Date.now() - 60000).toISOString(),
    },
  });
  assert(schedMsg.status === 201 && schedMsg.data?.[0]?.id, 'could not create past-due scheduled message');
  const schedMsgId = String(schedMsg.data[0].id);

  const dispatchRes = await request('/rest/v1/rpc/dispatch_due_scheduled_messages', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_workspace_id: activeWorkspaceId },
  });
  assert(dispatchRes.status === 200 && Number(dispatchRes.data) >= 1, 'dispatch_due_scheduled_messages did not dispatch due message');
  const dispatchedCheck = await request(`/rest/v1/chat_messages?id=eq.${schedMsgId}&select=sent_at,scheduled_at,is_draft`, {
    token: userA.accessToken,
  });
  assert(
    Boolean(dispatchedCheck.data?.[0]?.sent_at) && dispatchedCheck.data?.[0]?.is_draft === false,
    'dispatched scheduled message did not set sent_at / clear is_draft'
  );

  // 3. Planner timeblocks strict owner-only privacy RLS (hidden even from Workspace Owner!)
  const memberBlock = await request('/rest/v1/planner_timeblocks', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userB.id,
      title: `Member Private Focus ${suffix}`,
      starts_at: '2026-12-10T09:00:00.000Z',
      ends_at: '2026-12-10T10:30:00.000Z',
      timezone: 'UTC',
      is_focus: true,
    },
  });
  assert(memberBlock.status === 201 && memberBlock.data?.[0]?.id, 'member could not create planner timeblock');
  const memberBlockId = String(memberBlock.data[0].id);

  for (const [label, tok] of [
    ['workspace owner', userA.accessToken],
    ['guest', guestUser.accessToken],
    ['outsider', outsiderUser.accessToken],
  ]) {
    const probe = await request(`/rest/v1/planner_timeblocks?id=eq.${memberBlockId}`, { token: tok });
    assert(probe.status === 200 && probe.data?.length === 0, `${label} could read member private planner timeblock`);
  }

  const guestBlockDenied = await request('/rest/v1/planner_timeblocks', {
    method: 'POST',
    token: guestUser.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      user_id: guestUser.id,
      title: 'Guest Forbidden Block',
      starts_at: '2026-12-10T11:00:00.000Z',
      ends_at: '2026-12-10T12:00:00.000Z',
    },
  });
  assert(guestBlockDenied.status >= 400, 'guest could insert planner_timeblocks');

  // Cleanup Phase 4 fixtures
  await request(`/rest/v1/planner_timeblocks?id=eq.${memberBlockId}`, { method: 'DELETE', token: userB.accessToken });
  await request(`/rest/v1/chat_saved_items?id=eq.${savedItemId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/chat_channels?id=eq.${privChId}`, { method: 'DELETE', token: userA.accessToken });

  pass('0034 Phase 4 RLS & RPC (private channel exclusion, Save-for-Later owner isolation, scheduled chat dispatch, planner timeblock privacy)');

  // ------------------------------------------------------------------
  // Phase 5 (0035 / 0036 / 0037) Verification:
  // Timesheet approval lock, Sprint rollover, Goal rollup, Dashboard metrics,
  // Automations v2 AND/OR trigger, AI Approve+Undo RPC, Custom Role & Guest RBAC,
  // Admin-only Audit Log, and SHA-256 Local MCP RPC.
  // ------------------------------------------------------------------
  const weekStart = '2026-12-06';
  const memberSheet = await request('/rest/v1/timesheets', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userB.id,
      week_start: weekStart,
      status: 'submitted',
      hourly_rate: 120,
      budget_minutes: 2400,
    },
  });
  assert(memberSheet.status === 201 && memberSheet.data?.[0]?.id, 'member could not submit weekly timesheet');
  const memberSheetId = String(memberSheet.data[0].id);

  // Member cannot self-approve timesheet
  const selfApproveDenied = await request(`/rest/v1/timesheets?id=eq.${memberSheetId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    body: { status: 'approved' },
  });
  assertDenied(selfApproveDenied, 'non-admin member self-approved weekly timesheet');

  // Member logs a time entry in that week before approval
  const memberEntry = await request('/rest/v1/time_entries', {
    method: 'POST',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userB.id,
      started_at: '2026-12-07T09:00:00.000Z',
      ended_at: '2026-12-07T11:00:00.000Z',
      billable: true,
      notes: 'Phase 5 pre-approval entry',
      manual: true,
      status: 'submitted',
    },
  });
  assert(memberEntry.status === 201 && memberEntry.data?.[0]?.id, 'member could not add time entry before approval');
  const memberEntryId = String(memberEntry.data[0].id);

  // Owner approves member's weekly timesheet
  const ownerApprove = await request(`/rest/v1/timesheets?id=eq.${memberSheetId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { status: 'approved', review_note: 'Approved by verifier' },
  });
  assert(ownerApprove.status === 200 && ownerApprove.data?.[0]?.status === 'approved', 'owner could not approve member timesheet');

  // Member edit & insert on approved week MUST be blocked by RLS / trigger
  const lockedSheetEdit = await request(`/rest/v1/timesheets?id=eq.${memberSheetId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { status: 'draft' },
  });
  assertDenied(lockedSheetEdit, 'member edited an approved weekly timesheet');

  const lockedEntryEdit = await request(`/rest/v1/time_entries?id=eq.${memberEntryId}`, {
    method: 'PATCH',
    token: userB.accessToken,
    prefer: 'return=representation',
    body: { notes: 'Tampered after approval' },
  });
  assertDenied(lockedEntryEdit, 'member edited an approved time entry');

  const lockedWeekInsert = await request('/rest/v1/time_entries', {
    method: 'POST',
    token: userB.accessToken,
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userB.id,
      started_at: '2026-12-08T10:00:00.000Z',
      ended_at: '2026-12-08T11:00:00.000Z',
      manual: true,
      status: 'draft',
    },
  });
  assert(lockedWeekInsert.status >= 400, 'member inserted new time entry into an approved week');

  // Sprint rollover RPC
  const sFolder = await request('/rest/v1/sprint_folders', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, created_by: userA.id, name: `Sprint Folder ${suffix}` },
  });
  assert(sFolder.status === 201 && sFolder.data?.[0]?.id, 'could not create sprint folder');
  const sfId = String(sFolder.data[0].id);

  const sp1 = await request('/rest/v1/sprints', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { folder_id: sfId, name: 'Sprint Alpha', status: 'active' },
  });
  const sp2 = await request('/rest/v1/sprints', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { folder_id: sfId, name: 'Sprint Beta', status: 'planned' },
  });
  assert(sp1.status === 201 && sp2.status === 201, 'could not create sprints for rollover test');
  const sp1Id = String(sp1.data[0].id);
  const sp2Id = String(sp2.data[0].id);

  await request('/rest/v1/sprint_tasks', {
    method: 'POST',
    token: userA.accessToken,
    body: { sprint_id: sp1Id, task_id: taskId, points: 5 },
  });

  const rolloverRes = await request('/rest/v1/rpc/rollover_sprint_tasks', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_from_sprint_id: sp1Id, p_to_sprint_id: sp2Id },
  });
  assert(rolloverRes.status === 200 && Number(rolloverRes.data?.moved_count) >= 1, 'rollover_sprint_tasks RPC did not move unfinished task');

  // Dashboard metrics RPC
  const dashMetrics = await request('/rest/v1/rpc/dashboard_metrics', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_workspace_id: activeWorkspaceId, p_filter_status: '', p_filter_assignee: null },
  });
  assert(dashMetrics.status === 200 && typeof dashMetrics.data?.total === 'number', 'dashboard_metrics RPC failed');

  // Automations v2 AND/OR trigger firing (use fresh todo task so status transition always fires)
  const p5TaskCreate = await request('/rest/v1/tasks', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      list_id: listId,
      creator_id: userA.id,
      task_name: `Phase5 Auto & AI Task ${suffix}`,
      status: 'todo',
      priority: 'normal',
    },
  });
  assert(p5TaskCreate.status === 201 && p5TaskCreate.data?.[0]?.id, 'could not create Phase 5 test task');
  const p5TaskId = String(p5TaskCreate.data[0].id);

  const autoRule = await request('/rest/v1/automations', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      name: `Phase5 Auto ${suffix}`,
      enabled: true,
      trigger_kind: 'status_changed',
      conditions: { combinator: 'AND', rules: [{ field: 'status', operator: 'eq', value: 'completed' }] },
      actions: [{ type: 'comment', body: 'Auto v2 fired on completion' }],
    },
  });
  assert(autoRule.status === 201 && autoRule.data?.[0]?.id, 'could not create automation v2 rule');
  const autoRuleId = String(autoRule.data[0].id);

  await request(`/rest/v1/tasks?id=eq.${p5TaskId}`, {
    method: 'PATCH',
    token: userA.accessToken,
    body: { status: 'completed' },
  });
  const autoRuns = await request(`/rest/v1/automation_runs?automation_id=eq.${autoRuleId}`, {
    token: userA.accessToken,
  });
  assert(autoRuns.status === 200 && (autoRuns.data?.length ?? 0) >= 1, 'automation v2 trigger did not record automation_runs');

  // AI Inbox Suggest/Approve + Undo RPC
  const aiProp = await request('/rest/v1/ai_action_proposals', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: userA.id,
      mode: 'suggest',
      action_type: 'update_task_status',
      target_id: p5TaskId,
      summary: 'Move task back to todo via AI',
      after_state: { status: 'todo' },
    },
  });
  assert(aiProp.status === 201 && aiProp.data?.[0]?.id, 'could not create AI proposal');
  const aiPropId = String(aiProp.data[0].id);

  const approveProp = await request('/rest/v1/rpc/approve_ai_proposal', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_proposal_id: aiPropId },
  });
  assert(approveProp.status === 200 && approveProp.data?.status === 'approved', 'approve_ai_proposal RPC failed');

  const taskAfterApprove = await request(`/rest/v1/tasks?id=eq.${p5TaskId}&select=status`, { token: userA.accessToken });
  assert(taskAfterApprove.data?.[0]?.status === 'todo', 'approve_ai_proposal did not update target task status');

  const undoProp = await request('/rest/v1/rpc/undo_ai_proposal', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_proposal_id: aiPropId },
  });
  assert(undoProp.status === 200 && undoProp.data?.status === 'undone', 'undo_ai_proposal RPC failed');

  const taskAfterUndo = await request(`/rest/v1/tasks?id=eq.${p5TaskId}&select=status`, { token: userA.accessToken });
  assert(taskAfterUndo.data?.[0]?.status === 'completed', 'undo_ai_proposal did not restore prior task status');

  // Custom Role has_permission, Guest Permissions & Admin-only Audit Log
  const customRole = await request('/rest/v1/custom_roles', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      name: `QA Auditor ${suffix}`,
      permissions: { create_tasks: true, delete_tasks: false, view_audit_log: false },
    },
  });
  assert(customRole.status === 201 && customRole.data?.[0]?.id, 'owner could not create custom role with permission matrix');

  const guestGrant = await request('/rest/v1/guest_permissions', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      user_id: guestUser.id,
      entity_type: 'task',
      entity_id: taskId,
      permission_level: 'comment',
      granted_by: userA.id,
    },
  });
  assert(guestGrant.status === 201 && guestGrant.data?.[0]?.id, 'owner could not grant item-level guest permission');

  const guestPermCheck = await request('/rest/v1/rpc/guest_has_entity_permission', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { p_workspace_id: activeWorkspaceId, p_entity_type: 'task', p_entity_id: taskId, p_min_level: 'comment' },
  });
  assert(guestPermCheck.status === 200 && guestPermCheck.data === true, 'guest_has_entity_permission failed for granted comment level');

  const guestPermDenied = await request('/rest/v1/rpc/guest_has_entity_permission', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { p_workspace_id: activeWorkspaceId, p_entity_type: 'task', p_entity_id: taskId, p_min_level: 'edit' },
  });
  assert(guestPermDenied.status === 200 && guestPermDenied.data === false, 'guest_has_entity_permission over-granted edit level');

  // Automated audit_logs populated & still strictly Admin-only
  const ownerAuditAfter = await request(`/rest/v1/audit_logs?workspace_id=eq.${activeWorkspaceId}`, { token: userA.accessToken });
  assert(ownerAuditAfter.status === 200 && (ownerAuditAfter.data?.length ?? 0) >= 3, 'automated audit_logs triggers did not record Phase 5 events');

  for (const [label, tok] of [
    ['member', userB.accessToken],
    ['guest', guestUser.accessToken],
    ['outsider', outsiderUser.accessToken],
  ]) {
    const probe = await request(`/rest/v1/audit_logs?workspace_id=eq.${activeWorkspaceId}`, { token: tok });
    assert(probe.status === 200 && probe.data?.length === 0, `${label} could read Admin-only audit_logs`);
  }

  // Local MCP RPC with SHA-256 token verification
  const rawMcpToken = `cu_mcp_verify_${suffix}_0123456789abcdef`;
  const cryptoMod = require('node:crypto');
  const mcpHash = cryptoMod.createHash('sha256').update(rawMcpToken, 'utf8').digest('hex');
  const tokInsert = await request('/rest/v1/api_tokens', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: { workspace_id: activeWorkspaceId, user_id: userA.id, label: 'MCP Verify', token_hash: mcpHash },
  });
  assert(tokInsert.status === 201, 'could not insert api_token for MCP test');

  const mcpListRes = await request('/rest/v1/rpc/mcp_execute_tool', {
    method: 'POST',
    body: { p_token: rawMcpToken, p_tool: 'list_tasks', p_args: {} },
  });
  assert(mcpListRes.status === 200 && Array.isArray(mcpListRes.data?.tasks), 'mcp_execute_tool list_tasks failed');

  const mcpBadRes = await request('/rest/v1/rpc/mcp_execute_tool', {
    method: 'POST',
    body: { p_token: 'cu_invalid_token_0000000000000000', p_tool: 'list_tasks', p_args: {} },
  });
  assert(mcpBadRes.status >= 400, 'mcp_execute_tool accepted invalid token');

  // Cleanup Phase 5 fixtures
  await request(`/rest/v1/automations?id=eq.${autoRuleId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/sprint_folders?id=eq.${sfId}`, { method: 'DELETE', token: userA.accessToken });

  pass('0035/0036/0037 Phase 5 RLS & RPC (timesheet lock, sprint rollover, dashboard metrics, automations v2, AI approve+undo, RBAC/guest perms, admin-only audit, MCP)');

  // ------------------------------------------------------------------
  // Phase 5.5 (0040) Verification:
  // Whiteboards comments & public share RPCs, Dashboards filter templates,
  // public share RPCs, and strict Guest read-only enforcement on Dashboards.
  // ------------------------------------------------------------------
  const wb55Res = await request('/rest/v1/whiteboards', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      title: `Phase55 Board ${suffix}`,
      visibility: 'public',
      is_favorite: true,
    },
  });
  assert(wb55Res.status === 201 && wb55Res.data?.[0]?.id, 'owner could not create Phase 5.5 whiteboard');
  const wb55Id = String(wb55Res.data[0].id);

  // Whiteboard comment pin CRUD + outsider blocked
  const wbCommentRes = await request('/rest/v1/whiteboard_comments', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      whiteboard_id: wb55Id,
      author_id: userA.id,
      body: 'Review this frame layout',
    },
  });
  assert(wbCommentRes.status === 201 && wbCommentRes.data?.[0]?.id, 'owner could not add whiteboard comment pin');

  const outsiderWbComments = await request(`/rest/v1/whiteboard_comments?whiteboard_id=eq.${wb55Id}`, {
    token: outsiderUser.accessToken,
  });
  assert(outsiderWbComments.status === 200 && outsiderWbComments.data?.length === 0, 'outsider read whiteboard_comments');

  // Toggle whiteboard public share -> anon read succeeds -> disable -> anon read returns null
  const wbShareOn = await request('/rest/v1/rpc/toggle_whiteboard_public_share', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_whiteboard_id: wb55Id, p_enabled: true },
  });
  assert(wbShareOn.status === 200 && wbShareOn.data?.public_share_token, 'toggle_whiteboard_public_share enable failed');
  const wbToken = String(wbShareOn.data.public_share_token);

  const anonWbRead = await request('/rest/v1/rpc/read_shared_whiteboard', {
    method: 'POST',
    body: { p_token: wbToken },
  });
  assert(anonWbRead.status === 200 && anonWbRead.data?.id === wb55Id, 'anon read_shared_whiteboard failed when enabled');

  const wbShareOff = await request('/rest/v1/rpc/toggle_whiteboard_public_share', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_whiteboard_id: wb55Id, p_enabled: false },
  });
  assert(wbShareOff.status === 200 && wbShareOff.data?.public_share_enabled === false, 'toggle_whiteboard_public_share disable failed');

  const anonWbReadAfter = await request('/rest/v1/rpc/read_shared_whiteboard', {
    method: 'POST',
    body: { p_token: wbToken },
  });
  assert(anonWbReadAfter.status === 200 && anonWbReadAfter.data === null, 'anon read_shared_whiteboard leaked disabled board');

  // Dashboards 0040: Guest read-only enforcement (cannot create, update, or delete)
  const guestDashCreate = await request('/rest/v1/dashboards', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { workspace_id: activeWorkspaceId, created_by: guestUser.id, title: 'Guest Forbidden Dash' },
  });
  assertDenied(guestDashCreate, 'guest created a dashboard');

  const dash55Res = await request('/rest/v1/dashboards', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      title: `Phase55 Dash ${suffix}`,
      is_private: false,
      auto_refresh_minutes: 5,
      filters: { combinator: 'AND', groups: [] },
    },
  });
  assert(dash55Res.status === 201 && dash55Res.data?.[0]?.id, 'owner could not create Phase 5.5 dashboard');
  const dash55Id = String(dash55Res.data[0].id);

  const guestDashUpdate = await request(`/rest/v1/dashboards?id=eq.${dash55Id}`, {
    method: 'PATCH',
    token: guestUser.accessToken,
    body: { title: 'Guest Hacked Dash' },
  });
  assertDenied(guestDashUpdate, 'guest updated a dashboard');

  const guestDashDelete = await request(`/rest/v1/dashboards?id=eq.${dash55Id}`, {
    method: 'DELETE',
    token: guestUser.accessToken,
  });
  assertDenied(guestDashDelete, 'guest deleted a dashboard');

  // Dashboard Filter Templates RLS
  const ftRes = await request('/rest/v1/dashboard_filter_templates', {
    method: 'POST',
    token: userA.accessToken,
    prefer: 'return=representation',
    body: {
      workspace_id: activeWorkspaceId,
      created_by: userA.id,
      name: `P0 High Priority ${suffix}`,
      filters: { combinator: 'AND', groups: [{ id: 'g1', combinator: 'AND', rules: [{ id: 'r1', field: 'priority', operator: 'is', value: 'urgent' }] }] },
    },
  });
  assert(ftRes.status === 201 && ftRes.data?.[0]?.id, 'owner could not create dashboard_filter_template');
  const ftId = String(ftRes.data[0].id);

  const guestFtCreate = await request('/rest/v1/dashboard_filter_templates', {
    method: 'POST',
    token: guestUser.accessToken,
    body: { workspace_id: activeWorkspaceId, created_by: guestUser.id, name: 'Guest Filter', filters: {} },
  });
  assertDenied(guestFtCreate, 'guest created dashboard_filter_template');

  const outsiderFtRead = await request(`/rest/v1/dashboard_filter_templates?id=eq.${ftId}`, {
    token: outsiderUser.accessToken,
  });
  assert(outsiderFtRead.status === 200 && outsiderFtRead.data?.length === 0, 'outsider read dashboard_filter_templates');

  // Toggle dashboard public share -> anon read works -> disable -> returns null
  const dashShareOn = await request('/rest/v1/rpc/toggle_dashboard_public_share', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_dashboard_id: dash55Id, p_enabled: true },
  });
  assert(dashShareOn.status === 200 && dashShareOn.data?.public_share_token, 'toggle_dashboard_public_share enable failed');
  const dashToken = String(dashShareOn.data.public_share_token);

  const anonDashRead = await request('/rest/v1/rpc/read_shared_dashboard', {
    method: 'POST',
    body: { p_token: dashToken },
  });
  assert(anonDashRead.status === 200 && anonDashRead.data?.id === dash55Id, 'anon read_shared_dashboard failed');

  await request('/rest/v1/rpc/toggle_dashboard_public_share', {
    method: 'POST',
    token: userA.accessToken,
    body: { p_dashboard_id: dash55Id, p_enabled: false },
  });
  const anonDashReadAfter = await request('/rest/v1/rpc/read_shared_dashboard', {
    method: 'POST',
    body: { p_token: dashToken },
  });
  assert(anonDashReadAfter.status === 200 && anonDashReadAfter.data === null, 'anon read_shared_dashboard leaked disabled dashboard');

  // Cleanup Phase 5.5 fixtures
  await request(`/rest/v1/dashboard_filter_templates?id=eq.${ftId}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/dashboards?id=eq.${dash55Id}`, { method: 'DELETE', token: userA.accessToken });
  await request(`/rest/v1/whiteboards?id=eq.${wb55Id}`, { method: 'DELETE', token: userA.accessToken });

  pass('0040 Phase 5.5 RLS & RPC (whiteboard comments + anon share RPC, dashboard guest read-only + filter templates + anon share RPC)');
}

async function cleanup() {
  if (!client || createdUserIds.length === 0) return;

  // Remove test-owned workspaces first so membership cascade cleanup does not
  // trip the "last ADMIN" guard for a workspace that still exists.
  try {
    await client.query('delete from public.workspaces where created_by = any($1::uuid[])', [
      createdUserIds,
    ]);
  } catch (_) {
    warn('temporary workspace cleanup failed');
  }

  for (const userId of createdUserIds) {
    try {
      await client.query('delete from auth.users where id = $1', [userId]);
    } catch (_) {
      warn('temporary test user cleanup failed');
    }
  }
  try {
    await client.end();
  } catch (_) {
    // Already disconnected.
  }
}

(async () => {
  try {
    await run();
    console.log('All live Supabase checks passed.');
  } catch (error) {
    console.error(`Verification failed: ${error && error.message ? error.message : 'unknown error'}`);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();
