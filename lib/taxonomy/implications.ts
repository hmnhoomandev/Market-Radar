// Skill inference (docs/data-model.md §2–3, plan D6). An explicit mention also counts for everything above
// it: its parents in the catalogue tree and the targets of skill implications, transitively. Inferred skills
// keep the explicit skills they come from and the strongest requirement among them.

import type { Requirement } from '../domain/vocabulary';

export type SkillNode = { id: string; parent_id: string | null };
export type Implication = { skill_id: string; implies_skill_id: string };
export type Mention = { skill_id: string; requirement: Requirement };
export type Inferred = { skill_id: string; requirement: Requirement; inferred_from: string[] };

const strength: Record<Requirement, number> = { unknown: 0, preferred: 1, required: 2 };
export const stronger = (a: Requirement, b: Requirement) => (strength[a] >= strength[b] ? a : b);

export class SkillGraph {
  private readonly up = new Map<string, Set<string>>();
  private readonly closure = new Map<string, Set<string>>();

  constructor(nodes: SkillNode[], implications: Implication[] = []) {
    const add = (from: string, to: string) => {
      if (!this.up.has(from)) this.up.set(from, new Set());
      this.up.get(from)!.add(to);
    };
    for (const node of nodes) if (node.parent_id) add(node.id, node.parent_id);
    for (const edge of implications) add(edge.skill_id, edge.implies_skill_id);
  }

  /** Direct upward edges. */
  next(id: string): ReadonlySet<string> {
    return this.up.get(id) ?? new Set();
  }

  /** Everything a skill implies, transitively, without the skill itself. Assumes no cycles (see findCycle). */
  ancestors(id: string): ReadonlySet<string> {
    const cached = this.closure.get(id);
    if (cached) return cached;
    const result = new Set<string>();
    for (const parent of this.next(id)) {
      result.add(parent);
      for (const above of this.ancestors(parent)) result.add(above);
    }
    result.delete(id);
    this.closure.set(id, result);
    return result;
  }

  /** A cycle as a list of ids (first id repeated at the end), or null. */
  findCycle(): string[] | null {
    const state = new Map<string, 'open' | 'done'>();
    const path: string[] = [];
    const visit = (id: string): string[] | null => {
      if (state.get(id) === 'done') return null;
      if (state.get(id) === 'open') return [...path.slice(path.indexOf(id)), id];
      state.set(id, 'open');
      path.push(id);
      for (const next of this.next(id)) {
        const cycle = visit(next);
        if (cycle) return cycle;
      }
      path.pop();
      state.set(id, 'done');
      return null;
    };
    for (const id of this.up.keys()) {
      const cycle = visit(id);
      if (cycle) return cycle;
    }
    return null;
  }
}

/** The inferred rows for one job's explicit mentions. Skills that are mentioned explicitly are not repeated. */
export function inferSkills(graph: SkillGraph, mentions: Mention[]): Inferred[] {
  const explicit = new Set(mentions.map(mention => mention.skill_id));
  const inferred = new Map<string, { requirement: Requirement; from: Set<string> }>();
  for (const mention of mentions) {
    for (const ancestor of graph.ancestors(mention.skill_id)) {
      if (explicit.has(ancestor)) continue;
      const entry = inferred.get(ancestor) ?? { requirement: 'unknown' as Requirement, from: new Set<string>() };
      entry.requirement = stronger(entry.requirement, mention.requirement);
      entry.from.add(mention.skill_id);
      inferred.set(ancestor, entry);
    }
  }
  return [...inferred]
    .map(([skill_id, entry]) => ({ skill_id, requirement: entry.requirement, inferred_from: [...entry.from].sort() }))
    .sort((a, b) => a.skill_id.localeCompare(b.skill_id));
}
