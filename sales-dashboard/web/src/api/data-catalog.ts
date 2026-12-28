// The connected sales data as the server describes it for the Connected data screen.
export type CatalogTable = { name: string; about: string; rows: number; scoped: boolean; columns: { name: string; type: string; about: string }[] };
export type DataCatalog = {
  tables: CatalogTable[];
  tools: { name: string; description: string }[];
  limits: { access: 'read_only'; timeoutMs: number; maxRows: number; concurrent: number };
  orderLines: number;
  from: string;
  to: string;
};
export type SampleRows = { columns: string[]; rows: Record<string, unknown>[]; scope: string };

const getJson = async <T,>(url: string): Promise<T | null> => {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
};

export const getDataCatalog = () => getJson<DataCatalog>('/api/data/catalog');
export const getSampleRows = (table: string) => getJson<SampleRows>(`/api/data/sample?table=${encodeURIComponent(table)}`);
