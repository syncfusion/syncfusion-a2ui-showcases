// The Syncfusion data grid itself, loaded on first use with its stylesheets: the published grid adapter, unchanged.
// Imported from the adapter's own module rather than the package index, so only dashboards with a grid download it.
import type { ReactNode } from 'react';
import { SyncfusionGrid } from '@syncfusion/ej2-react-a2ui/src/components/SyncfusionGrid.js';
import '@syncfusion/ej2-fluent2-theme/styles/grid/grid.css';
import '@syncfusion/ej2-fluent2-theme/styles/pager/pager.css';

type RenderArgs = Record<string, unknown>;
const GridRender = (SyncfusionGrid as { render: (args: RenderArgs) => ReactNode }).render;

export default function GridView(args: RenderArgs) {
  return <GridRender {...args} />;
}
