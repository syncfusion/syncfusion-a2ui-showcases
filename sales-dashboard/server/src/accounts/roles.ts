// The three account types. Each account is named by its role, never by a person. A role fixes what data the account
// may see; the server applies that scope to every query, and neither the browser nor the model can change it.
import type { GridFeatures } from '@sales/a2ui/types';
import { ALL_REGIONS, scopeForRegions, type Scope } from '../tools/common.ts';

export const ROLE_IDS = ['sales_leader', 'regional_manager', 'developer'] as const;
export type RoleId = (typeof ROLE_IDS)[number];

export type RoleDefinition = {
  label: string;
  initials: string;
  /** Sign-in email of the role's demo account. */
  email: string;
  /** Regions the account may see; null means all of them. */
  regions: string[] | null;
  /** Environment variable holding the demo account's password (read by `npm run accounts`, never sent to the browser). */
  passwordVariable: string;
  /** What the account may do with a data grid; the server adds it to every grid it streams for the account. */
  grid: GridFeatures;
};

// Every account can filter the rows a grid has loaded. Downloading them to Excel or CSV is for the accounts that work
// across the whole business; the regional manager reads and filters Europe's rows in the app but can't download them.
export const ROLES: Record<RoleId, RoleDefinition> = {
  sales_leader: { label: 'Sales leader', initials: 'SL', email: 'sales.leader@northwind.example', regions: null, passwordVariable: 'DEMO_PASSWORD_SALES_LEADER', grid: { filter: true, export: true } },
  regional_manager: { label: 'Regional manager', initials: 'RM', email: 'regional.manager@northwind.example', regions: ['Europe'], passwordVariable: 'DEMO_PASSWORD_REGIONAL_MANAGER', grid: { filter: true, export: false } },
  developer: { label: 'Developer', initials: 'DV', email: 'developer@northwind.example', regions: null, passwordVariable: 'DEMO_PASSWORD_DEVELOPER', grid: { filter: true, export: true } }
};

export const isRoleId = (value: unknown): value is RoleId => (ROLE_IDS as readonly unknown[]).includes(value);

/** The data scope for an account's role and stored regions. */
export function scopeFor(regions: string[] | null): Scope {
  return regions?.length ? scopeForRegions(regions) : ALL_REGIONS;
}
