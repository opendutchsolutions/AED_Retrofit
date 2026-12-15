import { expect, test } from 'vitest';
import { DEFAULT_STEPS, buildStepMap } from './default';

test('default scenario shows Geen schokbaar ritme instead of Geen puls', () => {
  const visibleText = DEFAULT_STEPS.flatMap(step => [
    step.label,
    step.instruction,
    ...(step.choices || []).map(choice => choice.label),
  ]).join('\n');

  expect(visibleText).not.toContain('Geen puls');
  expect(visibleText).toContain('Geen schokbaar ritme — reanimatie doorzetten');
});

test('non-shockable rhythm keeps CPR going until the instructor ends it', () => {
  const step = buildStepMap(DEFAULT_STEPS)['no-pulse'];
  expect(step.type).toBe('branch');   // no timer, no automatic next step
  expect(step.metronome).toBe(true);
  expect(step.duration_seconds).toBeUndefined();
  expect(step.choices.map(c => c.next)).toEqual(['end-scenario']);
});
