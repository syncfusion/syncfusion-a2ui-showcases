// What the dashboard area shows while the AI designs a new layout: the shape of a dashboard, with its space kept,
// so nothing jumps when the real components arrive.

export function BuildPlaceholder({ intent }: { intent: string | null }) {
  return (
    <div className="assembling" aria-busy="true" aria-label="The dashboard is being built">
      <p className="assembling-note">{intent ?? 'Reading your question…'}</p>
      <div className="g4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card sk-card">
            <div className="sk" style={{ height: 12, width: '45%' }} />
            <div className="sk" style={{ height: 26, width: '70%' }} />
            <div className="sk" style={{ height: 22 }} />
          </div>
        ))}
      </div>
      <div className="assembling-row">
        <div className="card wait"><b>Main chart</b><span className="cs">Waiting for the AI's layout</span></div>
        <div className="card wait"><b>Breakdown</b><span className="cs">Waiting for the AI's layout</span></div>
      </div>
      <div className="card wait wide"><b>Details</b><span className="cs">Nothing is shown until the server has checked it · this space is kept so nothing jumps</span></div>
    </div>
  );
}
