/**
 * Outreach.gs: a one-off email to everyone who filled in the canvass team form, now that
 * dated canvass shifts are on the website. Each person sees up to OUTREACH_ROWS_ upcoming
 * campaign canvasses, each once, with the ones that fit the times they gave us first. The map
 * button leads to the rest (a longer list would pass the size where Gmail clips an email).
 *
 * Run by hand from the editor, in this order. No trigger calls any of these, and nothing
 * here runs on a form submission.
 *
 *   outreachDraftSample()  one sample draft (fictional person) to the sending mailbox only
 *   outreachDraftAll()     one Gmail DRAFT per person (latest response per email address),
 *                          addressed to them. Nothing is sent. Records the draft ids in
 *                          Script Properties (OUTREACH_CANVASS_DRAFTS) and logs a table with
 *                          masked addresses. Refuses while drafts from a run are recorded.
 *   outreachClearDrafts()  deletes only the recorded drafts, then forgets them
 *   outreachSendDrafts()   sends exactly the recorded drafts (at most 25, 2 seconds apart),
 *                          one log sheet row each (form "canvass-outreach"), then records
 *                          OUTREACH_CANVASS_SENT and never runs again
 *
 * The email is built by decide() (Render.gs) with this file's planner and a copy of the
 * shell that has a second event list and a line after the lists (outreachShell_). The rows,
 * the "you told us" list, the greeting, the footer and both-language layout are the same code
 * the confirmations use.
 */

var OUTREACH_FORM_ = 'canvass';
var OUTREACH_LOG_FORM_ = 'canvass-outreach';
var OUTREACH_PROP_ = 'OUTREACH_CANVASS_DRAFTS';
var OUTREACH_SENT_PROP_ = 'OUTREACH_CANVASS_SENT';
var OUTREACH_MAX_ = 25;
var OUTREACH_PAUSE_MS_ = 2000;
var OUTREACH_ROWS_ = 12; // canvasses listed per language

// ---------------------------------------------------------------- copy (same markup as Copy.gs)
var OUTREACH_COPY = {
  en: {
    subject: 'Pick a canvass shift',
    preheader_fit: 'The dated canvasses that fit the times you gave us.',
    preheader_all: 'The next canvasses on our calendar, with links to sign up.',
    headline: 'Canvass shifts are on the calendar.',
    intro: 'You signed up to knock doors with us. We now have dated canvass shifts on our website, and you can sign up for each one there.',
    place: 'Each canvass below starts from the {place}, {address}.',
    told_intro: 'When you signed up, you told us you can knock doors:',
    fit_heading: 'Canvasses that fit your times:',
    rest_heading: 'More canvasses on the calendar:',
    no_fit: 'No canvass lines up with those times yet.',
    all_heading: 'The next canvasses on the calendar:',
    howto: "Each link opens that day on our calendar. On the canvass, press **Sign up**, add your name and email, then press **I'm coming**. That puts you on the list.",
    button: 'See every shift on the map',
    button_url: 'https://sigchofor25.com/volunteer/#map',
    why: "You got this email because you signed up to canvass with Byron's campaign. If you would rather not get emails about canvass shifts, reply and tell us."
  },
  es: {
    subject: 'Elige tu caminata',
    preheader_fit: 'Las caminatas con fecha que coinciden con los horarios que nos diste.',
    preheader_all: 'Las próximas caminatas de nuestro calendario, con enlaces para apuntarte.',
    headline: 'Las caminatas ya están en el calendario.',
    intro: 'Te apuntaste para tocar puertas con nosotros. Ya tenemos caminatas con fecha en nuestro sitio web, y ahí puedes apuntarte a cada una.',
    place: 'Todas las caminatas de abajo salen desde {place_art}, {address}.',
    told_intro: 'Cuando te apuntaste, nos dijiste que puedes tocar puertas:',
    fit_heading: 'Caminatas que coinciden con tus horarios:',
    rest_heading: 'Más caminatas en el calendario:',
    no_fit: 'Todavía no hay ninguna caminata en esos horarios.',
    all_heading: 'Las próximas caminatas del calendario:',
    howto: 'Cada enlace te lleva a ese día en nuestro calendario. En la caminata, presiona **Apúntate**, pon tu nombre y tu correo, y luego presiona **Voy**. Así quedas en la lista.',
    button: 'Mira el mapa de turnos',
    button_url: 'https://sigchofor25.com/volunteer/#map',
    why: 'Recibiste este correo porque te apuntaste para tocar puertas con la campaña de Byron. Si prefieres no recibir correos sobre las caminatas, responde y avísanos.'
  },
  both_subject: 'Pick a canvass shift | Elige tu caminata'
};

