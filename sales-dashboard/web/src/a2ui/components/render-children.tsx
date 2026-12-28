// Renders an A2UI child list: a list of component ids, or template references with a base path. While a dashboard
// streams in, a container can name a child the model hasn't written yet; that child shows as an empty slot of the
// right kind (a KPI tile, a panel) and turns into the real component the moment it arrives.
import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import type { SurfaceComponentsModel } from '@a2ui/web_core/v0_9';

type ChildRef = string | { id: string; basePath?: string };
export type Build = (id: string, basePath?: string) => ReactNode;

/** The kind of placeholder an unwritten child gets. */
export type SlotKind = 'kpi' | 'panel' | 'block';

/** Whether a component exists on the surface, re-rendering when it is created or removed. */
function useComponentExists(components: SurfaceComponentsModel | undefined, id: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (!components) return () => {};
      const a = components.onCreated.subscribe((c) => { if (c.id === id) notify(); });
      const b = components.onDeleted.subscribe((d) => { if (d === id) notify(); });
      return () => { a.unsubscribe(); b.unsubscribe(); };
    },
    () => !components || !!components.get(id)
  );
}

/** The empty slot shown for a child that is named but not written yet. */
function PendingSlot({ kind, span }: { kind: SlotKind; span?: number }) {
  if (kind === 'kpi') {
    return (
      <div className="a2-kpi is-loading is-pending" aria-hidden="true">
        <span className="a2-kpi__skel a2-kpi__skel--label" />
        <span className="a2-kpi__skel a2-kpi__skel--value" />
        <span className="a2-kpi__skel a2-kpi__skel--foot" />
      </div>
    );
  }
  if (kind === 'panel') {
    return (
      <section className={`a2-panel span-${span ?? 12} size-regular is-pending`} aria-hidden="true">
        <header className="a2-panel__head"><span className="a2-panel__skel-title" /></header>
        <div className="a2-panel__body"><div className="a2-panel__loading"><span className="a2-panel__loading-bars"><i /><i /><i /><i /><i /><i /></span><span className="a2-panel__loading-text">Designing this panel…</span></div></div>
      </section>
    );
  }
  return <div className="a2-pending-block" aria-hidden="true" />;
}

function Child({ id, basePath, buildChild, components, slot, span }: { id: string; basePath?: string; buildChild: Build; components?: SurfaceComponentsModel; slot?: SlotKind; span?: number }) {
  const exists = useComponentExists(slot ? components : undefined, id);
  if (slot && !exists) return <PendingSlot kind={slot} span={span} />;
  return <>{buildChild(id, basePath)}</>;
}

type Options = { components?: SurfaceComponentsModel; slot?: SlotKind; spanFor?: (id: string) => number | undefined };

export function renderChildren(list: unknown, buildChild: Build, options: Options = {}): ReactNode[] {
  if (!Array.isArray(list)) return [];
  return (list as ChildRef[]).map((ref, i) => {
    const id = typeof ref === 'string' ? ref : ref.id;
    const basePath = typeof ref === 'string' ? undefined : ref.basePath;
    return (
      <Fragment key={`${id}-${basePath ?? i}`}>
        <Child id={id} basePath={basePath} buildChild={buildChild} components={options.components} slot={options.slot} span={options.spanFor?.(id)} />
      </Fragment>
    );
  });
}
