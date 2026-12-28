// KpiTile: one headline metric, bound to a KPI query result. Formatting, the change indicator, the comparison line
// and the sparkline are all decided here, never by the model.
import { useRef } from 'react';
import { createComponentImplementation } from '@a2ui/react/v0_9';
import { SurfaceErrorBoundary } from '@syncfusion/ej2-react-a2ui/src/SurfaceErrorBoundary.js';
import { Inject, SparklineComponent, SparklineTooltip } from '@syncfusion/ej2-react-charts';
import { KpiTileApi } from '@sales/a2ui/layout-components';
import { PALETTE } from '@sales/a2ui/component-presets';
import { formatChange, formatExact, formatValue, isKpiDatum, sparkFormat, sparkPoints } from '../../lib/number-format';
import { useChartAutoResize } from '../hooks/useChartAutoResize';

/** Render count per tile id. The diagnostics panel uses it to confirm that a data update does not rebuild the tile. */
export const tileRenders: Record<string, number> = {};

export const KpiTile = createComponentImplementation(KpiTileApi, ({ props, context }) => {
  const id = context.componentModel.id;
  tileRenders[id] = (tileRenders[id] ?? 0) + 1;
  const d = isKpiDatum(props.data) ? props.data : null;
  const labelId = `${id}-label`;
  const sparkRef = useRef<HTMLDivElement>(null);
  useChartAutoResize(sparkRef, !!d && props.sparkline !== false);

  if (!d) {
    // The binding hasn't been filled yet: hold the tile's size so nothing jumps when the number arrives.
    return (
      <div className="a2-kpi is-loading" data-kpi-id={id} aria-busy="true" aria-labelledby={labelId}>
        <span className="a2-kpi__label" id={labelId}>{props.label ?? 'Loading'}</span>
        <span className="a2-kpi__skel a2-kpi__skel--value" />
        <span className="a2-kpi__skel a2-kpi__skel--foot" />
        <span className="a2-kpi__skel a2-kpi__skel--spark" />
      </div>
    );
  }

  const label = props.label ?? d.label;
  const change = formatChange(d);
  const points = props.sparkline === false ? [] : sparkPoints(d);
  return (
    <div className="a2-kpi" data-kpi-id={id} data-metric={d.metric} role="group" aria-labelledby={labelId}>
      <span className="a2-kpi__label" id={labelId} title={`${label} · ${d.period_label}`}>{label}</span>
      <div className="a2-kpi__value" title={`${formatExact(d.value, d.format)} · ${d.period_label}`}>
        <span aria-hidden="true">{formatValue(d.value, d.format)}</span>
        <span className="sr-only">{formatExact(d.value, d.format)} in {d.period_label}</span>
      </div>
      <div className="a2-kpi__foot">
        <span className={`a2-kpi__chg tone-${change.tone}`} aria-hidden="true">{change.text}</span>
        <span className="sr-only">{change.spoken}</span>
        {d.compare_label && d.previous !== null ? (
          <span className="a2-kpi__cmp" title={`${d.compare_label}: ${formatExact(d.previous, d.format)}`}>
            vs {d.compare_label} · {formatValue(d.previous, d.format)}
          </span>
        ) : null}
      </div>
      {points.length > 1 ? (
        <div className="a2-kpi__spark" aria-hidden="true" ref={sparkRef}>
          <SurfaceErrorBoundary renderFallback={() => null}>
            <SparklineComponent
              id={`${id}-spark`}
              height="38px"
              width="100%"
              type="Area"
              valueType="Category"
              dataSource={points}
              xName="x"
              yName="y"
              fill={PALETTE[0]}
              opacity={0.14}
              lineWidth={2}
              border={{ color: PALETTE[0], width: 2 }}
              theme="Fluent2"
              format={sparkFormat(d.format)}
              useGroupingSeparator
              padding={{ left: 0, right: 0, top: 4, bottom: 2 }}
              containerArea={{ background: 'transparent', border: { width: 0 } }}
              tooltipSettings={{ visible: true, format: '${x}: ${y}', trackLineSettings: { visible: true, color: '#94a3b8', width: 1 } }}
            >
              <Inject services={[SparklineTooltip]} />
            </SparklineComponent>
          </SurfaceErrorBoundary>
        </div>
      ) : null}
    </div>
  );
});
