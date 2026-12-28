// The connected sales data, as the server describes it for the Home screen.
export type DataSummary = { orders: number; tables: number; from: string; to: string; access: 'read_only' };

export async function getDataSummary(): Promise<DataSummary | null> {
  try {
    const res = await fetch('/api/data/summary', { cache: 'no-store' });
    return res.ok ? ((await res.json()) as DataSummary) : null;
  } catch {
    return null;
  }
}
