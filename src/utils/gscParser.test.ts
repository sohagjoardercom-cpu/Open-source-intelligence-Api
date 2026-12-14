import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeCsvCell,
  findCtrAnomalies,
  findStrikingDistanceQueries,
  parseGscCsv,
} from './gscParser';

test('parseGscCsv parses official Search Console Queries export', () => {
  const csv = [
    'Top queries,Clicks,Impressions,CTR,Position',
    '"pe2p platform, overview",420,"8,400",5.00%,6.4',
    'pe2p api docs,125,"4,200",2.98%,11.2',
  ].join('\n');

  const parsed = parseGscCsv(csv);
  assert.equal(parsed.kind, 'queries');
  assert.equal(parsed.queries.length, 2);
  assert.equal(parsed.queries[0].query, 'pe2p platform, overview');
  assert.equal(parsed.queries[0].clicks, 420);
  assert.equal(parsed.queries[0].impressions, 8400);
  assert.equal(parsed.queries[0].ctr, 0.05);
  assert.equal(parsed.queries[0].position, 6.4);
});

test('parseGscCsv detects Pages and Dates exports accurately', () => {
  const pagesCsv = 'Top pages,Clicks,Impressions,CTR,Position\nhttps://pe2p.com/,310,6000,5.17%,4.8';
  const parsedPages = parseGscCsv(pagesCsv);
  assert.equal(parsedPages.kind, 'pages');
  assert.equal(parsedPages.pages[0].page, 'https://pe2p.com/');

  const datesCsv = 'Date,Clicks,Impressions,CTR,Position\n2026-12-01,85,1800,4.72%,7.1';
  const parsedDates = parseGscCsv(datesCsv);
  assert.equal(parsedDates.kind, 'dates');
  assert.equal(parsedDates.dates[0].date, '2026-12-01');
});

test('findStrikingDistanceQueries and findCtrAnomalies surface real opportunities', () => {
  const rows = [
    { query: 'brand exact', clicks: 500, impressions: 1000, ctr: 0.5, position: 1.2 },
    { query: 'striking kw', clicks: 15, impressions: 1500, ctr: 0.01, position: 7.5 },
    { query: 'low ctr top', clicks: 12, impressions: 1200, ctr: 0.01, position: 3.0 },
  ];

  const striking = findStrikingDistanceQueries(rows, 100);
  assert.equal(striking.length, 1);
  assert.equal(striking[0].query, 'striking kw');

  const anomalies = findCtrAnomalies(rows, 150);
  assert.ok(anomalies.some((a) => a.query === 'low ctr top'));
  assert.ok(anomalies.some((a) => a.query === 'striking kw'));
});

test('escapeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('normal, value'), '"normal, value"');
});
