// SyncfusionAccumulationChart: the host's adapter for doughnut charts, registered in place of the published one.
// It renders the same EJ2 AccumulationChartComponent; the only difference is the schema, which declares the series
// dataSource as an A2UI binding so the chart receives the query's rows (see shared/src/schemas/accumulation-chart.ts).
import { createComponentImplementation } from '@a2ui/react/v0_9';
import {
  AccumulationChartComponent,
  AccumulationLegend,
  AccumulationTooltip,
  Inject,
  PieSeries
} from '@syncfusion/ej2-react-charts';
import { AccumulationChartApi } from '@sales/a2ui/accumulation-chart';

/** Rows the runtime resolved for a series, or none while the query is still running. */
const rowsOf = (value: unknown): object[] => (Array.isArray(value) ? value : []);

export const AccumulationChart = createComponentImplementation(AccumulationChartApi, ({ props }) => {
  const { accessibility, series, ...chart } = props as typeof props & Record<string, unknown>;
  const resolved = (series ?? []).map((s) => ({ ...s, dataSource: rowsOf(s.dataSource) }));
  const label = (accessibility as { label?: string } | undefined)?.label ?? resolved[0]?.name ?? 'Doughnut chart';
  return (
    <AccumulationChartComponent {...chart} series={resolved} title={undefined} accessibility={{ accessibilityDescription: label }}>
      <Inject services={[PieSeries, AccumulationLegend, AccumulationTooltip]} />
    </AccumulationChartComponent>
  );
});
