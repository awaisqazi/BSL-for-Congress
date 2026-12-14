#!/usr/bin/env node
// Checks for the one-off canvass outreach email (src/Outreach.gs). No dependencies.
//
//   node ops/form-autoresponder/test/outreach.mjs [feed.json] [--now=2026-11-23T10:00:00-06:00]
//
// Feed: the given file, else dist/events/feed.json. Now: --now, else the current Chicago time.
// Writes each fixture's .html and .txt to OUTREACH_DIR (default: ops/form-autoresponder/previews/outreach).

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REPO = path.resolve(ROOT, '..', '..');
const SRC = path.join(ROOT, 'src');
const OUT = process.env.OUTREACH_DIR || path.join(ROOT, 'previews', 'outreach');
const args = process.argv.slice(2);
const feedArg = args.find((a) => !a.startsWith('--'));
const nowArg = (args.find((a) => a.startsWith('--now=')) || '').slice(6);

let failures = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures++; console.log('  FAIL ' + msg); } return cond; };

// Load the sources the way run.mjs does (Local.gs never).
const ORDER = ['Config.gs', 'Copy.gs', 'Shell.gs', 'Render.gs', 'Feed.gs', 'Log.gs', 'Mail.gs', 'Triggers.gs', 'Tests.gs', 'Fixtures.gs'];
for (const f of fs.readdirSync(SRC)) if (f.endsWith('.gs') && !f.startsWith('Local') && !ORDER.includes(f)) ORDER.push(f);
const G = vm.createContext({ console });
for (const f of ORDER) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), G, { filename: f });

