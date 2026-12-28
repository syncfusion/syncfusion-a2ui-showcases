// SyncfusionHeatMap: the host's heatmap, registered in place of the published adapter (see shared/src/schemas/heatmap.ts).
// The Syncfusion HeatMap code loads the first time a dashboard uses one, so other dashboards never download it.
import { Suspense } from 'react';
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { HeatMapApi } from '@sales/a2ui/heatmap';
import type { HeatMapViewProps } from './HeatMapView';
import { lazyPart } from './lazy-part';

const HeatMapView = lazyPart(() => import('./HeatMapView'));

export const HeatMap = createComponentImplementation(HeatMapApi, ({ props }) => {
  const p = props as unknown as HeatMapViewProps;
  return (
    <Suspense fallback={<div className="a2-loading" style={{ height: p.height }} aria-busy="true" />}>
      <HeatMapView {...p} />
    </Suspense>
  );
});
