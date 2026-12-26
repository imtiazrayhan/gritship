import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Chart } from './Chart';

/** 14 days that end on 25 December 2026. */
const drawn = (counts: Record<number, number>) =>
  renderToStaticMarkup(
    <Chart
      days={Array.from({ length: 14 }, (_, n) => ({
        day: new Date(2026, 11, 12 + n).getTime(),
        count: counts[12 + n] ?? 0,
      }))}
    />,
  );
const bars = (html: string) =>
  [...html.matchAll(/height:(\d+)px/g)].map(([, high]) => Number(high));

describe('Chart', () => {
  it('has a place for each day and a bar for each day with a push, as high as its number', () => {
    const html = drawn({ 14: 1, 16: 2 });
    expect(html.match(/ title="/g)).toHaveLength(14);
    expect(html).toContain('title="14 December: 1 pushed"');
    expect(html).toContain('title="15 December: 0 pushed"');
    expect(bars(html)).toEqual([40, 80]);
  });

  it('stays in its height on a day with many', () => {
    expect(bars(drawn({ 14: 5, 16: 10 }))).toEqual([40, 80]);
  });

  it('names the number of a bar where its height alone does not say it', () => {
    const named = (html: string) => [...html.matchAll(/<b>(\d+)<\/b>/g)].map(([, count]) => count);
    expect(named(drawn({ 14: 1, 16: 2 }))).toEqual(['2']);
    expect(named(drawn({ 14: 1, 16: 1 }))).toEqual(['1', '1']);
  });
});