function chicagoNow() {
  const d = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' })
    .formatToParts(d).map((p) => [p.type, p.value]));
  const off = (parts.timeZoneName.match(/GMT([+-]\d\d:\d\d)/) || [, '-06:00'])[1];
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off}`;
}
const NOW = nowArg || chicagoNow();
const feedPath = feedArg || path.join(REPO, 'dist', 'events', 'feed.json');
const rawFeed = JSON.parse(fs.readFileSync(feedPath, 'utf8'));
const feed = G.slimFeed(rawFeed, NOW.slice(0, 10));
console.log('Feed ' + feedPath + ' (generated ' + rawFeed.generated + '), now ' + NOW);

// ---------------------------------------------------------------- independent expectations
const nowMs = Date.parse(NOW);
const cands = rawFeed.events.filter((e) => e.kind === 'canvass' && e.host === 'campaign' && !e.slate && Date.parse(e.start) >= nowMs + 2 * 3600e3 && e.expires >= NOW.slice(0, 10))
  .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
const SLOT_H = { '8:00 - 10:00 AM': [8, 10], '10:00 - 12:00 PM': [10, 12], '12:00 - 2:00 PM': [12, 14], '2:00 - 4:00 PM': [14, 16], '4:00 - 6:00 PM': [16, 18], '6:00 - 8:00 PM': [18, 20] };
const DAYKEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hm = (iso) => +iso.slice(11, 13) * 60 + +iso.slice(14, 16);
function expectFor(answers) {
  const anySlot = DAYKEY.some((k) => [].concat(answers[k] || []).some((v) => SLOT_H[v]));
  let fit = !anySlot ? [] : cands.filter((e) => {
    const dk = DAYKEY[new Date(e.date + 'T12:00:00Z').getUTCDay()];
    return [].concat(answers[dk] || []).some((v) => SLOT_H[v] && hm(e.start) < SLOT_H[v][1] * 60 && hm(e.end) > SLOT_H[v][0] * 60);
  });
  // At most 12 rows: the soonest that fit, then the soonest others.
  const rest = cands.filter((e) => !fit.includes(e)).slice(0, Math.max(0, 12 - fit.length));
  fit = fit.slice(0, 12);
  return { anySlot, fit: fit.map((e) => e.url), rest: rest.map((e) => e.url), all: cands.filter((e) => fit.includes(e) || rest.includes(e)).map((e) => e.url) };
}

// ---------------------------------------------------------------- text parsing
// Splits the plain text into language halves, then each heading and the row links under it.
function halves(text, lang) {
  if (lang !== 'both') return { [lang]: text };
  const i = text.indexOf('==============================\nEn español\n==============================');
  return { en: text.slice(0, i), es: text.slice(i) };
}
function sections(part) {
  const out = []; let cur = null;
  for (const line of part.split('\n')) {
    const m = line.match(/^ {2}[^:]+: (https:\/\/\S+)$/);
    if (m && cur) { cur.urls.push(m[1]); continue; }
    if (/^\* /.test(line)) { if (cur) cur.rows.push(line); continue; }
    if (/:$/.test(line) && !/^https?:/.test(line)) { cur = { heading: line, urls: [], rows: [] }; out.push(cur); }
  }
  return out.filter((s) => s.rows.length || s.urls.length || Object.values(G.OUTREACH_COPY).some((c) => c && [c.fit_heading, c.rest_heading, c.all_heading].includes(s.heading)));
}
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const visible = (html) => decode(html.replace(/<head>[\s\S]*?<\/head>/i, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
const RX_DAY = /^https:\/\/sigchofor25\.com\/volunteer\/#cal-\d{4}-\d\d-\d\d$/;

// ---------------------------------------------------------------- run fixtures
fs.mkdirSync(OUT, { recursive: true });
const built = {};
ok(cands.length > 0, 'feed has no upcoming campaign canvass');
console.log('Candidate shifts: ' + cands.map((e) => e.date).join(', '));
for (const f of G.OUTREACH_FIXTURES) {
  const label = 'outreach/' + f.id;
  const d = G.outreachBuild_(Object.assign({}, f.answers), feed, NOW);
  if (!ok(d.send, label + ': not built (' + d.reason + ')')) continue;
  built[f.id] = d;
  const ex = expectFor(f.answers);
  const T = G.OUTREACH_COPY;
  ok(d.variant === f.kase && d.outreach.kase === f.kase, label + ': case ' + d.variant + ', expected ' + f.kase);
  ok(d.lang === f.lang, label + ': lang ' + d.lang + ', expected ' + f.lang);
  const all = [d.subject, d.preheader, d.html, d.text].join('\n');
  const vis = visible(d.html);
  ok(!/\u2014/.test(all), label + ': emdash');
  ok(!/\{\{\w+\}\}/.test(all), label + ': leftover {{placeholder}}');
  ok(!/<!-- (BEGIN|END|IF|ENDIF) \w+ -->/.test(d.html + d.text), label + ': leftover block marker');
  ok(!/\{\w+\}/.test(vis + d.text + d.subject), label + ': unfilled {merge field}');
  ok(!/\b(undefined|null|NaN)\b/.test(vis + d.text + d.subject), label + ': undefined/null');
  ok(!/\*\*|\]\(/.test(vis + d.text), label + ': unparsed markup');
  ok(!/New Rose/i.test(all), label + ': mentions New Rose');
  ok(!/SMS|STOP/.test(all), label + ': SMS consent wording ("SMS" or "STOP") present');
  ok(/(PAID FOR BY|PAGADO POR) FRIENDS OF BYRON SIGCHO LOPEZ/.test(d.text) && /(Illinois State Board of Elections|Junta Electoral del Estado de Illinois)/.test(d.text), label + ': paid-for box or State Board notice missing');
  ok(!/Socialist Slate|Planilla Socialista|Ward Night|Noche del Distrito/.test(vis + d.text), label + ': slate or Ward Night content');
  ok(!/\b(Claude|AI|bot|bots|automation|automated)\b/i.test(vis + d.text), label + ': forbidden word');
  ok(d.attachments.length === 0, label + ': has an attachment');
  ok(!/Add to Google Calendar|Agregar a Google Calendar|Add to Apple|Agregar a Apple/.test(d.html), label + ': calendar buttons');
  ok(!/>When<|>Cuándo</.test(d.html), label + ': single-event card present');
  ok(d.subject === (f.lang === 'both' ? T.both_subject : T[f.lang].subject) && d.subject.length < 60, label + ': subject ' + d.subject);
  const kb = Buffer.byteLength(d.html) / 1024;
  ok(kb < (f.lang === 'both' ? 80 : 100), label + ': HTML is ' + kb.toFixed(1) + ' KB');
  // Third-party addresses in the visible text: none but the State Board's own site.
  const doms = (vis.match(/\b(?:[a-z0-9-]+\.)+(?:com|org|net|gov|edu|us)\b/gi) || []).map((x) => x.toLowerCase()).filter((x) => !/^(www\.)?sigchofor25\.com$/.test(x) && x !== 'elections.il.gov');
  ok(!doms.length, label + ': third-party domain in text: ' + doms.join(', '));
  for (const m of d.html.matchAll(/href="([^"]*)"/g)) ok(/^https:\/\//.test(m[1]), label + ': non-https href ' + m[1]);
  // Rows: every listed shift once per language, day-hash links, in date order.
  const Ls = f.lang === 'both' ? ['en', 'es'] : [f.lang];
  const rowHrefs = [...d.html.matchAll(/<p class="h"[^>]*><a class="h" href="([^"]+)"/g)].map((m) => m[1]);
  ok(rowHrefs.length === ex.all.length * Ls.length, label + ': ' + rowHrefs.length + ' row links, expected ' + ex.all.length * Ls.length);
  for (const u of ex.all) ok(rowHrefs.filter((h) => h === u).length === Ls.length, label + ': ' + u + ' appears ' + rowHrefs.filter((h) => h === u).length + ' times in the HTML rows');
  for (const h of rowHrefs) ok(RX_DAY.test(h), label + ': row link is not a day hash: ' + h);
  // Groups, from the plain text, per language.
  const hv = halves(d.text, f.lang);
  for (const L of Ls) {
    const C = T[L];
    const secs = sections(hv[L]).filter((s) => [C.fit_heading, C.rest_heading, C.all_heading].includes(s.heading));
    const by = (h) => secs.filter((s) => s.heading === h);
    for (const s of secs) ok(s.rows.length > 0 && s.rows.length === s.urls.length, label + ' ' + L + ': heading "' + s.heading + '" has ' + s.rows.length + ' rows / ' + s.urls.length + ' links');
    const flat = secs.flatMap((s) => s.urls);
    ok(JSON.stringify(flat.slice().sort()) === JSON.stringify(ex.all.slice().sort()) && new Set(flat).size === flat.length, label + ' ' + L + ': text lists do not hold every shift exactly once');
    if (f.kase === 'a') {
      ok(by(C.fit_heading).length === 1 && JSON.stringify(by(C.fit_heading)[0].urls) === JSON.stringify(ex.fit), label + ' ' + L + ': "fit" group is ' + JSON.stringify(by(C.fit_heading).map((s) => s.urls)) + ', expected ' + JSON.stringify(ex.fit));
      if (ex.rest.length) ok(by(C.rest_heading).length === 1 && JSON.stringify(by(C.rest_heading)[0].urls) === JSON.stringify(ex.rest), label + ' ' + L + ': "more" group wrong');
      else ok(by(C.rest_heading).length === 0, label + ' ' + L + ': "more" heading with nothing under it');
      ok(by(C.all_heading).length === 0 && !hv[L].includes(C.no_fit), label + ' ' + L + ': case a shows the all-list heading or the no-fit line');
    } else {
      ok(by(C.all_heading).length === 1 && JSON.stringify(by(C.all_heading)[0].urls) === JSON.stringify(ex.all), label + ' ' + L + ': all-list wrong');
      ok(by(C.fit_heading).length === 0 && by(C.rest_heading).length === 0, label + ' ' + L + ': fit/more headings in case ' + f.kase);
      ok(hv[L].includes(C.no_fit) === (f.kase === 'b'), label + ' ' + L + ': no-fit line ' + (f.kase === 'b' ? 'missing' : 'present'));
    }
    ok(hv[L].includes(C.told_intro) === ex.anySlot, label + ' ' + L + ': told list ' + (ex.anySlot ? 'missing' : 'present'));
    ok(hv[L].split(C.howto.replace(/\*\*/g, '').slice(0, 30)).length === 2, label + ' ' + L + ': how-to line not exactly once');
    ok(hv[L].includes(C.button + ':\n' + C.button_url), label + ' ' + L + ': map button missing from text');
    ok(hv[L].includes(G.COPY.canvass[L].signoff) && hv[L].includes(G.COPY.canvass[L].bring.split('[')[0]), label + ' ' + L + ': canvass sign-off or bring line missing');
    ok(d.text.includes(C.why), label + ' ' + L + ': footer why line missing');
  }
  // Language layout.
  const divider = /==============================\nEn español\n==============================/.test(d.text);
  if (f.lang === 'both') {
    ok(divider && d.text.includes(G.COPY.common.lang_note) && /<td lang="en" class="px"/.test(d.html) && /<td lang="es" class="px"/.test(d.html), label + ': both-language layout missing');
    ok(d.text.indexOf(T.en.headline.toUpperCase()) < d.text.indexOf(T.es.headline.toUpperCase()), label + ': English not first');
  } else {
    const other = f.lang === 'en' ? 'es' : 'en';
    ok(!divider && !d.text.includes(T[other].headline.toUpperCase()) && !d.html.includes(T[other].intro), label + ': other language present');
    ok(d.html.includes('<html lang="' + f.lang + '"'), label + ': html lang');
  }
  // The text part carries the same site links as the HTML (rows, map, canvass page).
  // (The text shows a link whose text is already the address as that text, without https://, as Render.gs does.)
  const want = (s) => [...new Set([...s.matchAll(/(?:https:\/\/)?\bsigchofor25\.com\/(?:volunteer|canvass)\/[^\s"<)]*/g)].map((m) => decode(m[0]).replace(/^(?!https:)/, 'https://')))].sort();
  const hl = want(d.html.match(/href="[^"]+"/g).join(' ')), tl = want(d.text);
  ok(JSON.stringify(hl) === JSON.stringify(tl), label + ': link sets differ. html ' + hl.join(' ') + ' | text ' + tl.join(' '));
  fs.writeFileSync(path.join(OUT, f.id + '.html'), d.html);
  fs.writeFileSync(path.join(OUT, f.id + '.txt'), d.text);
  console.log('  ' + label.padEnd(24) + ' case ' + d.variant + '  ' + d.lang.padEnd(4) + ' fit ' + d.outreach.fit.length + ' more ' + d.outreach.rest.length + '  ' + kb.toFixed(1) + ' KB  ' + d.subject);
}

// Rows that must not get an email.
const skipJunk = G.outreachBuild_(G.fxOutreach_('TEST - site form check', 'Row', { sat: ['12:00 - 2:00 PM'] }, 'English'), feed, NOW);
ok(!skipJunk.send && skipJunk.reason === 'test_name', 'junk name must not build: ' + skipJunk.reason);
const noFeed = G.outreachBuild_(G.OUTREACH_FIXTURES[0].answers, null, NOW);
ok(!noFeed.send && noFeed.reason === 'feed_unavailable', 'no feed must not build: ' + noFeed.reason);
const late = G.outreachBuild_(G.OUTREACH_FIXTURES[0].answers, feed, '2027-03-01T10:00:00-06:00');
ok(!late.send && late.reason === 'no_shifts', 'no upcoming shifts must not build: ' + late.reason);
// The canvass confirmation still carries its SMS line (only the outreach email drops it).
ok(/(Text|Envía) STOP/.test(G.decide('canvass', G.FIXTURES.find((x) => x.form === 'canvass').answers, { feed, history: [], now: NOW }).text), 'canvass confirmation lost its SMS line');
// The confirmations still render with the stock shell (the hook is opt-in).
ok(G.decide('canvass', G.FIXTURES.find((x) => x.form === 'canvass').answers, { feed, history: [], now: NOW }).html.indexOf('more_event') < 0, 'confirmation shell picked up the outreach sections');

console.log(`\n${G.OUTREACH_FIXTURES.length} outreach fixtures, ${checks} checks, ${failures} failed.`);
console.log('Written to ' + OUT);
process.exit(failures ? 1 : 0);
