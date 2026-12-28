import { useEffect, type RefObject } from 'react';

type Ej2Instance = {
  refresh?: () => void;
  layoutRefresh?: () => void;
  chartResize?: () => void;
  accumulationResize?: () => void;
  sparklineResize?: () => void;
  heatMapResize?: (e?: Event) => void;
};
type Ej2Element = HTMLElement & { ej2_instances?: Ej2Instance[] };

/**
 * Redraws one Syncfusion component at its container's new size. Each component's own resize method is used where it
 * has one: `refresh()` rebuilds the component from scratch and replays its entrance animation, so a panel that only got
 * a few pixels wider or narrower would visibly redraw.
 */
function resizeInstance(instance: Ej2Instance | undefined) {
  if (!instance) return;
  if (instance.layoutRefresh) instance.layoutRefresh();
  else if (instance.chartResize) instance.chartResize();
  else if (instance.accumulationResize) instance.accumulationResize();
  else if (instance.sparklineResize) instance.sparklineResize();
  else if (instance.heatMapResize) instance.heatMapResize();
  else instance.refresh?.();
}

/**
 * Syncfusion charts size themselves when they render and when the window resizes, but not when only their container
 * changes (a panel reflowing from 8 to 12 columns, the AI Builder panel opening or closing). This watches the container and
 * asks each Syncfusion component inside to redraw at the new width.
 * `present` re-runs the hook when the container only appears later (a tile's sparkline arrives with its data).
 */
export function useChartAutoResize(ref: RefObject<HTMLElement | null>, present = true, selector = '.e-chart, .e-sparkline, .e-accumulationchart, .e-heatmap, .e-pivotview') {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let last = Math.round(el.getBoundingClientRect().width);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (Math.abs(width - last) < 2) return;
      last = width;
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Redraw at the new size without replaying the entrance animation.
        for (const c of el.querySelectorAll<Ej2Element>(selector)) resizeInstance(c.ej2_instances?.[0]);
      }, 120);
    });
    ro.observe(el);
    return () => { clearTimeout(timer); ro.disconnect(); };
  }, [ref, present, selector]);
}