// ---------------------------------------------------------------- matching (pure)

/** Upcoming campaign canvasses: no Socialist Slate, no Ward Nights, no meetups, no cap. */
function outreachShifts_(feed, now) {
  return sortedEvents_(feed).filter(function (e) { return isCampCanvass_(e) && eligibleGeneral_(e, now); });
}

/** True when a ticked two-hour slot on the shift's weekday overlaps the shift at all. */
function outreachFits_(e, avail) {
  var p = String(e.date || e.start).slice(0, 10).split('-');
  var dow = (new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7; // Monday = 0
  var day = avail.filter(function (d) { return d.dayIndex === dow; })[0];
  if (!day || !day.slots.length) return false;
  var hm = function (iso) { var t = String(iso).slice(11, 16).split(':'); return (+t[0]) * 60 + (+t[1]); };
  var s = hm(e.start), en = e.end ? hm(e.end) : s + 120;
  return day.slots.some(function (i) {
    var h = VALUES.canvassSlotHours[i];
    return s < h[1] * 60 && en > h[0] * 60;
  });
}

/**
 * kase a: some shifts fit (fit first, then the rest); b: times given, none fit; c: no usable
 * times (blank, or only "Other" text). The soonest fitting shifts come first, then the soonest
 * others fill the list up to OUTREACH_ROWS_; no shift is in both. shifts: the ones listed.
 */
function outreachGroups_(a, feed, now) {
  var all = feed ? outreachShifts_(feed, now) : [];
  var avail = availability_(a);
  var gaveTimes = avail.some(function (d) { return d.slots.length > 0; });
  var fit = gaveTimes ? all.filter(function (e) { return outreachFits_(e, avail); }) : [];
  var rest = all.filter(function (e) { return fit.indexOf(e) < 0; });
  fit = fit.slice(0, OUTREACH_ROWS_);
  rest = rest.slice(0, OUTREACH_ROWS_ - fit.length);
  var shifts = all.filter(function (e) { return fit.indexOf(e) >= 0 || rest.indexOf(e) >= 0; });
  var kase = !gaveTimes ? 'c' : fit.length ? 'a' : 'b';
  return { shifts: shifts, avail: avail, gaveTimes: gaveTimes, fit: chrono_(fit), rest: chrono_(rest), kase: kase };
}

/** The planner decide() runs (ctx.planner). Same shape as the planners in Render.gs. */
function planOutreach_(c) {
  if (!c.feed) return { skip: 'feed_unavailable' };
  var g = outreachGroups_(c.a, c.feed, c.now);
  if (!g.shifts.length) return { skip: 'no_shifts' };
  var first = g.kase === 'a' ? g.fit : g.shifts;
  var second = g.kase === 'a' ? g.rest : [];
  // All at one place: say it once above the lists, and the rows show the place name only.
  var s0 = g.shifts[0];
  var onePlace = !!s0.address && g.shifts.every(function (e) { return e.address === s0.address && e.en.place === s0.en.place && e.es.place === s0.es.place; });

  var block = function (L) {
    var T = OUTREACH_COPY[L], K = COPY.canvass[L];
    var b = { paragraph: [rich_(T.intro, {})], know: [], after: [], after_rows: [] };
    b.headline = T.headline;
    if (onePlace) {
      var parts = fmt_(T.place, { place: s0[L].place, place_art: L === 'es' ? esArt_(s0[L].place) : s0[L].place }).split('{address}');
      b.paragraph.push({
        __rich: true,
        html: esc_(parts[0]) + (s0.mapUrl ? anchor_(s0.mapUrl, s0.address, LINK_ADDR_, 't') : esc_(s0.address)) + esc_(parts[1] || ''),
        text: parts[0] + s0.address + (parts[1] || '')
      });
    }
    if (g.gaveTimes) {
      b.told = true;
      b.told_intro = T.told_intro;
      b.told_item = g.avail.map(function (d) { return availabilityLine_(d, L); });
      b.told_after = g.kase === 'b' ? [rich_(T.no_fit, {})] : [];
    }
    b.other_events = true;
    b.other_events_heading = g.kase === 'a' ? T.fit_heading : T.all_heading;
    b.other_event = first.map(function (e) { return rowFromEvent_(e, L, !onePlace); });
    if (second.length) {
      b.more_events = true;
      b.more_events_heading = T.rest_heading;
      b.more_event = second.map(function (e) { return rowFromEvent_(e, L, !onePlace); });
    }
    b.after_rows.push(rich_(T.howto, {}));
    b.button_bottom = true; b.bb_label = T.button; b.bb_url = T.button_url;
    b.after.push(rich_(K.bring, {}));
    b.signoff = K.signoff;
    return b;
  };
  // No SMS line: the August canvass form had no SMS consent, so the confirmations' texting
  // sentence is not true for these people. The State Board notice and paid-for box stay.
  var footer = function (L) { return [OUTREACH_COPY[L].why]; };
  var pre = g.kase === 'a' ? 'preheader_fit' : 'preheader_all';
  return {
    variant: g.kase,
    subject: { en: OUTREACH_COPY.en.subject, es: OUTREACH_COPY.es.subject, both: OUTREACH_COPY.both_subject },
    preheader: { en: OUTREACH_COPY.en[pre], es: OUTREACH_COPY.es[pre] },
    block: block, footer: footer, attachments: [], general: true
  };
}

// ---------------------------------------------------------------- the shell, with a second list

var OUTREACH_SHELL_ = null;

/**
 * SHELL_HTML / SHELL_TXT with two sections added right after the event list: the same list
 * again under the names more_events / more_event (its own heading), and the "after" paragraph
 * again as after_rows. Copied from the shell at run time, so design changes carry over.
 */
function outreachShell_() {
  if (!OUTREACH_SHELL_) OUTREACH_SHELL_ = { html: outreachTpl_(SHELL_HTML), text: outreachTpl_(SHELL_TXT) };
  return OUTREACH_SHELL_;
}

function outreachTpl_(tpl) {
  var list = outreachCut_(tpl, '<!-- IF other_events -->', '<!-- ENDIF other_events -->');
  var after = outreachCut_(tpl, '<!-- BEGIN after -->', '<!-- END after -->');
  var more = list.replace(/other_event/g, 'more_event');
  var rows = after.split('BEGIN after -->').join('BEGIN after_rows -->')
    .split('END after -->').join('END after_rows -->')
    .split('{{after}}').join('{{after_rows}}');
  var at = tpl.indexOf(list) + list.length;
  return tpl.slice(0, at) + more + rows + tpl.slice(at);
}

function outreachCut_(tpl, open, close) {
  var i = tpl.indexOf(open);
  var j = i < 0 ? -1 : tpl.indexOf(close, i);
  if (i < 0 || j < 0 || tpl.indexOf(open, i + 1) >= 0) throw new Error('Outreach: the shell no longer has exactly one "' + open + '" section.');
  j += close.length;
  if (tpl.charAt(j) === '\n') j++;
  return tpl.slice(i, j);
}

// ---------------------------------------------------------------- build one email (pure)

/** decide() with the outreach planner. d.outreach: case and the shift ids in each group. */
function outreachBuild_(answers, feed, nowIso) {
  var d = decide(OUTREACH_FORM_, answers, { feed: feed, history: [], now: nowIso, planner: planOutreach_, shell: outreachShell_() });
  if (d.send) {
    var g = outreachGroups_(answers, feed, makeNow_(nowIso));
    var id = function (e) { return e.id; };
    d.outreach = { kase: g.kase, shifts: g.shifts.map(id), fit: g.fit.map(id), rest: g.rest.map(id) };
  }
  return d;
}

function outreachMask_(addr) {
  var p = String(addr || '').split('@');
  return p.length < 2 ? '(none)' : p[0].charAt(0) + '***@' + p[1];
}

function outreachErr_(err, email) {
  var m = String(err && err.message ? err.message : err);
  if (email) m = m.split(email).join(outreachMask_(email));
  return m.slice(0, 300);
}

// ---------------------------------------------------------------- run by hand

function outreachDraftAll() {
  var sp = PropertiesService.getScriptProperties();
  var props = sp.getProperties();
  if (props[OUTREACH_SENT_PROP_]) throw new Error('Outreach stopped: these emails were already sent (' + props[OUTREACH_SENT_PROP_] + '). Nothing was drafted.');
  if (props[OUTREACH_PROP_]) throw new Error('Outreach stopped: drafts from an earlier run are still recorded. Send them with outreachSendDrafts(), or delete them with outreachClearDrafts() first. Nothing was drafted.');
  var me = props[PROP.OWNER_EMAIL];
  if (!me) throw new Error('Outreach stopped: OWNER_EMAIL is not set. Run setup() first. Nothing was drafted.');
  var formId = props[PROP.formId(OUTREACH_FORM_)];
  if (!formId) throw new Error('Outreach stopped: ' + PROP.formId(OUTREACH_FORM_) + ' is not set. Run setup() first. Nothing was drafted.');
  var feed = getFeed();
  var nowIso = nowChicagoIso();
  var shifts = feed ? outreachShifts_(feed, makeNow_(nowIso)) : [];
  if (!shifts.length) throw new Error('Outreach stopped: ' + (feed ? 'the feed has no upcoming campaign canvass.' : 'the event feed could not be read.') + ' Nothing was drafted.');

  // Every response, newest per email address.
  var responses = FormApp.openById(formId).getResponses().map(function (r) {
    var pairs = r.getItemResponses().map(function (ir) { return { title: ir.getItem().getTitle(), response: ir.getResponse() }; });
    return { time: r.getTimestamp().getTime(), answers: mapAnswers(OUTREACH_FORM_, pairs) };
  });
  var latest = {}, order = [], noEmail = [], dupes = 0;
  responses.forEach(function (r) {
    var e = asText_(r.answers.email).toLowerCase();
    if (!e) { noEmail.push(r); return; }
    if (!latest[e]) order.push(e); else dupes++;
    if (!latest[e] || r.time >= latest[e].time) latest[e] = r;
  });
  var people = order.map(function (e) { return latest[e]; }).concat(noEmail);

  // Decide everything first; create nothing if the list is larger than one send may take.
  var plan = people.map(function (r) {
    var person = readPerson_(OUTREACH_FORM_, r.answers);
    var row = { to: outreachMask_(person.email), lang: '', kase: '', fit: 0, other: 0, draftId: '', status: 'skipped', reason: '' };
    var junk = junkReason_(person);
    if (junk) { row.reason = junk; return { row: row }; }
    var d = outreachBuild_(r.answers, feed, nowIso);
    if (!d.send) { row.reason = d.reason || 'not_built'; return { row: row }; }
    row.lang = d.lang; row.kase = d.outreach.kase; row.fit = d.outreach.fit.length;
    row.other = d.outreach.shifts.length - d.outreach.fit.length;
    return { row: row, d: d };
  });
  var toDraft = plan.filter(function (p) { return p.d; });
  if (toDraft.length > OUTREACH_MAX_) throw new Error('Outreach stopped: ' + toDraft.length + ' people would get a draft, more than the ' + OUTREACH_MAX_ + ' one send allows. Nothing was drafted.');

  var rec = { created: nowIso, feed: feed.generated || '', shifts: shifts.length, responses: responses.length, duplicates: dupes, people: plan.map(function (p) { return p.row; }) };
  var replyTo = replyTo_(props);
  try {
    toDraft.forEach(function (p) {
      try {
        var raw = buildRawMessage_({
          to: p.d.email, fromName: APP.FROM_NAME, from: me, replyTo: replyTo,
          subject: p.d.subject, text: p.d.text, html: p.d.html, attachments: []
        });
        var res = Gmail.Users.Drafts.create({ message: { raw: raw } }, 'me');
        p.row.draftId = String(res && res.id ? res.id : '');
        p.row.status = p.row.draftId ? 'draft' : 'error';
        if (!p.row.draftId) p.row.reason = 'no_draft_id';
      } catch (err) {
        p.row.status = 'error';
        p.row.reason = outreachErr_(err, p.d.email);
      }
    });
  } finally {
    // Record whatever was created, even if something above threw, so a re-run cannot double up.
    if (rec.people.some(function (r) { return r.draftId; })) sp.setProperty(OUTREACH_PROP_, JSON.stringify(rec));
  }
  outreachLogTable_('Drafted (nothing sent). ' + responses.length + ' response(s), ' + dupes + ' older duplicate(s) dropped, ' + shifts.length + ' upcoming canvass(es).', rec.people);
  return rec;
}

/**
 * One draft of the first fictional fixture (case a, both languages) with the live feed, to the
 * sending mailbox only, subject "[SAMPLE] ...". Records nothing in OUTREACH_CANVASS_DRAFTS,
 * writes nothing to the log sheet, and does not affect outreachDraftAll's guards.
 */
function outreachDraftSample() {
  var props = PropertiesService.getScriptProperties().getProperties();
  var me = props[PROP.OWNER_EMAIL];
  if (!me) throw new Error('Outreach sample stopped: OWNER_EMAIL is not set. Run setup() first. Nothing was drafted.');
  var feed = getFeed();
  if (!feed) throw new Error('Outreach sample stopped: the event feed could not be read. Nothing was drafted.');
  var f = OUTREACH_FIXTURES[0];
  var d = outreachBuild_(Object.assign({}, f.answers), feed, nowChicagoIso());
  if (!d.send) throw new Error('Outreach sample stopped: no email was built (' + (d.reason || 'no reason given') + '). Nothing was drafted.');
  var raw = buildRawMessage_({
    to: me, fromName: APP.FROM_NAME, from: me, replyTo: replyTo_(props),
    subject: '[SAMPLE] ' + d.subject, text: d.text, html: d.html, attachments: []
  });
  var res = Gmail.Users.Drafts.create({ message: { raw: raw } }, 'me');
  var id = String(res && res.id ? res.id : '');
  Logger.log('Sample draft created (id ' + id + '), case ' + d.outreach.kase + ', ' + d.lang + ', ' + d.outreach.fit.length + ' fit / ' + d.outreach.rest.length + ' more, to the sending mailbox. Nothing was sent.');
  return id;
}

function outreachClearDrafts() {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty(OUTREACH_SENT_PROP_)) throw new Error('Outreach: already sent (' + sp.getProperty(OUTREACH_SENT_PROP_) + '). There are no drafts to clear.');
  var rec = JSON.parse(sp.getProperty(OUTREACH_PROP_) || 'null');
  if (!rec) { Logger.log('Outreach: no recorded drafts. Nothing to clear.'); return 0; }
  var removed = 0;
  rec.people.forEach(function (p) {
    if (!p.draftId || p.status !== 'draft') return;
    try { Gmail.Users.Drafts.remove('me', p.draftId); p.status = 'cleared'; removed++; }
    catch (err) { p.status = 'clear_failed'; p.reason = outreachErr_(err, ''); }
  });
  sp.deleteProperty(OUTREACH_PROP_);
  outreachLogTable_('Deleted ' + removed + ' recorded draft(s). Nothing was sent.', rec.people);
  return removed;
}

