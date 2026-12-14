/**
 * Diag.gs: sendDeliveryCheck() sends the confirmation for the next campaign canvass five ways to one
 * address, LOCAL_DIAG_TO in Local.gs, changing one thing at a time. Which of the five arrive
 * shows which property of the script-built message keeps it out of the inbox.
 *
 *   1/5  MailApp, exactly as onFormSubmit sends it (display name, reply-to, .ics attached)
 *   2/5  MailApp, the same without the attachment
 *   3/5  MailApp, the same as 1 without the display name (the mailbox's own name)
 *   4/5  Gmail API (Users.Messages.send, raw message): display name, reply-to, .ics attached
 *   5/5  Gmail API, the same as 4 without the attachment
 *
 * Run it by hand from the editor. No trigger calls it. The email is built by decide()
 * (Render.gs) from a fictional sign-up in Fixtures.gs, the live feed and the live .ics, so it
 * is what a supporter gets. It ignores ENABLED, the per-form switches and TEST_RECIPIENT, does
 * not use the junk filter or the 10-minute repeat rule on the recipient, and writes nothing
 * to the log sheet. It never mails any address other than LOCAL_DIAG_TO.
 */

var DIAG_PAUSE_MS_ = 3000;

function sendDeliveryCheck() {
  var props = PropertiesService.getScriptProperties().getProperties();
  var from = diagSender_(props);
  var to = diagRecipient_(props, from);
  var replyTo = replyTo_(props);
  var m = diagMessage_();
  var blobs = m.blobs, d = m.d;

  var mail = function (n, withAttachment, withName) {
    var msg = { to: to, subject: diagSubject_(n, d.subject), body: d.text, htmlBody: d.html };
    if (withName) msg.name = APP.FROM_NAME;
    if (withAttachment) msg.attachments = blobs;
    if (replyTo) msg.replyTo = replyTo;
    MailApp.sendEmail(msg);
    return '';
  };
  var api = function (n, withAttachment) {
    var raw = buildRawMessage_({
      to: to, fromName: APP.FROM_NAME, from: from, replyTo: replyTo,
      subject: diagSubject_(n, d.subject), text: d.text, html: d.html,
      attachments: withAttachment ? blobs : []
    });
    var res = Gmail.Users.Messages.send({ raw: raw }, 'me');
    return res && res.id ? String(res.id) : '';
  };
  var variants = [
    { label: 'MailApp, as live (name, reply-to, .ics)', run: function () { return mail(1, true, true); } },
    { label: 'MailApp, no attachment', run: function () { return mail(2, false, true); } },
    { label: 'MailApp, no display name', run: function () { return mail(3, true, false); } },
    { label: 'Gmail API, raw message with .ics', run: function () { return api(4, true); } },
    { label: 'Gmail API, raw message, no attachment', run: function () { return api(5, false); } }
  ];

  var masked = diagMask_(to);
  var summary = variants.map(function (v, i) {
    if (i > 0) Utilities.sleep(DIAG_PAUSE_MS_);
    var row = { n: i + 1, label: v.label, result: 'sent', id: '' };
    try {
      row.id = v.run();
    } catch (err) {
      row.result = String(err && err.message ? err.message : err).split(to).join(masked).slice(0, 300);
    }
    return row;
  });

  Logger.log('Delivery check to ' + masked + ': ' + d.variant + ', ' + d.lang + ', event ' + d.eventId +
    ', attachment ' + blobs[0].getName() + ', reply-to ' + (replyTo ? 'set' : 'not set') + '.');
  summary.forEach(function (r) {
    Logger.log(r.n + '/5 ' + r.label + ': ' + r.result + (r.id ? ' (message id ' + r.id + ')' : ''));
  });
  return summary;
}

function diagSubject_(n, subject) {
  return '[Delivery check ' + n + '/5] ' + subject;
}

