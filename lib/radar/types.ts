// What AI Radar's server and panel exchange (docs/insights-plan.md I14–I20). No server imports: the panel
// imports this file too.

/** One bar of a ranked figure; `href` opens its jobs when the filter can express the group. With unit 'points', `value` is a change in percentage points and may be negative. */
export type FigureRow = { label: string; value: number; share: number | null; href: string | null };

type FigureBase = {
  id: string;
  title: string;
  /** The selection in words, the source, the as-of date and the base. */
  note: string;
  /** Where to check it: the same question in the Builder or on the Overview, and its jobs. */
  links: { label: string; href: string }[];
};

/** A figure under an answer: the result of one tool call, drawn small, with links to check it. */
export type Figure = FigureBase & (
  | { kind: 'bars'; rows: FigureRow[]; more: number; unit: 'jobs' | 'share' | 'points' }
  | { kind: 'numbers'; numbers: { label: string; value: string; detail: string }[] }
  | { kind: 'trend'; months: string[]; series: { label: string; counts: number[] }[] }
  | { kind: 'table'; columns: string[]; rows: { label: string; cells: { jobs: number; share: number | null; href: string | null }[] }[] }
);

/** A figure before the loop numbers it (Omit kept per kind of figure). */
export type FigureDraft = Figure extends infer F ? F extends Figure ? Omit<F, 'id'> : never : never;

/**
 * What the server streams, one JSON object per line. `delta` is a piece of the answer as the model writes it;
 * `reset` drops the pieces shown so far (the model went on to call tools); `answer` is the final text. `speech`
 * follows the answer when the voice was asked for: the MP3 as base64 and the start and end of each spoken word in
 * seconds (lib/radar/speech.ts), or no audio and a note why.
 */
export type RadarEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'reset' }
  | { type: 'figure'; figure: Figure }
  | { type: 'answer'; text: string }
  | { type: 'speech'; audio: string | null; words: [number, number][]; note?: string }
  | { type: 'error'; text: string };

export type RadarTurn = { role: 'user' | 'assistant'; text: string };
/** `voice`: speak the answer (docs/radar-plan.md E8); `speaker`: the key of the voice picked in the settings (lib/voice/voices.ts). */
export type RadarRequest = { question: string; history: RadarTurn[]; page: string; voice: boolean; speaker?: string | null };

/** I18: the size of a question, how much of the conversation the model sees, and the rounds of tool calls. */
export const RADAR_LIMITS = { question: 600, history: 8, turn: 4000, page: 2000, rounds: 6, figures: 4 } as const;
export const RADAR_PATH = '/api/radar';
export const TRANSCRIBE_PATH = '/api/radar/transcribe';
/** A spoken question is at most this long (E9). */
export const RECORDING_SECONDS = 30;
/** AI Radar's own page (docs/radar-plan.md E1). */
export const RADAR_PAGE = '/radar';
