// Row: the host app's version of the A2UI basic Row, with the same flex layout. While a dashboard streams in, a panel
// the row names but the model hasn't written yet shows as an empty panel at the width it will take, so the row keeps
// its shape instead of reflowing as each panel arrives.
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { RowApi } from '@a2ui/web_core/v0_9/basic_catalog';
import { renderChildren, type Build } from './render-children';

const SPANS = [4, 6, 8, 12];

/** The span for a panel not written yet: the columns its written siblings leave, shared evenly, snapped to a panel span. */
function pendingSpan(spans: (number | undefined)[]): number {
  const used = spans.reduce<number>((t, s) => t + (s ?? 0), 0);
  const open = spans.filter((s) => s === undefined).length;
  if (!open) return 12;
  const share = Math.max(4, Math.floor((12 - used) / open));
  return SPANS.reduce((best, s) => (Math.abs(s - share) < Math.abs(best - share) ? s : best), 12);
}

export const Row = createComponentImplementation(RowApi, ({ props, buildChild, context }) => {
  const components = context.surfaceComponents;
  const ids = (Array.isArray(props.children) ? props.children : []).map((c: unknown) => (typeof c === 'string' ? c : (c as { id: string }).id));
  const spanOf = (id: string) => {
    const c = components.get(id);
    if (!c) return undefined;
    const s = (c.properties as { span?: unknown }).span;
    return typeof s === 'number' ? s : 12;
  };
  const open = pendingSpan(ids.map(spanOf));
  return (
    <div className="a2-row" style={{ display: 'flex', flexDirection: 'row', gap: 'var(--a2ui-row-gap, var(--a2ui-spacing-m))' }}>
      {renderChildren(props.children, buildChild as Build, { components, slot: 'panel', spanFor: (id) => spanOf(id) ?? open })}
    </div>
  );
});