/** The sending mailbox: the Gmail profile if it can be read, else OWNER_EMAIL from setup(). */
function diagSender_(props) {
  var addr = '';
  try { addr = String(Gmail.Users.getProfile('me').emailAddress || ''); } catch (e) { /* use OWNER_EMAIL */ }
  addr = addr || String(props[PROP.OWNER_EMAIL] || '');
  if (!addr) throw new Error('Delivery check stopped: the sending address is unknown. Fill LOCAL_CAMPAIGN_ADDRESS in Local.gs and run setup() first. Nothing was sent.');
  return addr;
}

/** LOCAL_DIAG_TO, checked. Never any other source of addresses. */
function diagRecipient_(props, from) {
  var raw = typeof LOCAL_DIAG_TO === 'undefined' ? '' : String(LOCAL_DIAG_TO || '');
  var to = raw.trim();
  if (!to) throw new Error('Delivery check stopped: LOCAL_DIAG_TO is not set in Local.gs. Add the one address to send to. Nothing was sent.');
  if (!RX_EMAIL_.test(to) || /PASTE/i.test(to) || /[,;<>\s]/.test(to)) {
    throw new Error('Delivery check stopped: LOCAL_DIAG_TO in Local.gs is not a single valid email address. Nothing was sent.');
  }
  var own = [from, props[PROP.OWNER_EMAIL]];
  if (typeof LOCAL_CAMPAIGN_ADDRESS !== 'undefined') own.push(LOCAL_CAMPAIGN_ADDRESS);
  try { own.push(Session.getEffectiveUser().getEmail()); } catch (e) { /* not available; the others still apply */ }
  var lower = to.toLowerCase();
  var isOwn = own.some(function (a) { return a && String(a).trim().toLowerCase() === lower; });
  if (isOwn) throw new Error('Delivery check stopped: LOCAL_DIAG_TO is this account\'s own address. Use the outside mailbox that is missing the confirmations. Nothing was sent.');
  return to;
}

/**
 * The next campaign canvass's confirmation as onFormSubmit builds it: decide() with the live
 * feed and the current time, both languages, bringing 1, then the same .ics fetch. Any gap stops the
 * run before the first send.
 */
function diagMessage_() {
  var feed = getFeed();
  if (!feed) throw new Error('Delivery check stopped: the event feed could not be read, so the email would have no event card or calendar file. Nothing was sent.');
  var nowIso = nowChicagoIso();
  var ev = outreachShifts_(feed, makeNow_(nowIso))[0];
  if (!ev) throw new Error('Delivery check stopped: the feed has no upcoming campaign canvass. Nothing was sent.');
  var label = ev.en.title + ', ' + ev.en.place + ' [' + ev.id + ']';
  var answers = fxRsvp_(FX_ROSA_, label, ev.en.dateLong.replace(/, \d{4}$/, ''), '1');
  var d = decide('rsvp', answers, { feed: feed, history: [], now: nowIso });
  if (!d.send) throw new Error('Delivery check stopped: no email was built (' + (d.reason || 'no reason given') + '). Nothing was sent.');
  if (d.eventId !== ev.id || d.lang !== 'both' || (d.attachments || []).length !== 1) {
    throw new Error('Delivery check stopped: the email built was ' + d.variant + ' for ' + d.eventId + ' with ' + (d.attachments || []).length +
      ' calendar file(s), not the confirmation for ' + ev.id + ' with one. Nothing was sent.');
  }
  var att = fetchAttachments(d.attachments);
  if (att.failed || att.blobs.length !== 1) {
    throw new Error('Delivery check stopped: the calendar file ' + d.attachments[0].url + ' could not be fetched. Without it variants 1, 3 and 4 would mean nothing. Nothing was sent.');
  }
  return { d: d, blobs: att.blobs };
}

/** r***@gmail.com: enough to tell which mailbox, not the whole address. */
function diagMask_(addr) {
  var p = String(addr).split('@');
  return p[0].charAt(0) + '***@' + (p[1] || '');
}
