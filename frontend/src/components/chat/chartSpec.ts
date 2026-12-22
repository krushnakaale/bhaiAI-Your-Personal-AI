export interface ChartDatum {
  label: string;
  value: number;
}

export interface ChartSpec {
  type?: 'bar' | 'line';
  title?: string;
  unit?: string;
  data: ChartDatum[];
}

export function parseChartSpec(raw: string): ChartSpec | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ChartSpec>;
    if (!Array.isArray(parsed.data) || parsed.data.length === 0) return null;
    const validData = parsed.data.filter(
      (item): item is ChartDatum =>
        Boolean(item) &&
        typeof item.label === 'string' &&
        typeof item.value === 'number' &&
        Number.isFinite(item.value),
    );
    if (validData.length === 0) return null;
    return {
      type: parsed.type === 'line' ? 'line' : 'bar',
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
      unit: typeof parsed.unit === 'string' ? parsed.unit : undefined,
      data: validData,
    };
  } catch {
    return null;
  }
}