function outreachSendDrafts() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sp = PropertiesService.getScriptProperties();
    if (sp.getProperty(OUTREACH_SENT_PROP_)) throw new Error('Outreach stopped: already sent (' + sp.getProperty(OUTREACH_SENT_PROP_) + '). Nothing was sent.');
    var rec = JSON.parse(sp.getProperty(OUTREACH_PROP_) || 'null');
    var list = rec ? rec.people.filter(function (p) { return p.draftId && p.status === 'draft'; }) : [];
    if (!list.length) throw new Error('Outreach stopped: no recorded drafts. Run outreachDraftAll() first. Nothing was sent.');
    if (list.length > OUTREACH_MAX_) throw new Error('Outreach stopped: ' + list.length + ' drafts recorded, more than ' + OUTREACH_MAX_ + '. Nothing was sent.');
    var sheet = getLogSheet();
    // Marked before the first send, so a crash part-way can never lead to a second run.
    sp.setProperty(OUTREACH_SENT_PROP_, 'started ' + new Date().toISOString());
    list.forEach(function (p, i) {
      if (i > 0) Utilities.sleep(OUTREACH_PAUSE_MS_);
      var email = '';
      try {
        email = outreachDraftTo_(p.draftId);
        Gmail.Users.Drafts.send({ id: p.draftId }, 'me');
        p.status = 'sent'; p.reason = '';
      } catch (err) {
        p.status = 'error'; p.reason = outreachErr_(err, email);
      }
      try {
        appendLog(sheet, [new Date(), OUTREACH_LOG_FORM_, p.kase, p.lang, email, '', p.status, p.reason, '']);
      } catch (e) { /* the sheet failed; the table below still shows the result */ }
    });
    sp.setProperty(OUTREACH_SENT_PROP_, new Date().toISOString());
    sp.setProperty(OUTREACH_PROP_, JSON.stringify(rec));
    outreachLogTable_('Sent ' + list.filter(function (p) { return p.status === 'sent'; }).length + ' of ' + list.length + '.', rec.people);
    return rec;
  } finally {
    lock.releaseLock();
  }
}

