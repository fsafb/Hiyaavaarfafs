#!/usr/bin/env python3
"""Makes the blocking lists the app hands to iOS (ads, trackers, cookie banners).

  python3 ci/blocklist.py base   writes the small lists that are part of the project (App/Rules/rules-*-0base.json)
  python3 ci/blocklist.py lists  downloads EasyList, EasyPrivacy and Fanboy's cookie list and converts the plain rules
                                 (run by the build, so every build carries fresh lists; a failed download only means fewer rules)
  python3 ci/blocklist.py test   checks the converter on a few sample lines

Besides the lists for iOS there are plain lists of advertising networks (App/Rules/popups-*.txt, one domain per line).
The app looks a domain up there when a page opens a window after a tap: sign-ins open, advertising windows don't.

Only rule shapes that convert safely are taken: whole domains ("||ads.example^"), plain paths on a domain, and
simple hide-this-element selectors. Each output file is one list for iOS; a list that iOS rejects only loses itself.
"""
import json, os, re, sys, urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'App', 'Rules')
HOST = re.compile(r'^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
PATH = re.compile(r'^/[A-Za-z0-9/_.=&%?-]*$')
NAME = r'[A-Za-z_][A-Za-z0-9_-]*'
PART = r'(?:[a-zA-Z][a-zA-Z0-9-]*)?(?:[.#]' + NAME + r'|\[[a-zA-Z_-]+(?:[~|^$*]?="[^"\\\[\]]*")?\])*'
SELECTOR = re.compile(r'^' + PART + r'(?:(?:\s*[>+~]\s*|\s+)' + PART + r')*$')


def block(host, path=''):
    """Requests to this domain (and its subdomains) made by other websites. Opening the site itself is never blocked."""
    tail = ''.join('\\' + c if c in '.?' else c for c in path) if path else '[/:]'
    return {'trigger': {'url-filter': r'^https?://([^/:]*\.)?' + host.replace('.', r'\.') + tail, 'load-type': ['third-party']}, 'action': {'type': 'block'}}


def hide(selectors, domains=None):
    trigger = {'url-filter': '.*'}
    if domains: trigger['if-domain'] = ['*' + d for d in domains]
    return {'trigger': trigger, 'action': {'type': 'css-display-none', 'selector': ', '.join(selectors)}}


def safe_selector(s):
    s = s.strip()
    return bool(s) and len(s) < 200 and bool(SELECTOR.match(s)) and re.search(r'[.#\[]', s) is not None


def convert(text):
    """Filter-list text -> (blocked [(host, path)], generic selectors, {domains tuple: [selectors]}, pop-up domains)."""
    nets, generic, per_site, allow_hosts, allow_sel, pops = [], [], {}, set(), set(), []
    for line in text.splitlines():
        line = line.strip()
        if not line or line[0] in '![':
            continue
        if '#@#' in line:                                   # "don't hide this here": simplest safe answer is to never hide it
            allow_sel.add(line.split('#@#', 1)[1].strip()); continue
        if '##' in line and '#?#' not in line and '#$#' not in line:
            where, sel = line.split('##', 1)
            if not safe_selector(sel): continue
            if not where: generic.append(sel.strip()); continue
            domains = where.lower().split(',')
            if all(HOST.match(d) for d in domains) and len(domains) <= 20:
                per_site.setdefault(tuple(sorted(domains)), []).append(sel.strip())
            continue
        if '#' in line and re.search(r'#[?$@%]?#', line): continue
        m = re.match(r'^(@@)?\|\|([^/^$*|]+)([^$]*)(?:\$(.*))?$', line)
        if not m: continue
        allow, host, rest, options = m.group(1), m.group(2).lower(), m.group(3), m.group(4)
        if not HOST.match(host): continue
        if allow:
            allow_hosts.add(host); continue
        if options and rest == '^' and 'popup' in options.split(',') and 'domain=' not in options: pops.append(host)     # "windows going there are advertising"
        if options not in (None, 'third-party'): continue
        if rest == '^': nets.append((host, ''))
        elif rest and PATH.match(rest) and len(rest) < 80: nets.append((host, rest))
    nets = [n for n in dict.fromkeys(nets) if n[0] not in allow_hosts]
    generic = [s for s in dict.fromkeys(generic) if s not in allow_sel]
    pops = [h for h in dict.fromkeys(pops) if h not in allow_hosts]
    return nets, generic, per_site, pops


def write_hosts(name, hosts, log):
    hosts = sorted(set(hosts))
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name + '.txt'), 'w') as f:
        f.write('\n'.join(hosts) + '\n')
    log.append('%s: %d domains' % (name, len(hosts)))


