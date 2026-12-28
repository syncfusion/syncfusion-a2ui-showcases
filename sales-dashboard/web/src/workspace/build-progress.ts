// Progress of a dashboard build, from the server's events: understood → layout → components → live data → ready,
// each with the time it really took. The AI Builder draws these steps inside its working message.

export type BuildProgress = {
  action: 'new' | 'edit';
  /** Milliseconds since the request started at which each step finished. */
  understood?: number;
  /** Components the AI has written so far, while it is still writing. */
  drafted?: number;
  laidOut?: number;
  components?: { at: number; count: number; removed: number };
  queries: { done: number; total: number; failed: number };
  ready?: number;
  failed?: boolean;
};

// Details stay short (about 18 characters) so each fits its column of the tracker at desktop and tablet widths.
type Step = { label: string; detail: string; state: 'done' | 'now' | 'waiting' | 'failed' };

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function steps(p: BuildProgress): Step[] {
  const { understood, laidOut, components, queries, ready } = p;
  const at = understood === undefined ? 0 : laidOut === undefined ? 1 : components === undefined ? 2 : ready === undefined ? 3 : 5;
  const state = (i: number): Step['state'] => (p.failed && i === at ? 'failed' : i < at ? 'done' : i === at ? 'now' : 'waiting');
  return [
    { label: 'Understood', detail: understood !== undefined ? s(understood) : 'Reading question', state: state(0) },
    {
      label: p.action === 'edit' ? 'Change' : 'Layout',
      detail: laidOut !== undefined && understood !== undefined ? s(laidOut - understood) : at === 1 ? (p.drafted ? `Writing · ${p.drafted} parts` : 'AI is designing') : '—',
      state: state(1)
    },
    {
      label: 'Components',
      detail: components ? `${components.count} valid, ${components.removed} removed` : at === 2 ? 'Being checked' : '—',
      state: state(2)
    },
    {
      label: 'Live data',
      detail: queries.total ? queries.failed ? `${queries.done} of ${queries.total}, ${queries.failed} failed` : `${queries.done} of ${queries.total} ${queries.total === 1 ? 'query' : 'queries'}` : at >= 3 ? 'No queries needed' : '—',
      state: state(3)
    },
    { label: 'Ready', detail: ready !== undefined ? s(ready) : '—', state: ready !== undefined ? 'done' : state(4) }
  ];
}

/** Share of the build that is done, for the progress bar: each step counts equally, live data by queries done. */
export function completion(p: BuildProgress): number {
  if (p.ready !== undefined) return 1;
  let done = 0;
  if (p.understood !== undefined) done += 1;
  if (p.laidOut !== undefined) done += 1;
  else if (p.drafted) done += Math.min(0.8, p.drafted / 20);
  if (p.components) done += 1;
  if (p.queries.total) done += p.queries.done / p.queries.total;
  return Math.min(0.96, done / 4);
}
