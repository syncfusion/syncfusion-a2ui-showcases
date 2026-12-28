// SyncfusionGrid: the published grid adapter, registered under its own name but loaded the first time a dashboard
// shows a grid, so dashboards without one never download the grid code.
import { Suspense } from 'react';
import { SyncfusionGridApi } from '@syncfusion/ej2-react-a2ui/src/components/SyncfusionGrid.api.js';

import { lazyPart } from './lazy-part';

const GridView = lazyPart(() => import('./GridView'));

const api = SyncfusionGridApi as { name: string; schema: unknown };

export const Grid = {
  name: api.name,
  schema: api.schema,
  render: (args: Record<string, unknown>) => (
    <Suspense fallback={<div className="a2-loading" style={{ height: 320 }} aria-busy="true" />}>
      <GridView {...args} />
    </Suspense>
  )
};
