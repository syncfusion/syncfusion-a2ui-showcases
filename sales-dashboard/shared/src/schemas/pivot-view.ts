// Pivot table schema for the host's own SyncfusionPivotView adapter: dimensions on rows and columns, measures in the
// cells, with totals the user can expand and collapse. It reads a sales_matrix query (one row per cell), whose measures
// add up, so the pivot's totals are always right. The published adapter expects the rows inside dataSourceSettings,
// where the A2UI runtime doesn't resolve a binding, and loads every pivot feature; the host adapter takes the rows
// from a top-level dataSource binding and loads only what the presets switch on.
import { z } from 'zod';
import { AccessibilityAttributesSchema, DynamicValueSchema, type ComponentApi } from '@a2ui/web_core/v0_9';

const PivotFieldSchema = z
  .object({
    name: z.string().describe('A column of the query.'),
    caption: z.string().optional().describe('Header text; the host names the field when left out.')
  })
  .passthrough();

export const PivotViewSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    dataSource: DynamicValueSchema.describe('Binding to a sales_matrix query: {"path":"/data/<query>"}.'),
    dataSourceSettings: z
      .object({
        rows: z.array(PivotFieldSchema).min(1).max(2).describe('One or two dimensions down the side.'),
        columns: z.array(PivotFieldSchema).max(1).optional().describe('At most one dimension across the top.'),
        values: z.array(PivotFieldSchema).min(1).max(3).describe('One to three measures in the cells.')
      })
      .passthrough()
  })
  .passthrough();

export const PivotViewApi = { name: 'SyncfusionPivotView', schema: PivotViewSchema } satisfies ComponentApi;
