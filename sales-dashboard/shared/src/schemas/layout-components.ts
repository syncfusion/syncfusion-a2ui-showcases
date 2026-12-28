// Schemas of the host app's own layout components: Panel, Section, KpiRow and KpiTile.
// The model sets structure, wording and data bindings. Every number comes from a query, and every visual choice
// (colours, spacing, typography, chart styling) comes from the host app.
// The web app renders these components; the server validates the model's output against the same schemas.
import { z } from 'zod';
import { AccessibilityAttributesSchema, ChildListSchema, DynamicStringSchema, DynamicValueSchema } from '@a2ui/web_core/v0_9';
import type { ComponentApi } from '@a2ui/web_core/v0_9';

// ----------------------------------------------------------------------------------------------------------- Panel
// The frame around one Syncfusion component.
export const PANEL_SPANS = [3, 4, 6, 8, 12] as const;

export const PanelSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    title: z.string().describe('Panel heading, plain words, no numbers.'),
    subtitle: z.string().optional().describe('One short line under the heading, such as the period or scope.'),
    span: z
      .union([z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)])
      .default(12)
      .describe('Columns out of 12 on desktop. Tablets and phones reflow by the host app\'s rules.'),
    size: z.enum(['compact', 'regular', 'tall']).default('regular').describe('Height preset. Panels in one row should share a size.'),
    child: z.string().describe('Id of the one component inside the panel.'),
    footer: DynamicStringSchema.optional().describe('Set by the server, never by the model: a line under a data grid saying how many rows are loaded and how many matched.'),
    tools: z
      .array(z.enum(['excel', 'csv']))
      .optional()
      .describe('Set by the server, never by the model: the download buttons the signed-in account may use on the grid inside.')
  })
  .strict();

export const PanelApi = { name: 'Panel', schema: PanelSchema } satisfies ComponentApi;

// ---------------------------------------------------------------------------------------- Section, KpiRow, KpiTile
export const KPI_ROW_MIN = 3;
export const KPI_ROW_MAX = 5;
/** The headline numbers sales_overview returns, so the only metrics a KpiTile can bind to. */
export const KPI_METRICS = ['net_sales', 'orders', 'aov', 'units', 'margin'] as const;

export const SectionSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    title: z.string().min(1).max(80).describe('Section heading in plain words, no numbers. For example "Headline numbers".'),
    description: DynamicStringSchema.optional().describe('One short line under the heading. Literal text, or {path:"/data/<query>/caption"} of a sales_overview query for the period and scope.'),
    children: ChildListSchema.describe('Ids of what the section holds, top to bottom: at most one KpiRow, then Rows of Panels.')
  })
  .strict();

export const KpiRowSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    children: ChildListSchema.describe(`Ids of ${KPI_ROW_MIN} to ${KPI_ROW_MAX} KpiTiles, most important first.`)
  })
  .strict();

export const KpiTileSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    data: DynamicValueSchema.describe('Binding to one headline number from a sales_overview query: {path:"/data/<query>/metrics/<metric>"}, where metric is net_sales, orders, aov, units or margin. Never a literal number.'),
    label: z.string().min(1).max(40).optional().describe('Overrides the metric\'s own name. Leave out to use the glossary name.'),
    sparkline: z.boolean().default(true).describe('Show the small trend line under the number.')
  })
  .strict();

export const SectionApi = { name: 'Section', schema: SectionSchema } satisfies ComponentApi;
export const KpiRowApi = { name: 'KpiRow', schema: KpiRowSchema } satisfies ComponentApi;
export const KpiTileApi = { name: 'KpiTile', schema: KpiTileSchema } satisfies ComponentApi;
