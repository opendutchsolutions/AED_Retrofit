import { useCallback, useEffect, useRef } from 'react';

// Single cropped beats, mixed into one cycle so the ratio is exact
const CLICK_BEAT = 'audio/metronome_click.wav';      // one compression click
const VENT_BEAT = 'audio/ventilation_beat.wav';      // one ventilation tone
const VENT_PROMPT = 'audio/ventilate_prompt.mp3';    // "ventileren op het ritme" announcement
const VENT_PROMPT_MS = 2150;
// The compression rounds are announced with the CPR voice prompt
// (7_CPR.wav, "start met reanimatie…", 2.55 s)
const CPR_PROMPT = 'audio/Nederlands/7_CPR.wav';
const CPR_PROMPT_MS = 2550;
const CPR_PROMPT_GAP_MS = 300;
// Compression cadence: 110/min per the reanimation guideline
const CLICK_BEAT_MS = 60000 / 110;
// Ventilation pace: a tone per ventilation, with a little air in between
const VENT_BEAT_MS = 1800;
// After the step's spoken CPR prompt finishes, give the student a few
// seconds to get in position before the first compression click
const START_DELAY_MS = 5000;
// Breathing space between the ventilation announcement and the first
// tone, and between the last ventilation and the next cycle's clicks
const VENT_PROMPT_GAP_MS = 400;
const CYCLE_REPOSITION_MS = 50;

/** ratio label -> { compressions, ventilations } */
export const METRONOME_RATIOS = {
  '30:2': { compressions: 30, ventilations: 2 },
  '15:2': { compressions: 15, ventilations: 2 },
  '10:1': { compressions: 10, ventilations: 1 },
};

/**
 * One loopable cycle, starting at the first click: compressions,
 * ventilation prompt + tones, then the CPR prompt that announces the
 * next round. Returns the sound offsets (ms) and the loop length (ms).
 */
export function cycleLayout({ compressions, ventilations }) {
  const events = [];
  for (let i = 0; i < compressions; i++) events.push(['click', i * CLICK_BEAT_MS]);
  const ventStart = compressions * CLICK_BEAT_MS + 50;
  events.push(['ventPrompt', ventStart]);
  const ventBeatsStart = ventStart + VENT_PROMPT_MS + VENT_PROMPT_GAP_MS;
  for (let j = 0; j < ventilations; j++) events.push(['vent', ventBeatsStart + j * VENT_BEAT_MS]);
  const cprAt = ventBeatsStart + ventilations * VENT_BEAT_MS + CYCLE_REPOSITION_MS;
  events.push(['cprPrompt', cprAt]);
  return { events, lengthMs: cprAt + CPR_PROMPT_MS + CPR_PROMPT_GAP_MS };
}

const SOURCES = { click: CLICK_BEAT, vent: VENT_BEAT, ventPrompt: VENT_PROMPT, cprPrompt: CPR_PROMPT };

async function decodeAll(ctx) {
  const entries = await Promise.all(Object.entries(SOURCES).map(async ([k, url]) => {
    const data = await (await fetch(url)).arrayBuffer();
    return [k, await ctx.decodeAudioData(data)];
  }));
  return Object.fromEntries(entries);
}

// Mix a whole cycle offline into one buffer: the beats are sample-exact
// relative to each other, so browser/Bluetooth latency can only shift
// the cycle as a whole, never the spacing between clicks.
async function renderCycle(buffers, ratio, sampleRate) {
  const { events, lengthMs } = cycleLayout(ratio);
  const off = new OfflineAudioContext(2, Math.ceil(lengthMs / 1000 * sampleRate), sampleRate);
  for (const [k, at] of events) {
    const src = off.createBufferSource();
    src.buffer = buffers[k];
    src.connect(off.destination);
    src.start(at / 1000);
  }
  return off.startRendering();
}

/**
 * CPR metronome: one pre-rendered cycle per ratio (compressions :
 * ventilations), played as a single looping audio fragment until stop().
 */
export function useMetronome() {
  const ctxRef = useRef(null);
  const buffersRef = useRef(null);
  const sourceRef = useRef(null);
  const ratioRef = useRef(null);
  const tokenRef = useRef(0);

  const stop = useCallback(() => {
    tokenRef.current++;
    ratioRef.current = null;
    try { sourceRef.current?.stop(); } catch { /* not started */ }
    sourceRef.current = null;
  }, []);

  const start = useCallback(async (ratio) => {
    const r = METRONOME_RATIOS[ratio];
    if (!r) return;
    // Idempotent: re-invoking with the ratio that is already running
    // must never stack a second loop on top of the first.
    if (ratioRef.current === ratio) return;
    stop();
    ratioRef.current = ratio;
    const token = tokenRef.current;
    const t0 = performance.now();
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = ctxRef.current ??= new Ctx();
      await ctx.resume();
      buffersRef.current ??= await decodeAll(ctx);
      const cycle = await renderCycle(buffersRef.current, r, ctx.sampleRate);
      if (token !== tokenRef.current) return; // stopped while preparing
      const src = ctx.createBufferSource();
      src.buffer = cycle;
      src.loop = true;
      src.connect(ctx.destination);
      // First cycle: wait for the step's spoken CPR prompt + positioning time
      const wait = Math.max(0, START_DELAY_MS - (performance.now() - t0));
      src.start(ctx.currentTime + wait / 1000);
      sourceRef.current = src;
    } catch {
      if (token === tokenRef.current) ratioRef.current = null; // no Web Audio / fetch failed
    }
  }, [stop]);

  // Never leave the metronome running after unmount
  useEffect(() => () => {
    stop();
    ctxRef.current?.close();
    ctxRef.current = null;
  }, [stop]);

  return { start, stop };
}
