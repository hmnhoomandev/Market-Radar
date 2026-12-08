import Image from 'next/image';
import Link from 'next/link';
import { logout } from './studio/actions';
import { sections } from '../lib/navigation';

export default function Shell({ path, children, mode = 'demo' }: { path: string; children: React.ReactNode; mode?: string }) {
  const home = mode === 'real' ? '/?dataset=real' : '/';
  return <div className="shell">
    <a className="skip" href="#content">Skip to content</a>
    <header className="masthead">
      <div className="masthead-inner">
        <Link className="brand" href={home} aria-label="Powercoders Market Radar home">
          <Image src="/powercoders.svg" unoptimized width={553} height={65} alt="Powercoders" priority />
        </Link>
        <span className="product-name">Market Radar</span>
        {mode === 'real' && <form className="logout-form" action={logout}><button>Sign out</button></form>}
        <span className="badge">{mode === 'demo' ? 'Demo dataset' : 'Real dataset'}</span>
      </div>
      <nav className="site-nav" aria-label="Main navigation">
        {sections.flatMap(section => section.items).map(([label, href]) => (
          <Link key={href} href={mode === 'real' ? href + '?dataset=real' : href} aria-current={path === href ? 'page' : undefined}>{label}</Link>
        ))}
      </nav>
    </header>
    <main id="content">{children}</main>
    <footer className="site-footer"><span>Powercoders Market Radar</span><span>Swiss labour-market intelligence</span></footer>
  </div>;
}
