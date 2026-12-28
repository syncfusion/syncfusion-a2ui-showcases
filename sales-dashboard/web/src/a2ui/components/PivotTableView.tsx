// The Syncfusion PivotView itself, loaded on first use with its stylesheet. It cross-tabulates the query's rows with
// the fields and formats the server set. Only the modules the presets switch on are loaded: Excel and CSV export for
// accounts that may download, nothing else (no field list, grouping bar, toolbar or chart).
import { useMemo, type ComponentProps } from 'react';
import { ExcelExport, Inject, PivotViewComponent } from '@syncfusion/ej2-react-pivotview';
import '@syncfusion/ej2-fluent2-theme/styles/grid/grid.css';
import '@syncfusion/ej2-fluent2-theme/styles/pager/pager.css';
import '@syncfusion/ej2-fluent2-theme/styles/pivotview/pivotview.css';
import { pivotHeight } from '../pivot-height';

type DataSourceSettings = NonNullable<ComponentProps<typeof PivotViewComponent>['dataSourceSettings']>;

/** The props the server sends after the presets: the binding (resolved to rows here), the fields and the look. */
export type PivotTableViewProps = {
  dataSource?: unknown;
  dataSourceSettings?: Record<string, unknown>;
  height?: number;
  width?: string;
  gridSettings?: Record<string, unknown>;
  showTooltip?: boolean;
  enableValueSorting?: boolean;
  allowExcelExport?: boolean;
};

export default function PivotTableView(props: PivotTableViewProps) {
  const rows = Array.isArray(props.dataSource) ? (props.dataSource as Record<string, unknown>[]) : [];
  const fields = JSON.stringify(props.dataSourceSettings ?? {});
  const height = useMemo(() => (rows.length ? pivotHeight(rows, JSON.parse(fields), props.height ?? 300) : props.height ?? 300), [rows, fields, props.height]);
  // One settings object per change of rows or fields: a new object on every render would make the pivot rebuild itself.
  const settings = useMemo(() => ({ ...(JSON.parse(fields) as DataSourceSettings), dataSource: rows }), [rows, fields]);
  const gridSettings = useMemo(() => props.gridSettings, [JSON.stringify(props.gridSettings)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Drawn once the rows arrive, at the height they need. The pivot table doesn't take a new height after it has drawn,
  // so a filter that changes the number of rows draws it again.
  if (!rows.length) return <div className="a2-loading" style={{ height }} aria-busy="true" />;
  return (
    <PivotViewComponent
      key={height}
      dataSourceSettings={settings}
      gridSettings={gridSettings as never}
      height={height}
      width={props.width ?? '100%'}
      showTooltip={props.showTooltip ?? true}
      enableValueSorting={props.enableValueSorting ?? true}
      allowExcelExport={props.allowExcelExport ?? false}
    >
      <Inject services={props.allowExcelExport ? [ExcelExport] : []} />
    </PivotViewComponent>
  );
}
