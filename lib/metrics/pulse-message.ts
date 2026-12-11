import { pulseText, type PulseData } from './pulse';
import { policyText, type News } from '../policy/news';

export function pulseMessage(data: {
  real: boolean; pulse: PulseData | null; headlines: News[]; href?: string;
}) {
  const { real, pulse, headlines, href } = data;
  return [
    real ? 'Staff · x28 sample' : 'Demo · synthetic job postings',
    pulseText(pulse),
    policyText(headlines),
    href ? `Open Market Pulse: ${href}` : '',
  ].filter(Boolean).join('\n\n');
}
