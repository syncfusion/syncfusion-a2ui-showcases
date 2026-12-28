// The Syncfusion HeatMap itself, loaded on first use. It draws the query's rows as a table of coloured cells: one
// dimension across, the other down (largest at the top), with short numbers in the cells and full ones in the tooltip.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  HeatMapComponent, Inject, Legend, Tooltip,
  type ICellEventArgs, type ILegendRenderEventArgs, type ITooltipEventArgs
} from '@syncfusion/ej2-react-heatmap';
import { compactNumber, fullNumber, toHeatMapTable, type ValueFormat } from '../heatmap-table';

type Settings = { xDataMapping?: string; yDataMapping?: string; valueMapping?: string };
type Look = Record<string, unknown>;

/** The props the server sends after the presets: the binding (resolved to rows here), the mappings and the look. */
export type HeatMapViewProps = {
  dataSource?: unknown;
  dataSourceSettings?: Settings;
  height?: string;
  width?: string;
  theme?: string;
  renderingMode?: string;
  valueFormat?: ValueFormat;
  paletteSettings?: Look;
  cellSettings?: Look;
  legendSettings?: Look;
  xAxis?: Look;
  yAxis?: Look;
  showTooltip?: boolean;
  allowSelection?: boolean;
};

const numberOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/**
 * Room beside the cells for the row labels and for a legend drawn at the side; the narrowest cell a label like "$312K"
 * fits in; the spacing slanted axis labels need; and the width below which the legend moves under the cells.
 */
const ROW_LABELS = 90;
const SIDE_LEGEND = 100;
const LABEL_MIN_CELL = 46;
const SLANTED_LABEL = 26;
const NARROW = 520;

/** The width of an element, kept up to date as it resizes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

export default function HeatMapView(props: HeatMapViewProps) {
  const rows = Array.isArray(props.dataSource) ? (props.dataSource as Record<string, unknown>[]) : [];
  const { xDataMapping: x = '', yDataMapping: y = '', valueMapping: value = '' } = props.dataSourceSettings ?? {};
  const table = useMemo(() => toHeatMapTable(rows, x, y, value), [rows, x, y, value]);
  const format = props.valueFormat ?? 'number';
  const { ref, width } = useWidth();
  // On a narrow panel the legend goes under the cells, so the cells keep the width, and shows only its two ends.
  const legendSettings = useMemo(() => (width > 0 && width < NARROW ? { ...props.legendSettings, position: 'Bottom', labelDisplayType: 'Edge' } : props.legendSettings), [props.legendSettings, width]);
  const legendBeside = /^(Right|Left)$/.test(String(legendSettings?.position ?? 'Right'));
  const cellWidth = width > 0 ? (width - ROW_LABELS - (legendBeside ? SIDE_LEGEND : 0)) / Math.max(1, table.xLabels.length) : 0;
  // Numbers in the cells only when every cell is wide enough to read one; the tooltip always has the full number.
  const cellSettings = useMemo(() => ({ ...props.cellSettings, showLabel: props.cellSettings?.showLabel !== false && cellWidth >= LABEL_MIN_CELL }), [props.cellSettings, cellWidth]);
  // Every second or third axis label when the slanted labels would run into each other; the tooltip still names each one.
  const xInterval = cellWidth > 0 ? Math.max(1, Math.ceil(SLANTED_LABEL / cellWidth)) : 1;

  const cellRender = (args: ICellEventArgs) => {
    const n = numberOf(args.value);
    args.displayText = n === null ? '' : compactNumber(n, format);
  };
  const tooltipRender = (args: ITooltipEventArgs) => {
    const n = numberOf(args.value);
    args.content = [`${args.yLabel} · ${args.xLabel}<br/><b>${n === null ? 'No sales' : fullNumber(n, format)}</b>`];
  };
  const legendRender = (args: ILegendRenderEventArgs) => {
    const n = Number(String(args.text).replace(/,/g, ''));
    if (args.text !== '' && Number.isFinite(n)) args.text = compactNumber(n, format);
  };

  return (
    <div ref={ref} className="a2-heatmap">
    <HeatMapComponent
      dataSource={table.data}
      xAxis={{ ...props.xAxis, labels: table.xLabels, interval: xInterval }}
      // The first row (the largest) at the top.
      yAxis={{ ...props.yAxis, labels: table.yLabels, isInversed: true }}
      paletteSettings={props.paletteSettings}
      cellSettings={cellSettings}
      legendSettings={legendSettings}
      showTooltip={props.showTooltip ?? true}
      allowSelection={props.allowSelection ?? false}
      theme={props.theme as never}
      renderingMode={props.renderingMode as never}
      width={props.width ?? '100%'}
      height={props.height ?? '240px'}
      cellRender={cellRender}
      tooltipRender={tooltipRender}
      legendRender={legendRender}
    >
      <Inject services={[Legend, Tooltip]} />
    </HeatMapComponent>
    </div>
  );
}
