// Identifiers shared by the server and the web app. Changing one is a breaking change for both.

/** A2UI protocol version carried by every message. */
export const A2UI_VERSION = 'v0.9';

/** Id of the component catalog: the web app registers it, and the server validates against it. */
export const CATALOG_ID = 'northwind-sales-catalog';

/** Surface id of the main dashboard. */
export const DASHBOARD_SURFACE_ID = 'sales-dashboard';

/** Every data-model path the server fills from a typed query starts with this. Components may bind only under it. */
export const QUERY_DATA_ROOT = '/data/';

/** A query name, used as the data path segment: /data/<name>. */
export const QUERY_NAME_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;

/** Chart series types the dashboard model may use. The presets style each of them. */
export const CHART_SERIES_TYPES = ['Column', 'Bar', 'StackingColumn', 'StackingBar', 'Line', 'Spline', 'Area', 'SplineArea', 'StackingArea'] as const;

/** Number formats the model may put on a chart axis: currency, count, percent. */
export const AXIS_LABEL_FORMATS = ['c0', 'c2', 'n0', 'n1', 'p0', 'p1'] as const;

/** Number formats for a grid column: currency, count, percent of a 0..1 value. */
export const GRID_COLUMN_FORMATS = ['C0', 'C2', 'N0', 'N1', 'P0', 'P1'] as const;

/** Most columns a data grid may show; more do not fit a dashboard panel. */
export const GRID_MAX_COLUMNS = 10;

/** Components that show query results. A dashboard opens on screen only once it has one of these. */
export const DATA_COMPONENTS: ReadonlySet<string> = new Set([
  'SyncfusionChart', 'SyncfusionAccumulationChart', 'SyncfusionDataGrid', 'SyncfusionHeatMap', 'SyncfusionPivotView', 'KpiTile'
]);

/**
 * Data-model root for what the server adds about a query result (for example a grid's "showing 500 of 1,240" line).
 * The model cannot bind to it; only the server's presets do.
 */
export const QUERY_META_ROOT = '/meta/';
