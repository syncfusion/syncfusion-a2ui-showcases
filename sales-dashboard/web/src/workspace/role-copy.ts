// Words that change with the signed-in role: the Home greeting and the AI Builder's welcome. Accounts are named by role
// (Sales leader, Regional manager, Developer), so the greeting uses the role label, never a person's name.
import type { RoleId } from '../api/session';

/** The region part of a scope label: 'Europe region data' → 'Europe'; 'All regions' stays as it is. */
export const scopeName = (scope: string) => scope.replace(/\s+(region data|only)$/i, '');

/** 'morning' before noon, 'afternoon' until 6 pm, then 'evening'. */
function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export type HomeGreeting = { title: string; body: string; pill: string };

/**
 * The Home header for a role.
 * @param label The role label shown in the account chip, for example 'Regional manager'.
 * @param hour The local hour, 0 to 23.
 * @param period The period the classic sales data covers, for example 'Q3 2026'; 'last quarter' when not known yet.
 * @param scope The account's scope label; only the Regional manager's copy uses it (default 'Europe region data').
 */
export function homeGreeting(role: RoleId, label: string, hour: number, period?: string, scope = 'Europe region data'): HomeGreeting {
  const title = `Good ${partOfDay(hour)}, ${label}`;
  const q = period?.trim() || 'last quarter';
  switch (role) {
    case 'sales_leader':
      return {
        title,
        body: `Here's the whole business for ${q}. Ask for any view across all five regions; tables you build can be downloaded to Excel or CSV.`,
        pill: 'All regions · read only'
      };
    case 'regional_manager': {
      const region = scopeName(scope);
      return {
        title,
        body: `Here's ${region} for ${q}. Every dashboard you build is limited to ${region} by the server, whatever you ask. Filter tables on screen; downloads are off for this account.`,
        pill: `${region} region data · read only`
      };
    }
    case 'developer':
      return {
        title,
        body: 'All regions, with the build log, render checks and the guard check. Every answer shows its model calls, guard decisions, queries and A2UI messages.',
        pill: 'All regions · diagnostics on'
      };
  }
}

export type BuilderWelcome = { title: string; body: string };

/** The AI Builder's empty-state heading and line for a role and scope. */
export function builderWelcome(role: RoleId, scope: string): BuilderWelcome {
  const region = scopeName(scope);
  switch (role) {
    case 'sales_leader':
      return {
        title: 'Ask about any region',
        body: 'Ask a question about sales and a dashboard is built from the live data. Ask for a change and only that part is rebuilt.'
      };
    case 'regional_manager':
      return {
        title: `Ask about ${region}'s sales`,
        body: `Every dashboard is limited to ${region} by the server, whatever you ask. Ask a question to build one, then ask for changes.`
      };
    case 'developer':
      return {
        title: 'Build one, then see how it was made',
        body: 'Each answer records its model calls, guard decisions, queries and A2UI messages. Open the build details after any answer.'
      };
  }
}
