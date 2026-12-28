// Heatmap schema for the host's own SyncfusionHeatMap adapter: one measure across two dimensions, read from a
// sales_matrix query (one row per cell). The published adapter only loads the module that reads JSON rows for bubble
// tiles, so rows from a query wouldn't draw; the host adapter turns the rows into the heatmap's own table instead.
// The component guard decides which props the model may set; the presets add the colours, labels and size.
import { z } from 'zod';
import { AccessibilityAttributesSchema, DynamicValueSchema, type ComponentApi } from '@a2ui/web_core/v0_9';

export const HeatMapSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    dataSource: DynamicValueSchema.describe('Binding to a sales_matrix query with two dimensions: {"path":"/data/<query>"}.'),
    dataSourceSettings: z
      .object({
        xDataMapping: z.string().describe('Dimension column across the top (for example "month").'),
        yDataMapping: z.string().describe('Dimension column down the side (for example "region").'),
        valueMapping: z.string().describe('Measure column that colours each cell (for example "net_sales").')
      })
      .passthrough()
  })
  .passthrough();

export const HeatMapApi = { name: 'SyncfusionHeatMap', schema: HeatMapSchema } satisfies ComponentApi;
