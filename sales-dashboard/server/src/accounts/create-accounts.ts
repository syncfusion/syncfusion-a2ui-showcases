// Creates or updates the three demo accounts from the passwords in the project's .env:
//   DEMO_PASSWORD_SALES_LEADER, DEMO_PASSWORD_REGIONAL_MANAGER, DEMO_PASSWORD_DEVELOPER
// An account whose password is not set is skipped. Passwords are never printed.
// Run with `npm run accounts`. Stop the server first: only one process may open the database folder.
import { AccountStore } from './account-store.ts';
import { DEFAULT_APP_DATA_DIR, openAppDatabase } from './app-database.ts';
import { MIN_PASSWORD_LENGTH } from './passwords.ts';
import { ROLES, ROLE_IDS } from './roles.ts';

export async function createAccounts(env: NodeJS.ProcessEnv, dataDir = DEFAULT_APP_DATA_DIR) {
  const db = await openAppDatabase(dataDir);
  const store = new AccountStore(db);
  const results: { email: string; result: 'created' | 'updated' | 'skipped'; reason?: string }[] = [];
  try {
    for (const id of ROLE_IDS) {
      const role = ROLES[id];
      const password = env[role.passwordVariable];
      if (!password) { results.push({ email: role.email, result: 'skipped', reason: `${role.passwordVariable} is not set` }); continue; }
      if (password.length < MIN_PASSWORD_LENGTH) { results.push({ email: role.email, result: 'skipped', reason: `${role.passwordVariable} has fewer than ${MIN_PASSWORD_LENGTH} characters` }); continue; }
      results.push({ email: role.email, result: await store.upsert({ email: role.email, role: id, regions: role.regions, password }) });
    }
  } finally {
    await db.close();
  }
  return results;
}

if (import.meta.main) {
  const results = await createAccounts(process.env);
  for (const r of results) console.log(`${r.result.padEnd(8)} ${r.email}${r.reason ? ` (${r.reason})` : ''}`);
  if (results.every((r) => r.result === 'skipped')) {
    console.log('\nNo accounts were created. Set the DEMO_PASSWORD_* values in .env (see .env.example) and run this again.');
    process.exitCode = 1;
  }
}
