// Component catalog: the A2UI basic primitives, the Syncfusion components the guard allows, and the host app's
// layout components (Panel, Section, KpiRow, KpiTile).
// Built from public named exports only, so the bundler leaves out the components the dashboard never uses.
// The Syncfusion package itself is not modified; where an adapter needs a change, the host registers its own under the
// same component name.
import { Catalog } from '@a2ui/web_core/v0_9';
import { basicCatalog } from '@a2ui/react/v0_9';
import { SyncfusionChart } from '@syncfusion/ej2-react-a2ui/src/components/SyncfusionChart.js';
import { Grid } from './components/Grid';
import { CATALOG_ID } from '@sales/a2ui/constants';
import { AccumulationChart } from './components/AccumulationChart';
import { HeatMap } from './components/HeatMap';
import { PivotTable } from './components/PivotTable';
import { KpiRow } from './components/KpiRow';
import { KpiTile } from './components/KpiTile';
import { Panel } from './components/Panel';
import { Row } from './components/Row';
import { Section } from './components/Section';

/**
 * The Syncfusion components the guard lets the AI use. Registering only these keeps every other component family
 * (Maps, Diagram and the rest) out of the bundle; add one here and to the guard's allow-list together.
 */
const DASHBOARD_COMPONENTS = [
  SyncfusionChart,
  // The host's adapter, so the doughnut's data binding resolves (the published one leaves it unresolved).
  AccumulationChart,
  // The published grid adapter, loaded on first use.
  Grid,
  // The host's adapters, which load their Syncfusion code on first use and read rows from a query binding.
  HeatMap,
  PivotTable
];

export const salesCatalog = new Catalog(
  CATALOG_ID,
  // The host Row replaces the basic one (same layout), so panels still being written keep their place.
  [...[...basicCatalog.components.values()].filter((c) => c.name !== 'Row'), Row, ...DASHBOARD_COMPONENTS, Panel, Section, KpiRow, KpiTile],
  [...basicCatalog.functions.values()]
);
