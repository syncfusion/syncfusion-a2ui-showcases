// SyncfusionPivotView: the host's pivot table, registered in place of the published adapter (see
// shared/src/schemas/pivot-view.ts). The Syncfusion PivotView code and its styles load the first time a dashboard uses
// one, so other dashboards never download them.
import { Suspense } from 'react';
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { PivotViewApi } from '@sales/a2ui/pivot-view';
import type { PivotTableViewProps } from './PivotTableView';
import { lazyPart } from './lazy-part';

const PivotTableView = lazyPart(() => import('./PivotTableView'));

export const PivotTable = createComponentImplementation(PivotViewApi, ({ props }) => {
  const p = props as unknown as PivotTableViewProps;
  return (
    <Suspense fallback={<div className="a2-loading" style={{ height: p.height }} aria-busy="true" />}>
      <PivotTableView {...p} />
    </Suspense>
  );
});
