import { useEffect, useState } from 'react';
import { ColumnDirective, ColumnsDirective, GridComponent, Inject as GridInject, Page, Sort } from '@syncfusion/ej2-react-grids';
import { Category, ChartComponent, ColumnSeries, Inject as ChartInject, SeriesCollectionDirective, SeriesDirective } from '@syncfusion/ej2-react-charts';
import { MessageProcessor, type SurfaceModel } from '@a2ui/web_core/v0_9';
import type { ReactComponentImplementation } from '@a2ui/react/v0_9';
import { syncfusionCatalog, SyncfusionA2UIProvider } from '@syncfusion/ej2-react-a2ui';

type Order = { id: string; region: string; netSales: number };
const processor = new MessageProcessor([syncfusionCatalog]);

// Sample rows, so the page runs as it is. In your app they come from your own API.
const orders: Order[] = [
  { id: '10248', region: 'North America', netSales: 1840.5 },
  { id: '10249', region: 'Europe', netSales: 1325 },
  { id: '10250', region: 'Asia Pacific', netSales: 980.75 },
  { id: '10251', region: 'Latin America', netSales: 612.4 },
  { id: '10252', region: 'Middle East & Africa', netSales: 455.2 }
];

export function SalesPage() {
  const [surface, setSurface] = useState<SurfaceModel<ReactComponentImplementation> | null>(null);
  useEffect(() => {
    const sub = processor.onSurfaceCreated((s) => setSurface(s as SurfaceModel<ReactComponentImplementation>));
    return () => sub.unsubscribe();
  }, []);

  // Your agent endpoint returns A2UI v0.9 messages; the processor builds only what the catalog allows.
  const ask = async (question: string) => {
    const res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }) });
    if (res.ok) processor.processMessages(await res.json());
  };

  return (
    <>
      <ChartComponent primaryXAxis={{ valueType: 'Category' }}>
        <ChartInject services={[ColumnSeries, Category]} />
        <SeriesCollectionDirective>
          <SeriesDirective dataSource={orders} xName="region" yName="netSales" type="Column" />
        </SeriesCollectionDirective>
      </ChartComponent>
      <GridComponent dataSource={orders} allowPaging allowSorting>
        <ColumnsDirective>
          <ColumnDirective field="id" headerText="Order" />
          <ColumnDirective field="region" headerText="Region" />
          <ColumnDirective field="netSales" headerText="Net sales" format="C2" />
        </ColumnsDirective>
        <GridInject services={[Page, Sort]} />
      </GridComponent>
      <input placeholder="Ask for another view" onKeyDown={(e) => e.key === 'Enter' && void ask(e.currentTarget.value)} />
      {surface ? <SyncfusionA2UIProvider surface={surface} /> : null}
    </>
  );
}
