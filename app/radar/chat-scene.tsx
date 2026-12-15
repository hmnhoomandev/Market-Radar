// The picture beside the chat while there is no chart: a radar with waves that shows what the conversation is doing.

import { RadarSpinner } from '../components/radar-spinner';
import s from './radar.module.css';

export type SceneState = 'idle' | 'listening' | 'thinking' | 'speaking';
const words: Record<SceneState, string> = { idle: 'Ask me about the job market', listening: 'Listening…', thinking: 'Reading the data…', speaking: 'Speaking…' };

export function ChatScene({ state }: { state: SceneState }) {
  return <div className={s.scene} data-state={state}>
    <div className={s.orb} aria-hidden="true"><i /><i /><i /><RadarSpinner size="lg" /></div>
    <div className={s.sound} aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index} style={{ animationDelay: `${(index % 5) * .11}s` }} />)}</div>
    <p role="status">{words[state]}</p>
  </div>;
}
