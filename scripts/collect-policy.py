"""Build a public index from approved official publisher archives."""
import concurrent.futures
import datetime as dt
import json
import re
import sys
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

ROOT = Path(__file__).resolve().parents[1] / 'lib/policy'
NOW = dt.datetime.now(dt.timezone.utc)
START = NOW.date() - dt.timedelta(days=364)
USER_AGENT = 'PowercodersMarketRadar/1.0'
TOPICS = {
    'statistics': r'statisti|zahlen|arrivals|ankünfte|arrivées|arrivi',
    'rules': r'permit|bewilligung|permis|permesso|ordinance|verordnung|ordonnance|decreto|policy|gesetz|loi\b|legge|status s|statut s|statuto s|quota',
    'work': r'emplo[iy]|arbeitsmarkt|erwerbstät|beruflich|lavoro|job coach',
    'training': r'formation|ausbildung|bildung|sprachkurs|language course|formazione|cours de langue|apprentissage',
}
RELEVANCE = re.compile(r'asyl|asile|asilo|refugee|réfugi|flücht|rifugiat|geflücht|migrat|migrant|immigra|protection status|schutzstatus|statut s|statuto s|status s|integration|intégration|integrazione|ukrain|free movement|libre circulation|freizüg|libera circolazione|third.country', re.I)


def clean_url(url):
    parts = urlsplit(url)
    if parts.scheme != 'https' or parts.username or parts.password or parts.port:
        raise ValueError('Expected a public HTTPS URL')
    return urlunsplit(('https', parts.netloc.lower(), parts.path or '/', '', ''))


class PublisherError(OSError):
    def __init__(self, status):
        super().__init__(f'Publisher returned HTTP {status}')
        self.status = status


def fetch(url):
    publisher = urlsplit(url).hostname.removeprefix('www.')
    for _ in range(4):
        # Curl uses the platform trust store. Check each redirect before following it.
        response = subprocess.run(
            ['curl', '--silent', '--show-error', '--max-time', '12', '--max-filesize', '2000000',
             '--proto', '=https', '--user-agent', USER_AGENT, '--write-out', '\n%{http_code}\n%{redirect_url}',
             '--', url], capture_output=True, timeout=15, check=False)
        if response.returncode:
            raise OSError('Publisher request failed')
        body, status, redirect = response.stdout.decode('utf-8', 'replace').rsplit('\n', 2)
        if redirect and status.startswith('3'):
            url = urljoin(url, redirect)
            clean_url(url)
            if urlsplit(url).hostname.removeprefix('www.') != publisher:
                raise ValueError('Unapproved cross-publisher redirect')
            continue
        if status != '200':
            raise PublisherError(int(status))
        return body
    raise ValueError('Too many publisher redirects')


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.links = []
        self.metadata = {}
        self.dates = []
        self.heading = []
        self.text = []
        self.in_script = False
        self.in_heading = False
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('script', 'style'):
            self.in_script = True
        if tag == 'a' and attrs.get('href'):
            self.links.append(attrs['href'])
        if tag == 'meta':
            key = attrs.get('property') or attrs.get('name') or attrs.get('itemprop')
            if key and attrs.get('content'):
                self.metadata.setdefault(key.lower(), attrs['content'])
        if tag == 'time' and attrs.get('datetime'):
            self.dates.append(attrs['datetime'])
        if tag == 'h1' and not self.heading:
            self.in_heading = True

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.in_script = False
        if tag == 'h1':
            self.in_heading = False

    def handle_data(self, data):
        if not self.in_script and data.strip():
            self.text.append(data.strip())
        if self.in_heading:
            self.heading.append(data)


NEWS_SEGMENT = r'aktuell(?:es)?|news(?:-uebersicht)?|medien(?:mitteilungen)?|mitteilungen|kommunikation|actualit[eé]s?|communiqu[eé]s?(?:-de-presse)?|attualit[aà]|notizie|comunicati(?:-stampa)?'
NEWS_PATH = re.compile(rf'/(?:{NEWS_SEGMENT})(?:/|[-.])', re.I)
NEWS_INDEX = re.compile(rf'/(?:{NEWS_SEGMENT})(?:\.html)?/?$', re.I)

PERSONAL_STORY = re.compile(r'rencontre avec|parcours (?:inspirant|de )|foire aux questions|\bFAQ\b|histoire d[’\']|portrait|interview|job openings|nommée directrice|mitarbeitende im porträt', re.I)
MONTH_NAMES = (
    ('january', 'janvier', 'januar', 'gennaio'), ('february', 'février', 'februar', 'febbraio'),
    ('march', 'mars', 'märz', 'marzo'), ('april', 'avril', 'aprile'),
    ('may', 'mai', 'maggio'), ('june', 'juin', 'juni', 'giugno'),
    ('july', 'juillet', 'juli', 'luglio'), ('august', 'août', 'agosto'),
    ('september', 'septembre', 'settembre'), ('october', 'octobre', 'oktober', 'ottobre'),
    ('november', 'novembre'), ('december', 'décembre', 'dezember', 'dicembre'),
)
MONTHS = {word: index for index, terms in enumerate(MONTH_NAMES, 1) for word in terms}