/** The To address of a recorded draft (for the log sheet; never logged to the console). */
function outreachDraftTo_(draftId) {
  var dr = Gmail.Users.Drafts.get('me', draftId, { format: 'metadata', metadataHeaders: ['To'] });
  var hs = (dr && dr.message && dr.message.payload && dr.message.payload.headers) || [];
  for (var i = 0; i < hs.length; i++) {
    if (String(hs[i].name).toLowerCase() === 'to') {
      var v = String(hs[i].value || '').trim();
      var m = v.match(/<([^>]+)>/);
      return (m ? m[1] : v).toLowerCase();
    }
  }
  return '';
}

function outreachLogTable_(title, rows) {
  var lines = [title, 'n  email               lang  case  fit  other  result'];
  rows.forEach(function (r, i) {
    lines.push([String(i + 1), r.to, r.lang || '-', r.kase || '-', String(r.fit), String(r.other), r.status + (r.reason ? ' (' + r.reason + ')' : '')].join('  '));
  });
  Logger.log(lines.join('\n'));
}

// ---------------------------------------------------------------- fictional fixtures (test only)
// Made-up people, example.net addresses, 555 numbers. Used by test/outreach.mjs.

function fxOutreach_(first, last, days, langs, extra) {
  var a = { first: first, last: last, phone: '773-555-0150', email: (first + '.' + last).toLowerCase().replace(/[^a-z.]/g, '') + '@example.net', address: '2100 S Example Ave', host: '', langs: langs };
  Object.keys(days).forEach(function (k) { a[k] = days[k]; });
  return Object.assign(a, extra || {});
}

