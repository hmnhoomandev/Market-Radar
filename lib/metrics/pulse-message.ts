import { type BriefData } from './brief';
import { pulseText, type PulseData } from './pulse';
import { policyText, type News } from '../policy/news';

export function pulseMessage(data: {
  real: boolean; pulse: PulseData | null; monthly: BriefData; headlines: News[]; href?: string;
}) {
  const { real, pulse, monthly, headlines, href } = data;
  const topSkills = monthly.technologies.slice(0, 3);
  return [
    real ? 'Staff · x28 sample' : 'Demo · synthetic job postings',
    pulseText(pulse),
    topSkills.length ? `Leading technologies · ${monthly.period.label}: ${topSkills.map(row => `${row.label} (${row.jobs})`).join(', ')}` : '',
    policyText(headlines),
    href ? `Open Market Pulse: ${href}` : '',
  ].filter(Boolean).join('\n\n');
}
