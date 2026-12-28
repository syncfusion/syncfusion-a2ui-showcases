// Doughnut chart schema for the host's own SyncfusionAccumulationChart adapter.
// The published adapter types every dataSource as a plain object, so the A2UI runtime never resolves a
// {path:"/data/<query>"} binding for it and the chart receives the binding instead of rows. This schema declares the
// series dataSource as a binding. The component guard decides which props the model may set; the presets add the look.
import { z } from 'zod';
import { AccessibilityAttributesSchema, DynamicValueSchema, type ComponentApi } from '@a2ui/web_core/v0_9';

const AccumulationSeriesSchema = z
  .object({
    type: z.enum(['Pie']).default('Pie').describe('Pie; the host presets give it a hole, so it draws as a doughnut.'),
    name: z.string().optional().describe('Series name, shown in the tooltip.'),
    xName: z.string().describe('Column holding each slice\'s group name.'),
    yName: z.string().describe('Column holding each slice\'s amount.'),
    dataSource: DynamicValueSchema.describe('Binding to a rows query: {"path":"/data/<query>"}.')
  })
  .passthrough();

export const AccumulationChartSchema = z
  .object({
    accessibility: AccessibilityAttributesSchema.optional(),
    series: z.array(AccumulationSeriesSchema).max(1).describe('Exactly one series.')
  })
  .passthrough();

export const AccumulationChartApi = { name: 'SyncfusionAccumulationChart', schema: AccumulationChartSchema } satisfies ComponentApi;
