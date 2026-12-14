// Live dictation (docs/radar-refine-plan.md F1): the browser sends the microphone's sound to ElevenLabs realtime
// speech-to-text over a WebSocket and gets the text back while the user speaks. The browser holds only a single-use
// token from our server, never the key. No server imports: the page uses this file; tests give it a fake socket.

/** Heard first after under a second, and word for word in Russian, German and English (checked 2026-12-11). */
export const REALTIME_MODEL = 'scribe_v3_live';
export const SAMPLE_RATE = 16_000;
/** 100 ms of 16-bit sound: what one message carries. */
const CHUNK_BYTES = (SAMPLE_RATE / 10) * 2;
/** How long to wait for the last words after the microphone is switched off. */
const FINISH_MS = 4000;

export const realtimeUrl = (token: string) =>
  `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=${REALTIME_MODEL}&audio_format=pcm_16000&commit_strategy=manual&token=${encodeURIComponent(token)}`;

/** The microphone's samples (-1 to 1, at its own rate) as 16-bit little-endian sound at 16 kHz. */
export function toPcm16(samples: Float32Array, rate: number): Uint8Array {
  const step = rate / SAMPLE_RATE;
  const out = new DataView(new ArrayBuffer(Math.floor(samples.length / step) * 2));
  for (let i = 0; i * 2 < out.byteLength; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let at = from; at < to; at++) sum += samples[at] ?? 0;
    const value = Math.max(-1, Math.min(1, sum / (to - from)));
    out.setInt16(i * 2, Math.round(value * 32767), true);
  }
  return new Uint8Array(out.buffer);
}

const base64 = (bytes: Uint8Array) => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
};

/** The part of a WebSocket the dictation uses. */
export type DictationSocket = {
  send: (data: string) => void;
  close: () => void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
};

export type DictationHandlers = {
  /** Everything heard so far; it may still change at its end. */
  onText: (text: string) => void;
  /** Called once, with the final text, after `finish` or when ElevenLabs ends the session. */
  onDone: (text: string) => void;
  /** Called once instead of `onDone` when nothing can be heard. */
  onError: () => void;
};

const ERRORS = /error|exceeded|limited|throttled|overflow|exhausted|invalid|unaccepted/;

export function dictation(socket: DictationSocket, handlers: DictationHandlers) {
  const committed: string[] = [];
  let partial = '';
  let ready = false, finishing = false, over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Sound not sent yet: before the session starts, or less than one message. */
  let waiting: number[] = [];

  const text = () => [...committed, partial].map(part => part.trim()).filter(Boolean).join(' ');
  const end = (done: boolean) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    socket.onmessage = null;
    socket.onclose = null;
    try { socket.close(); } catch { /* already closed */ }
    if (done) handlers.onDone(text()); else handlers.onError();
  };
  const send = (bytes: number[], commit: boolean) =>
    socket.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: base64(Uint8Array.from(bytes)), commit, sample_rate: SAMPLE_RATE }));
  const flush = () => {
    while (waiting.length >= CHUNK_BYTES) send(waiting.splice(0, CHUNK_BYTES), false);
    // The last message commits what was said; a little silence carries it when no sound is left over.
    if (finishing) send(waiting.length ? waiting.splice(0) : new Array<number>(CHUNK_BYTES).fill(0), true);
  };

  socket.onmessage = event => {
    let message: { message_type?: unknown; text?: unknown };
    try { message = JSON.parse(String(event.data)); } catch { return; }
    const type = String(message.message_type ?? '');
    const heard = typeof message.text === 'string' ? message.text : '';
    if (type === 'session_started') {
      ready = true;
      flush();
    } else if (type === 'partial_transcript') {
      partial = heard;
      handlers.onText(text());
    } else if (type === 'committed_transcript') {
      committed.push(heard);
      partial = '';
      handlers.onText(text());
      if (finishing) end(true);
    } else if (ERRORS.test(type)) end(Boolean(text()));
  };
  socket.onclose = () => end(Boolean(text()) || finishing);

  return {
    audio(bytes: Uint8Array) {
      if (over || finishing) return;
      for (const byte of bytes) waiting.push(byte);
      if (ready) flush();
    },
    /** The microphone is off: the rest is sent, and `onDone` follows with the final text. */
    finish() {
      if (over || finishing) return;
      finishing = true;
      timer = setTimeout(() => end(true), FINISH_MS);
      if (ready) flush();
    },
    /** Drops the session without calling anything. */
    cancel() {
      over = true;
      clearTimeout(timer);
      socket.onmessage = null;
      socket.onclose = null;
      waiting = [];
      try { socket.close(); } catch { /* already closed */ }
    },
  };
}
