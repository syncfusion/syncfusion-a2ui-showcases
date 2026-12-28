import { useEffect, useReducer, useRef, useState } from 'react';
import { createComponentImplementation } from '@a2ui/react/v0_9';
import type { SurfaceComponentsModel } from '@a2ui/web_core/v0_9';
import { SurfaceErrorBoundary } from '@syncfusion/ej2-react-a2ui/src/SurfaceErrorBoundary.js';
import { PanelApi } from '@sales/a2ui/layout-components';
import { useChartAutoResize } from '../hooks/useChartAutoResize';
import { exportGrid, GRID_TOOL_LABELS, panelExtras } from '../grid-export';

// Panel: the frame around one Syncfusion component. The model sets the title, subtitle, span and size preset;
// the frame's look comes from the host app's stylesheet. Around a grid, the server may add a footer line and the
// download buttons the signed-in account is allowed.

/** The type of the panel's child, kept current when the child is replaced by a component of another type. */
function useChildType(components: SurfaceComponentsModel, id: string | undefined): string | undefined {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!id) return;
    const created = components.onCreated.subscribe((c) => { if (c.id === id) refresh(); });
    const deleted = components.onDeleted.subscribe((d) => { if (d === id) refresh(); });
    return () => { created.unsubscribe(); deleted.unsubscribe(); };
  }, [components, id]);
  return id ? components.get(id)?.type : undefined;
}

/** The data path the panel's child reads (its dataSource binding), if any. */
function childDataPath(components: SurfaceComponentsModel, id: string | undefined): string | undefined {
  const source = id ? (components.get(id)?.properties as { dataSource?: { path?: unknown } } | undefined)?.dataSource : undefined;
  return typeof source?.path === 'string' ? source.path : undefined;
}

/**
 * Whether the rows the child reads have arrived. While a dashboard streams in, a panel can be on screen before its
 * query has finished; it shows a loading state until then instead of empty axes.
 */
function useDataArrived(context: { dataContext: { subscribeDynamicValue<V>(v: unknown, f: (v: V | undefined) => void): { value: V | undefined; unsubscribe(): void } } }, path: string | undefined): boolean {
  const [arrived, setArrived] = useState(true);
  useEffect(() => {
    if (!path) { setArrived(true); return; }
    const sub = context.dataContext.subscribeDynamicValue<unknown>({ path }, (v) => setArrived(v !== undefined && v !== null));
    setArrived(sub.value !== undefined && sub.value !== null);
    return () => sub.unsubscribe();
  }, [context, path]);
  return arrived;
}

/** Render count per panel id. The diagnostics panel uses it to confirm that a data update does not rebuild the frame. */
export const panelRenders: Record<string, number> = {};

export const Panel = createComponentImplementation(PanelApi, ({ props, buildChild, context }) => {
  const id = context.componentModel.id;
  panelRenders[id] = (panelRenders[id] ?? 0) + 1;
  const span = props.span ?? 12;
  const size = props.size ?? 'regular';
  const titleId = `${id}-title`;
  const bodyRef = useRef<HTMLDivElement>(null);
  useChartAutoResize(bodyRef);
  const childType = useChildType(context.surfaceComponents, props.child);
  const { tools, footer } = panelExtras(childType, props.tools, props.footer);
  const arrived = useDataArrived(context as never, childDataPath(context.surfaceComponents, props.child));
  const loading = !childType || !arrived;
  return (
    <section className={`a2-panel span-${span} size-${size}${loading ? ' is-loading' : ''}`} aria-busy={loading || undefined} data-panel-id={id} data-tools={tools.join(' ')} aria-labelledby={titleId}>
      <header className="a2-panel__head">
        <div className="a2-panel__text">
          <h3 className="a2-panel__title" id={titleId}>{props.title}</h3>
          {props.subtitle ? <p className="a2-panel__sub">{props.subtitle}</p> : null}
        </div>
        {tools.length ? (
          <div className="a2-panel__tools" role="group" aria-label={`Download ${props.title}`}>
            {tools.map((tool) => (
              <button key={tool} type="button" className="a2-panel__tool" title={GRID_TOOL_LABELS[tool].title} onClick={() => exportGrid(bodyRef.current, tool, props.title)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" /></svg>
                {GRID_TOOL_LABELS[tool].label}
              </button>
            ))}
          </div>
        ) : null}
      </header>
      <div className="a2-panel__body" ref={bodyRef}>
        {loading ? (
          <div className="a2-panel__loading" aria-hidden="true">
            <span className="a2-panel__loading-bars"><i /><i /><i /><i /><i /><i /></span>
            <span className="a2-panel__loading-text">{childType ? 'Filling with live data…' : 'Adding the chart…'}</span>
          </div>
        ) : null}
        {props.child && childType ? (
          <SurfaceErrorBoundary
            renderFallback={(err: Error) => (
              <div role="alert" className="a2-panel__error">This part couldn't be shown: {err.message}</div>
            )}
          >
            {buildChild(props.child)}
          </SurfaceErrorBoundary>
        ) : null}
      </div>
      {footer ? <p className="a2-panel__foot">{footer}</p> : null}
    </section>
  );
});
