import { ColumnDirective, ColumnsDirective, GridComponent, Inject as GridInject, Page, Sort } from '@syncfusion/ej2-react-grids';
import { Category, ChartComponent, ColumnSeries, Inject as ChartInject, SeriesCollectionDirective, SeriesDirective } from '@syncfusion/ej2-react-charts';

type Order = { id: string; region: string; netSales: number };

// Sample rows, so the page runs as it is. In your app they come from your own API.
const orders: Order[] = [
  { id: '10248', region: 'North America', netSales: 1840.5 },
  { id: '10249', region: 'Europe', netSales: 1325 },
  { id: '10250', region: 'Asia Pacific', netSales: 980.75 },
  { id: '10251', region: 'Latin America', netSales: 612.4 },
  { id: '10252', region: 'Middle East & Africa', netSales: 455.2 }
];

export function SalesPage() {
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
    </>
  );
}
