// KpiRow: three to five KPI tiles of equal size. The responsive grid is defined in the host app's stylesheet.
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { KpiRowApi } from '@sales/a2ui/layout-components';
import { renderChildren, type Build } from './render-children';

export const KpiRow = createComponentImplementation(KpiRowApi, ({ props, buildChild, context }) => {
  const items = renderChildren(props.children, buildChild as Build, { components: context.surfaceComponents, slot: 'kpi' });
  return (
    <div className="a2-kpirow" data-kpirow-id={context.componentModel.id} data-count={items.length} role="list">
      {items.map((item, i) => <div role="listitem" className="a2-kpirow__item" key={i}>{item}</div>)}
    </div>
  );
});