def article(source, url, html):
    page = Page(html)
    title = ' '.join((page.metadata.get('og:title') or ' '.join(page.heading)).split())
    date = next((page.metadata[key] for key in (
        'article:published_time', 'datepublished', 'date', 'dc.date.issued', 'publication_date'
    ) if key in page.metadata), None)
    if not date and page.dates:
        date = page.dates[0]
    if not date:
        match = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})', html)
        date = match[1] if match else ''
    if not date:
        for fragment in page.text[:140]:
            numeric = re.fullmatch(r'(?:Medienmitteilung|Mitteilung|Publiziert am)\s+(\d{2})\.(\d{2})\.(\d{4})', fragment, re.I)
            if numeric:
                date = f'{numeric[3]}-{numeric[2]}-{numeric[1]}'
                break
            pattern = r'(?:published on|publié le|veröffentlicht am|pubblicato il)'
            if source['id'] == 'evam':
                pattern += r'|(?:formation|hébergement|emploi|communiqué officiel|intégration)'
            match = re.fullmatch(rf'(?:{pattern})\s+(\d{{1,2}})\.? ([A-Za-zÀ-ÿ]+) (\d{{4}})', fragment, re.I)
            if match and match[2].lower() in MONTHS:
                try:
                    date = dt.date(int(match[3]), MONTHS[match[2].lower()], int(match[1])).isoformat()
                    break
                except ValueError:
                    pass
    try:
        published = dt.date.fromisoformat(date[:10])
    except ValueError:
        return None
    if not title or PERSONAL_STORY.search(title) or len(title) > 240 or not START <= published <= NOW.date():
        return None
    subject = title + ' ' + page.metadata.get('description', '')[:300]
    dedicated_agency = source['id'] in ('evam', 'hospice', 'aoz')
    if not (RELEVANCE.search(subject) or dedicated_agency and any(re.search(pattern, title, re.I) for pattern in TOPICS.values())):
        return None
    topic = next((key for text in (title, subject) for key, pattern in TOPICS.items() if re.search(pattern, text, re.I)), 'integration')
    priority = topic in ('rules', 'work', 'training') or (source['geo'] == 'CH' and topic == 'statistics')
    return dict(source=source['id'], date=published.isoformat(), topic=topic, priority=priority, title=title, url=url)


def collect(source, known):
    monitor = source['monitor']
    pages = monitor['pages']
    base = urlsplit(pages[0])
    rules = RobotFileParser()
    try:
        rules.parse(fetch(f'https://{base.netloc}/robots.txt').splitlines())
    except PublisherError as error:
        if error.status not in (404, 410):
            return source['id'], 'error', []
        rules.parse([])
    except (ValueError, OSError, subprocess.TimeoutExpired):
        return source['id'], 'error', []

    urls = {}
    discovery = monitor.get('discover', False)
    archive_limit = 40 if source['id'] == 'sem' else 10 if discovery else 24
    discovered = []
    publisher = base.hostname.removeprefix('www.')
    errors = 0
    def scan(page_url):
        nonlocal errors
        try:
            if not rules.can_fetch(USER_AGENT, page_url):
                errors += 1
                return
            for href in Page(fetch(page_url)).links:
                try:
                    url = clean_url(urljoin(page_url, href))
                    parts = urlsplit(url)
                    if parts.hostname.removeprefix('www.') != publisher:
                        continue
                    path = unquote(parts.path)
                    if discovery and NEWS_INDEX.search(path):
                        if url not in discovered:
                            discovered.append(url)
                    elif discovery and NEWS_PATH.search(path):
                        urls.setdefault(url, None)
                    elif not discovery and re.fullmatch(monitor['path'], path):
                        urls.setdefault(url, None)
                except (AttributeError, ValueError):
                    continue
        except (OSError, ValueError, subprocess.TimeoutExpired):
            errors += 1

    for page_url in pages:
        scan(page_url)
    for page_url in discovered[:2]:
        scan(page_url)
    results = []
    if not urls:
        return source['id'], 'error', results
    # Avoid repeatedly downloading items already indexed. Bound requests per publisher.
    candidates = sorted(urls, key=lambda url: not bool(RELEVANCE.search(unquote(url))))
    for url in (url for url in candidates[:archive_limit] if url not in known):
        try:
            if not rules.can_fetch(USER_AGENT, url):
                errors += 1
                continue
            item = article(source, url, fetch(url))
            if item:
                results.append(item)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            errors += 1
    return source['id'], 'partial' if errors else 'ok', results


def main():
    snapshot_path = ROOT / 'snapshot.json'
    previous = json.loads(snapshot_path.read_text())
    sources = [s for s in json.loads((ROOT / 'sources.json').read_text()) if s.get('monitor')]
    if len(sys.argv) > 1:
        sources = [s for s in sources if s['id'] in sys.argv[1:]]
        if not sources:
            raise SystemExit('No enabled sources matched')
    seen = {item['url']: item for item in previous['items'] if item['date'] >= START.isoformat()}
    checks = previous['checks']
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for source, status, items in pool.map(lambda s: collect(s, set(seen)), sources):
            checks[source] = dict(status=status, found=len(items), checkedAt=NOW.isoformat(timespec='seconds'))
            print(source, status, len(items), flush=True)
            seen.update((item['url'], item) for item in items)
    snapshot_path.write_text(json.dumps(dict(
        checkedAt=NOW.isoformat(timespec='seconds'), checks=checks,
        items=sorted(seen.values(), key=lambda x: (x['date'], x['url']), reverse=True)
    ), ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
