'use client';

// The Chat stage (docs/radar-refine-plan.md F4): the figures an answer was built from, beside the chat. They arrive
// as soon as the data is read, before the text, so the chat holds text only.

import type { Figure } from '../../lib/radar/types';
import { FigureCard } from './figures';
import { ChatScene, type SceneState } from './chat-scene';
import s from './radar.module.css';

const noop = () => {};

export function FigureStage({ figures, state }: { figures: Figure[]; state: SceneState }) {
  return <section className={s.stage} aria-label="Charts behind the answer" data-empty={figures.length ? undefined : true}>
    {figures.length > 0 && <div className={s.stageBar}><span className={s.stageTitle}>Charts behind the answer</span></div>}
    <div className={s.figureStage}>
      {figures.map(figure => <FigureCard key={figure.id} figure={figure} onFollow={noop} />)}
      {!figures.length && <ChatScene state={state} />}
    </div>
  </section>;
}