def write(name, rules, log):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name + '.json'), 'w') as f:
        json.dump(rules, f, separators=(',', ':'))
    log.append('%s: %d rules' % (name, len(rules)))


def chunks(items, n):
    return [items[i:i + n] for i in range(0, len(items), n)]


def emit(prefix, nets, generic, per_site, log):
    for i, part in enumerate(chunks(nets, 15000)):
        write('%s-net%d' % (prefix, i), [block(h, p) for h, p in part], log)
    looks = [hide(group) for group in chunks(generic, 40)]
    looks += [hide(list(dict.fromkeys(sels)), list(domains)) for domains, sels in sorted(per_site.items())]
    for i, part in enumerate(chunks(looks, 4000)):
        write('%s-look%d' % (prefix, i), part, log)


# ---------- the small lists that are always there ----------
AD_HOSTS = '''doubleclick.net googlesyndication.com googleadservices.com googletagservices.com google-analytics.com googletagmanager.com adservice.google.com
adnxs.com adsrvr.org taboola.com outbrain.com criteo.com criteo.net pubmatic.com rubiconproject.com openx.net casalemedia.com amazon-adsystem.com
scorecardresearch.com quantserve.com moatads.com adform.net smartadserver.com teads.tv bidswitch.net 3lift.com sharethrough.com media.net yieldmo.com
advertising.com adcolony.com applovin.com unityads.unity3d.com inmobi.com mopub.com chartbeat.com hotjar.com mixpanel.com segment.io newrelic.com
popads.net popcash.net propellerads.com adsterra.com exoclick.com exosrv.com juicyads.com trafficjunky.net trafficjunky.com ero-advertising.com
adcash.com hilltopads.net clickadu.com mgid.com revcontent.com zedo.com onclickads.net onclkds.com adskeeper.com tsyndicate.com realsrv.com
magsrv.com a-ads.com bidvertiser.com revenuehits.com popmyads.com clicksor.com yllix.com adspyglass.com galaksion.com'''.split()
AD_LOOKS = ['.adsbygoogle', 'ins.adsbygoogle', '[id^="google_ads_iframe"]', '[id^="div-gpt-ad"]', '.ad-banner', '.ad-container', '.ad-wrapper', '.ad-slot',
            '.adsbox', '.banner-ads', '.sponsored-ad', '#ad-banner', '#top-ad', '[class^="taboola"]', '[id^="taboola-"]', '.OUTBRAIN', '[data-ad-slot]']
COOKIE_LOOKS = ['#onetrust-consent-sdk', '#onetrust-banner-sdk', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay', '.qc-cmp2-container', '#qc-cmp2-container',
                '#didomi-host', '#usercentrics-root', '[id^="sp_message_container"]', '#truste-consent-track', '.truste_overlay', '.truste_box_overlay',
                '.osano-cm-window', '#iubenda-cs-banner', '#BorlabsCookieBox', '#cmplz-cookiebanner-container', '#cookiescript_injected', '.cky-consent-container',
                '.cky-overlay', '.cc-window', '.cc-banner', '#cmpbox', '#cmpbox2', '.cmpboxBG', '.fc-consent-root', '#cookie-law-info-bar', '#cookie-notice',
                '#cookieConsent', '#cookie-banner', '.cookie-banner', '.cookie-consent', '.cookie-notice', '#gdpr-cookie-message', '.js-cookie-consent',
                '#moove_gdpr_cookie_info_bar', '.evidon-banner', '#_evidon_banner', '#consent_blackbar', '#axeptio_overlay', '.axeptio_mount', '#tarteaucitronRoot']


