import { expect, test } from 'vitest';
import { cycleLayout, METRONOME_RATIOS } from './useMetronome';

test('cycle layout keeps clicks at 110/min and announces the next round last', () => {
  const { events, lengthMs } = cycleLayout(METRONOME_RATIOS['15:2']);
  const clicks = events.filter(([k]) => k === 'click').map(([, t]) => t);
  expect(clicks).toHaveLength(15);
  clicks.slice(1).forEach((t, i) => expect(t - clicks[i]).toBeCloseTo(60000 / 110));
  expect(events.filter(([k]) => k === 'vent')).toHaveLength(2);
  const [last, at] = events.at(-1);
  expect(last).toBe('cprPrompt');
  expect(lengthMs).toBeGreaterThan(at);
});