var OUTREACH_FIXTURES = [
  { id: 'both-fit', kase: 'a', lang: 'both',
    answers: fxOutreach_('Marisela', 'Ejemplo', { sat: ['12:00 - 2:00 PM', '2:00 - 4:00 PM'], sun: ['10:00 - 12:00 PM'], tue: ['6:00 - 8:00 PM'] }, 'Both'),
    note: 'Both languages. Saturday afternoons fit; Sunday 10 to 12 ends as the shifts start, so Sundays are "more".' },
  { id: 'en-weekend', kase: 'a', lang: 'en',
    answers: fxOutreach_('Daniel', 'Muestra', { sat: ['12:00 - 2:00 PM'], sun: ['2:00 - 4:00 PM'] }, 'English'),
    note: 'English. Both weekend days fit: one list, no "more" heading.' },
  { id: 'en-evenings', kase: 'b', lang: 'en',
    answers: fxOutreach_('Tomas', 'Prueba', { tue: ['6:00 - 8:00 PM'], thu: ['4:00 - 6:00 PM', '6:00 - 8:00 PM'] }, 'English'),
    note: 'English. Tuesday and Thursday evenings only: nothing fits yet.' },
  { id: 'both-mornings', kase: 'b', lang: 'both',
    answers: fxOutreach_('Lucia', 'Ficticia', { sat: ['8:00 - 10:00 AM'], sun: ['8:00 - 10:00 AM', '10:00 - 12:00 PM'] }, 'Both'),
    note: 'Both languages. Weekend mornings only: nothing fits yet.' },
  { id: 'notimes', kase: 'c', lang: 'both',
    answers: fxOutreach_('Ramon', 'Ejemplar', {}, ''),
    note: 'No times, language blank (both): one list, no "you told us".' },
  { id: 'other', kase: 'a', lang: 'en',
    answers: fxOutreach_('Elena', 'Simulada', { sat: ['12:00 - 2:00 PM', 'after 1, kids <b>nap</b> & "soccer"'], sun: ['mornings only'] }, 'English'),
    note: 'English. Saturday slot plus Other text, Sunday Other text only: echoed as typed (escaped).' },
  { id: 'other-only', kase: 'c', lang: 'en',
    answers: fxOutreach_('Pablo', 'Inventado', { sun: ['whenever'] }, 'English'),
    note: 'English. Only Other text, no slot: treated as no usable times.' },
  { id: 'es', kase: 'a', lang: 'es',
    answers: fxOutreach_('Graciela', 'Muestra', { sun: ['12:00 - 2:00 PM'] }, 'Spanish'),
    note: 'Spanish only. Sundays fit, Saturdays are "more".' }
];
