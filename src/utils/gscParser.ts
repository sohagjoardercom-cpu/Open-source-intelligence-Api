import type { GscDataset, GscDateRow, GscPageRow, GscQueryRow } from '../types/seo';

function parseCsvLines(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"' && normalized[i + 1] === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function parseNumber(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/,/g, '').replace(/%/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseCtr(val: string | undefined): number {
  if (!val) return 0;
  const trimmed = val.trim();
  const num = parseNumber(trimmed);
  if (trimmed.endsWith('%') || num > 1) {
    return Math.max(0, Math.min(1, num / 100));
  }
  return Math.max(0, Math.min(1, num));
}

export interface ParsedGscImport {
  kind: 'queries' | 'pages' | 'dates';
  queries: GscQueryRow[];
  pages: GscPageRow[];
  dates: GscDateRow[];
}

export function parseGscCsv(csvText: string): ParsedGscImport {
  const rows = parseCsvLines(csvText);
  if (rows.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const clicksIdx = headers.findIndex((h) => h.includes('click'));
  const impIdx = headers.findIndex((h) => h.includes('impression'));
  const ctrIdx = headers.findIndex((h) => h.includes('ctr'));
  const posIdx = headers.findIndex((h) => h.includes('position'));

  if (clicksIdx === -1 || impIdx === -1) {
    throw new Error(
      'Unrecognized Search Console CSV format. Expected Clicks and Impressions columns.'
    );
  }

  const firstCol = headers[0];
  const dataRows = rows.slice(1);

  if (firstCol.includes('page') || firstCol.includes('url')) {
    const pages: GscPageRow[] = dataRows
      .filter((r) => r[0])
      .map((r) => ({
        page: r[0],
        clicks: Math.round(parseNumber(r[clicksIdx])),
        impressions: Math.round(parseNumber(r[impIdx])),
        ctr: ctrIdx !== -1 ? parseCtr(r[ctrIdx]) : 0,
        position: posIdx !== -1 ? Number(parseNumber(r[posIdx]).toFixed(1)) : 0,
      }));
    return { kind: 'pages', queries: [], pages, dates: [] };
  }

  if (firstCol.includes('date')) {
    const dates: GscDateRow[] = dataRows
      .filter((r) => r[0])
      .map((r) => ({
        date: r[0],
        clicks: Math.round(parseNumber(r[clicksIdx])),
        impressions: Math.round(parseNumber(r[impIdx])),
        ctr: ctrIdx !== -1 ? parseCtr(r[ctrIdx]) : 0,
        position: posIdx !== -1 ? Number(parseNumber(r[posIdx]).toFixed(1)) : 0,
      }));
    return { kind: 'dates', queries: [], pages: [], dates };
  }

  const queries: GscQueryRow[] = dataRows
    .filter((r) => r[0])
    .map((r) => ({
      query: r[0],
      clicks: Math.round(parseNumber(r[clicksIdx])),
      impressions: Math.round(parseNumber(r[impIdx])),
      ctr: ctrIdx !== -1 ? parseCtr(r[ctrIdx]) : 0,
      position: posIdx !== -1 ? Number(parseNumber(r[posIdx]).toFixed(1)) : 0,
    }));

  return { kind: 'queries', queries, pages: [], dates: [] };
}

export function getExpectedCtrForPosition(position: number): number {
  if (position <= 1.5) return 0.25;
  if (position <= 2.5) return 0.14;
  if (position <= 3.5) return 0.095;
  if (position <= 5.5) return 0.055;
  if (position <= 8.5) return 0.032;
  if (position <= 12) return 0.018;
  return 0.009;
}

export function findStrikingDistanceQueries(
  queries: GscQueryRow[],
  minImpressions = 100
): GscQueryRow[] {
  return [...queries]
    .filter((q) => q.position >= 4 && q.position <= 15 && q.impressions >= minImpressions)
    .sort((a, b) => b.impressions - a.impressions);
}

export function findCtrAnomalies(
  queries: GscQueryRow[],
  minImpressions = 150
): Array<GscQueryRow & { benchmarkCtr: number; ctrGap: number }> {
  return queries
    .filter((q) => q.impressions >= minImpressions && q.position <= 12)
    .map((q) => {
      const benchmarkCtr = getExpectedCtrForPosition(q.position);
      const ctrGap = benchmarkCtr - q.ctr;
      return { ...q, benchmarkCtr, ctrGap };
    })
    .filter((q) => q.ctrGap > 0.015)
    .sort((a, b) => b.impressions * b.ctrGap - a.impressions * a.ctrGap);
}

export function summarizeGscDataset(dataset: GscDataset) {
  const source =
    dataset.dates.length > 0
      ? dataset.dates
      : dataset.queries.length > 0
        ? dataset.queries
        : dataset.pages;

  const totalClicks = source.reduce((acc, r) => acc + r.clicks, 0);
  const totalImpressions = source.reduce((acc, r) => acc + r.impressions, 0);
  const avgCtr = totalImpressions > 0 ? totalClicks / totalImpressions : 0;
  const weightedPosDenom = source.reduce((acc, r) => acc + Math.max(1, r.impressions), 0);
  const avgPosition =
    weightedPosDenom > 0
      ? source.reduce((acc, r) => acc + r.position * Math.max(1, r.impressions), 0) /
        weightedPosDenom
      : 0;

  return {
    totalClicks,
    totalImpressions,
    avgCtr,
    avgPosition: Number(avgPosition.toFixed(1)),
  };
}

export function escapeCsvCell(value: string | number): string {
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
