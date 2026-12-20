"use client";

type ToneKind = "incoming" | "outgoing";

interface ActiveTone {
  kind: ToneKind;
  interval: number;
  sources: Set<AudioScheduledSourceNode>;
}

const activeTones = new Map<string, ActiveTone>();
const toneBuffers = new Map<ToneKind, AudioBuffer>();
let audioContext: AudioContext | null = null;
let audioUnlocked = false;
let loadingTones: Promise<void> | null = null;
const TONE_FILES: Array<[ToneKind, string]> = [
  ["incoming", "/audio/incoming-call.wav"],
  ["outgoing", "/audio/outgoing-call.wav"],
];

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined" || !window.AudioContext) return null;
  audioContext ??= new window.AudioContext();
  return audioContext;
}

export async function unlockCallAudio(): Promise<void> {
  const context = getAudioContext();
  if (!context) return;
  try {
    await context.resume();
    audioUnlocked = context.state === "running";
    if (audioUnlocked) {
      loadingTones ??= Promise.all(TONE_FILES.map(async ([kind, path]) => {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Could not load call tone: ${response.status}`);
        toneBuffers.set(kind, await context.decodeAudioData(await response.arrayBuffer()));
      })).then(() => {}).catch((error: unknown) => {
        loadingTones = null;
        console.warn("[call-tone] audio files unavailable; using generated tones:", error);
      });
      await loadingTones;
      for (const [id, tone] of activeTones) playSequence(id, tone.kind);
    }
  } catch {
    audioUnlocked = false;
  }
}

function playTone(id: string, frequency: number, duration: number, delay: number): void {
  const context = getAudioContext();
  const tone = activeTones.get(id);
  if (!context || !tone || !audioUnlocked || context.state !== "running") return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.055, start + 0.04);
  gain.gain.setValueAtTime(0.055, start + duration - 0.05);
  gain.gain.linearRampToValueAtTime(0, start + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  tone.sources.add(oscillator);
  oscillator.start(start);
  oscillator.stop(start + duration);
  oscillator.addEventListener("ended", () => {
    tone.sources.delete(oscillator);
    oscillator.disconnect();
    gain.disconnect();
  }, { once: true });
}

function playSequence(id: string, kind: ToneKind): void {
  if (!activeTones.has(id)) return;
  const context = getAudioContext();
  const buffer = toneBuffers.get(kind);
  if (context && buffer && audioUnlocked && context.state === "running") {
    const tone = activeTones.get(id);
    if (!tone) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = 0.12;
    source.connect(gain);
    gain.connect(context.destination);
    tone.sources.add(source);
    source.addEventListener("ended", () => {
      tone.sources.delete(source);
      source.disconnect();
      gain.disconnect();
    }, { once: true });
    source.start();
    return;
  }
  if (kind === "incoming") {
    playTone(id, 440, 0.35, 0);
    playTone(id, 554, 0.42, 0.42);
  } else {
    playTone(id, 425, 0.85, 0);
  }
}

export function startCallTone(id: string, kind: ToneKind): void {
  const current = activeTones.get(id);
  if (current?.kind === kind) return;
  if (current) stopCallTone(id);
  const interval = window.setInterval(
    () => playSequence(id, kind),
    kind === "incoming" ? 2800 : 3600,
  );
  activeTones.set(id, { kind, interval, sources: new Set() });
  playSequence(id, kind);
}

export function stopCallTone(id: string): void {
  const current = activeTones.get(id);
  if (!current) return;
  window.clearInterval(current.interval);
  for (const source of current.sources) {
    source.stop();
    source.disconnect();
  }
  current.sources.clear();
  activeTones.delete(id);
}

export function stopAllCallTones(): void {
  for (const id of activeTones.keys()) stopCallTone(id);
}
