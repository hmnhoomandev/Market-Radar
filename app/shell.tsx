import Link from 'next/link';
import { sections } from '../lib/navigation';

export default function Shell({ path, children, mode = 'demo' }: { path: string; children: React.ReactNode; mode?: string }) {
  return <div className="shell">
    <a className="skip" href="#content">Skip to content</a>
    <aside className="sidebar">
      <Link className="brand" href="/" aria-label="Market Radar home"><span className="mark" aria-hidden="true">✳</span><span>Market Radar<small>POWERCODERS</small></span></Link>
      <nav aria-label="Main navigation">{sections.map(section => <div className="nav-group" key={section.name}>
        <div className="nav-label">{section.name}</div>
        {section.items.map(([label, href, icon]) => <Link key={href} href={mode === 'real' ? href + '?dataset=real' : href} aria-current={path === href ? 'page' : undefined}><span aria-hidden="true">{icon}</span>{label}</Link>)}
      </div>)}</nav>
      <div className="side-foot"><span className="swiss" aria-hidden="true">✚</span><div>Switzerland<small>Labour market intelligence</small></div></div>
    </aside>
    <div className="workspace"><header className="topbar"><span>Powercoders <b>/</b> Market Radar</span><span className="badge">{mode === 'demo' ? '● Demo dataset' : '● Real dataset'}</span></header><main id="content">{children}</main></div>
  </div>;
}