def base():
    log = []
    assert all(HOST.match(h) for h in AD_HOSTS) and all(safe_selector(s) for s in AD_LOOKS + COOKIE_LOOKS)
    write('rules-ads-0base', [block(h) for h in AD_HOSTS] + [hide(AD_LOOKS)], log)
    write('rules-cookies-0base', [hide(group) for group in chunks(COOKIE_LOOKS, 40)], log)
    write_hosts('popups-0base', AD_HOSTS + ['popup-ad.test'], log)      # the last one exists nowhere; the automatic test opens a window to it
    return log


SOURCES = [('rules-ads-1easylist', 'https://easylist.to/easylist/easylist.txt'),
           ('rules-ads-2privacy', 'https://easylist.to/easylist/easyprivacy.txt'),
           ('rules-cookies-1fanboy', 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt')]


def lists():
    log = []
    for prefix, url in SOURCES:
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Hiyaa build)'})
            text = urllib.request.urlopen(request, timeout=60).read().decode('utf-8', 'replace')
            if len(text) < 20000 or '||' not in text and '##' not in text: raise ValueError('that is not a filter list (%d characters)' % len(text))
            nets, generic, per_site, pops = convert(text)
            if 'privacy' in prefix: generic, per_site = [], {}       # the tracker list is only used for its domains
            emit(prefix, nets, generic, per_site, log)
            if 'easylist' in prefix:                                 # whole advertising domains: a window that goes there is an ad too
                write_hosts('popups-1easylist', pops + [h for h, path in nets if not path], log)
        except Exception as e:                                      # the build goes on with the lists it has
            log.append('%s: not updated (%s)' % (prefix, e))
    return log


def test():
    sample = '''[Adblock Plus 2.0]
! comment
||ads.example.com^
||tracker.example^$third-party
||cdn.example.org/ads/banner.js
||only-popups.example^$popup
||both.example^$third-party,popup
||popup-on-one-site.example^$popup,domain=a.com
||scripted.example^$script,domain=a.com
||wild*.example^
||bücher.example^
||allowed.example^
@@||allowed.example^$document
/banner/*/img^
##.ad-box
###sponsor_1
##div[id^="ad-"] > .inner
##.300x250
##a:has(img)
##.kept, .also
news.example,blog.example##.promo
shop.example#@#.ad-box
weird.example#?#.x:-abp-has(.y)
'''
    nets, generic, per_site, pops = convert(sample)
    assert nets == [('ads.example.com', ''), ('tracker.example', ''), ('cdn.example.org', '/ads/banner.js')], nets
    assert pops == ['only-popups.example', 'both.example'], pops
    assert generic == ['#sponsor_1', 'div[id^="ad-"] > .inner'], generic       # ".ad-box" has an exception somewhere, so it is never hidden
    assert per_site == {('blog.example', 'news.example'): ['.promo']}, per_site
    r = block('cdn.example.org', '/ads/banner.js')
    assert r['trigger']['url-filter'] == r'^https?://([^/:]*\.)?cdn\.example\.org/ads/banner\.js' and r['trigger']['load-type'] == ['third-party']
    assert re.match(block('ads.example.com')['trigger']['url-filter'], 'https://x.ads.example.com/a') and not re.match(block('ads.example.com')['trigger']['url-filter'], 'https://notads.example.com.evil/')
    assert not re.match(block('ads.example.com')['trigger']['url-filter'], 'https://badads.example.com/')
    assert hide(['.a', '#b'], ['x.example']) == {'trigger': {'url-filter': '.*', 'if-domain': ['*x.example']}, 'action': {'type': 'css-display-none', 'selector': '.a, #b'}}
    for bad in ['.300x250', 'a:has(img)', '.a, .b', 'div', '', '.a{', '.x:not(.y)', '[onclick="a(\'b\')"]x y z {']:
        assert not safe_selector(bad), bad
    for good in ['.ad', '#ad_1', 'div.ad > a[href^="http://x"]', 'ins.adsbygoogle', '[data-ad-slot]', 'div[class*="sponsor"] .x']:
        assert safe_selector(good), good
    return ['converter test passed']


if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else 'test'
    lines = {'base': base, 'lists': lists, 'test': test}[mode]()
    print('\n'.join(lines))
