import type { PolicyRules } from '../monitor-settings';

export function policyMatch(text: string, rules: PolicyRules) {
  const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const subject = normalize(text);
  const matches = (terms: string[]) => terms.some(term => subject.includes(normalize(term)));
  return {
    visible: (!rules.include.length || matches(rules.include)) && !matches(rules.exclude),
    priority: matches(rules.priority),
  };
}
