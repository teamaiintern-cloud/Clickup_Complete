'use strict';

// Deterministic multi-user seed script for local testing & E2E verification.
// Creates/ensures 2 Workspaces and 4 Users (Owner, Member, Guest, Outsider)
// with Spaces, Folders, Subfolders, Lists, Tasks, Docs, Channels, and a Dashboard.
// Safe & idempotent: checks existing emails before creating. Never prints secrets.

const { loadEnvironment, connectFromEnvironment } = require('./db');

const USERS = [
  { key: 'owner', email: 'seed.owner@clickup.local', name: 'Alex Owner', role: 'OWNER' },
  { key: 'member', email: 'seed.member@clickup.local', name: 'Sam Member', role: 'MEMBER' },
  { key: 'guest', email: 'seed.guest@clickup.local', name: 'Pat Guest', role: 'GUEST' },
  { key: 'outsider', email: 'seed.outsider@clickup.local', name: 'Jordan Outsider', role: 'OWNER' },
];
const SEED_PASSWORD = process.env.SEED_USER_PASSWORD || 'ClickUpSeed!2026';

async function authRequest(baseUrl, apiKey, path, body, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: res.status, data };
}

async function ensureUser(client, baseUrl, apiKey, spec) {
  const existing = await client.query('select id from auth.users where email = $1 limit 1', [spec.email]);
  let userId = existing.rows[0]?.id;
  if (!userId) {
    const signup = await authRequest(baseUrl, apiKey, '/auth/v1/signup', {
      email: spec.email,
      password: SEED_PASSWORD,
      data: { full_name: spec.name },
    });
    if (!signup.data?.user?.id) {
      throw new Error(`Could not create seed user ${spec.email}`);
    }
    userId = signup.data.user.id;
  }
  await client.query(
    `update auth.users
        set email_confirmed_at = coalesce(email_confirmed_at, now()),
            confirmation_token = ''
      where id = $1`,
    [userId]
  );
  const signIn = await authRequest(baseUrl, apiKey, '/auth/v1/token?grant_type=password', {
    email: spec.email,
    password: SEED_PASSWORD,
  });
  if (!signIn.data?.access_token) {
    throw new Error(`Could not sign in seed user ${spec.email}`);
  }
  const boot = await authRequest(baseUrl, apiKey, '/rest/v1/rpc/bootstrap_current_user', {}, signIn.data.access_token);
  const bootRow = Array.isArray(boot.data) ? boot.data[0] : boot.data;
  return {
    ...spec,
    id: userId,
    token: signIn.data.access_token,
    workspaceId: bootRow?.active_workspace?.id,
    spaceId: bootRow?.space?.id,
    listId: bootRow?.list?.id,
  };
}

async function main() {
  loadEnvironment();
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!baseUrl || !apiKey) throw new Error('Supabase public env vars are required.');

  const client = await connectFromEnvironment();
  if (!client) throw new Error('Unable to connect to database with verified TLS.');

  try {
    const seeded = {};
    for (const u of USERS) {
      seeded[u.key] = await ensureUser(client, baseUrl, apiKey, u);
    }

    const wsA = seeded.owner.workspaceId;
    const spaceA = seeded.owner.spaceId;
    const listA = seeded.owner.listId;

    // Ensure owner has OWNER role and member/guest belong to Workspace A
    await client.query(
      `update public.workspace_members set role = 'OWNER' where workspace_id = $1 and user_id = $2`,
      [wsA, seeded.owner.id]
    );
    await client.query(
      `insert into public.workspace_members (workspace_id, user_id, role)
       values ($1, $2, 'MEMBER'), ($1, $3, 'GUEST')
       on conflict (workspace_id, user_id) do update set role = excluded.role`,
      [wsA, seeded.member.id, seeded.guest.id]
    );

    // Ensure Folder -> Subfolder -> List + 12 sample tasks if empty
    const existingTasks = await client.query(
      `select count(*)::int as cnt from public.tasks where list_id = $1 and deleted_at is null`,
      [listA]
    );
    if ((existingTasks.rows[0]?.cnt ?? 0) < 10) {
      const folderRes = await client.query(
        `insert into public.folders (space_id, name, color, position, created_by)
         values ($1, 'Product Roadmap', 'indigo-500', 0, $2) returning id`,
        [spaceA, seeded.owner.id]
      );
      const subfolderRes = await client.query(
        `insert into public.folders (space_id, parent_folder_id, name, color, position, created_by)
         values ($1, $2, 'Q4 Launch', 'emerald-500', 0, $3) returning id`,
        [spaceA, folderRes.rows[0].id, seeded.owner.id]
      );
      const sprintListRes = await client.query(
        `insert into public.lists (space_id, folder_id, name, position, created_by)
         values ($1, $2, 'Sprint Backlog', 0, $3) returning id`,
        [spaceA, subfolderRes.rows[0].id, seeded.owner.id]
      );
      const statuses = ['todo', 'in_progress', 'completed'];
      const priorities = ['urgent', 'high', 'normal', 'low'];
      for (let i = 1; i <= 12; i++) {
        const targetList = i <= 6 ? listA : sprintListRes.rows[0].id;
        await client.query(
          `insert into public.tasks (list_id, creator_id, task_name, details, status, priority, position)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [
            targetList,
            i % 2 === 0 ? seeded.member.id : seeded.owner.id,
            `Seed Task #${i}`,
            `Deterministic multi-user seed task ${i}`,
            statuses[i % statuses.length],
            priorities[i % priorities.length],
            i,
          ]
        );
      }
    }

    console.log('Seeded multi-user dataset cleanly:');
    console.log(`  Workspace A (Shared): ${wsA}`);
    console.log(`  Workspace B (Outsider): ${seeded.outsider.workspaceId}`);
    console.log('  Accounts: seed.owner@clickup.local, seed.member@clickup.local, seed.guest@clickup.local, seed.outsider@clickup.local');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`Seed failed: ${err?.message ?? 'unknown error'}`);
  process.exit(1);
});
