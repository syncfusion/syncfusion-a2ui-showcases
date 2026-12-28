// Types shared by the server and the web app.

/** One A2UI component as it travels in updateComponents: an id, a component name, and its props. */
export type A2uiComponent = { id: string; component: string; [prop: string]: unknown };

/**
 * What the signed-in account may do with a data grid. The server sets it from the account's role and adds it to every
 * grid it streams, so it follows the viewer (a shared dashboard opens with the viewer's own features); the model never
 * sees or sets it.
 */
export type GridFeatures = {
  /** A filter row under the grid's header, filtering the rows already loaded. */
  filter: boolean;
  /** Excel and CSV download of the rows already loaded. */
  export: boolean;
};

/** One typed query a dashboard needs, and the data-model path its result is written to. */
export type DataQuery = { path: string; tool: string; args: Record<string, unknown> };

/**
 * A dashboard as the server last streamed it: the validated components (before presets) and the queries that fill
 * them. The browser keeps one per version and sends the current one back with a follow-up, so the server can change
 * only what the follow-up asks for. Everything in it is validated again on the way back in.
 */
export type DashboardDocument = {
  surfaceId: string;
  /** 1 for a new dashboard, one more for each follow-up. */
  revision: number;
  title: string;
  summary: string;
  queries: DataQuery[];
  components: A2uiComponent[];
};
