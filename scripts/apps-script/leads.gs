/**
 * Starlight Hangars website leads: a Google Apps Script web app.
 *
 * The "Schedule a Demo" modal and the ROI report form (assets/site.js)
 * POST URL-encoded fields here. Each lead becomes a row in the "Leads"
 * sheet, and an email alert goes to NOTIFY_EMAIL. The script answers with
 * JSON ({ ok: true } or { ok: false, error }) so the site can show a real
 * success or error message.
 *
 * Setup (once):
 *   1. Open the "06 Website Leads" sheet in Google Drive (02 Outreach folder).
 *      It already has the "Leads" tab and header row. Any other Sheet works too;
 *      setup() creates the tab and header if they are missing.
 *   2. In the Sheet: Extensions → Apps Script. Replace Code.gs with this file and save.
 *   3. Optional: set NOTIFY_EMAIL below (blank = the Google account that deploys it).
 *   4. Select `setup` in the function menu and click Run. Approve the permissions
 *      (Sheets + send email as you). It adds the header row and sends a test email.
 *   5. Deploy → New deployment → type "Web app".
 *      Execute as: Me. Who has access: Anyone. Click Deploy.
 *   6. Copy the Web app URL (ends in /exec) into STARLIGHT_LEAD_CONFIG.endpoint
 *      in assets/site.js.
 *
 * After editing this script, publish the change with Deploy → Manage deployments →
 * (pencil) → Version: New version → Deploy. The /exec URL stays the same.
 *
 * Lead source (added Dec 2026): the site also sends where the visitor came from.
 * Those columns sit after "Page", so older rows keep their columns. The first lead
 * after a redeploy adds any missing header cells to row 1.
 * "Source" and "First source" are worked out here from the referrer and UTM tags
 * (see source_ below); the site does not send them.
 */

const SHEET_NAME = 'Leads';
const NOTIFY_EMAIL = 'info@starlighthangars.com';
const MIN_FILL_MS = 3000;   // matches STARLIGHT_LEAD_CONFIG.minFillMs in assets/site.js
const MAX_FIELD_LENGTH = 2000;

// [request parameter, column header]
const FIELDS = [
  ['type', 'Type'],
  ['name', 'Name'],
  ['email', 'Email'],
  ['company', 'Company / FBO'],
  ['airport', 'Airport'],
  ['role', 'Role'],
  ['phone', 'Phone'],
  ['hangar', 'Hangar size / aircraft'],
  ['message', 'Message'],
  ['plan', 'Interest'],
  ['page', 'Page'],
  // Lead source. Append new columns at the end only.
  ['source', 'Source'],
  ['first_source', 'First source'],
  ['landing_page', 'Landing page'],
  ['referrer', 'Referrer'],
  ['utm_source', 'UTM source'],
  ['utm_medium', 'UTM medium'],
  ['utm_campaign', 'UTM campaign'],
  ['utm_content', 'UTM content'],
  ['utm_term', 'UTM term'],
  ['first_landing_page', 'First landing page'],
  ['first_referrer', 'First referrer'],
  ['first_utm', 'First UTM'],
  ['first_seen', 'First visit'],
];

// Referrer hosts, matched on the end of the hostname. AI assistants first.
const AI_HOSTS = ['chatgpt.com', 'chat.openai.com', 'openai.com', 'perplexity.ai', 'copilot.microsoft.com',
  'gemini.google.com', 'claude.ai', 'chat.mistral.ai', 'deepseek.com', 'you.com', 'meta.ai'];
const SEARCH_HOSTS = ['google.', 'bing.com', 'duckduckgo.com', 'search.yahoo.com', 'yahoo.com', 'ecosia.org',
  'search.brave.com', 'yandex.', 'baidu.com'];
const SOCIAL_HOSTS = { 'linkedin.com': 'LinkedIn', 'lnkd.in': 'LinkedIn', 'facebook.com': 'Facebook',
  'x.com': 'X', 't.co': 'X', 'twitter.com': 'X', 'youtube.com': 'YouTube', 'reddit.com': 'Reddit' };
const OWN_HOST = 'starlighthangars.com';

function doPost(e) {
  const params = (e && e.parameter) || {};

  // Honeypot: people never see this field. Tell bots it worked and keep nothing.
  if (params.website) return json_({ ok: true });
  if (Number(params.elapsed) < MIN_FILL_MS) return json_({ ok: false, error: 'too_fast' });

  const lead = {};
  FIELDS.forEach(([key]) => { lead[key] = clean_(params[key]); });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) {
    return json_({ ok: false, error: 'invalid_email' });
  }
  if (!lead.type) lead.type = 'Website lead';
  // Blank when the page sent no source fields (an older cached site.js).
  const firstUtm = lead.first_utm.split(' / ');
  lead.source = lead.landing_page ? source_(lead.utm_source, lead.utm_medium, lead.referrer) : '';
  lead.first_source = lead.first_landing_page ? source_(firstUtm[0], firstUtm[1], lead.first_referrer) : '';

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    getSheet_().appendRow([new Date()].concat(FIELDS.map(([key]) => asText_(lead[key]))));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'storage_failed' });
  } finally {
    lock.releaseLock();
  }

  // The lead is already saved, so an email problem must not fail the visitor.
  try {
    notify_(lead);
  } catch (err) {
    console.error(err);
  }
  return json_({ ok: true });
}

// Lets you open the /exec URL in a browser to confirm the deployment is live.
function doGet() {
  return json_({ ok: true, service: 'starlight-hangars-leads' });
}

// Run once from the editor: creates the sheet/header row and authorizes email.
function setup() {
  getSheet_();
  MailApp.sendEmail(recipient_(), 'Starlight Hangars lead form connected',
    'Website leads will be added to this spreadsheet:\n' +
    SpreadsheetApp.getActiveSpreadsheet().getUrl());
}

function getSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
  const headers = ['Received'].concat(FIELDS.map(([, header]) => header));
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else if (sheet.getLastColumn() < headers.length) {
    // Columns added since the sheet was made: fill in their header cells.
    const from = sheet.getLastColumn() + 1;
    sheet.getRange(1, from, 1, headers.length - from + 1)
      .setValues([headers.slice(from - 1)])
      .setFontWeight('bold');
  }
  return sheet;
}

// A readable channel for one visit, e.g. "AI assistant (chatgpt.com)",
// "Search (google.com)", "LinkedIn", "Email (outreach)", "Direct".
function source_(utmSource, utmMedium, referrer) {
  const source = String(utmSource || '').toLowerCase();
  const medium = String(utmMedium || '').toLowerCase();
  let host = '';
  const match = /^https?:\/\/([^\/:?#]+)/i.exec(referrer || '');
  if (match) host = match[1].toLowerCase().replace(/^www\./, '');
  const ends = (name, list) => list.some(item => item.endsWith('.')
    ? name.startsWith(item) || name.includes(`.${item}`)
    : name === item || name.endsWith(`.${item}`));

  if (source) {
    if (ends(source, AI_HOSTS)) return `AI assistant (${source})`;
    if (medium === 'email') return `Email (${source})`;
    const social = Object.keys(SOCIAL_HOSTS).find(name => source === name || source === name.split('.')[0] || source === SOCIAL_HOSTS[name].toLowerCase());
    if (social) return SOCIAL_HOSTS[social];
    return `Campaign (${medium ? `${source} / ${medium}` : source})`;
  }
  if (!host) return 'Direct';
  if (ends(host, [OWN_HOST])) return 'Internal';
  if (ends(host, AI_HOSTS)) return `AI assistant (${host})`;
  if (ends(host, SEARCH_HOSTS)) return `Search (${host})`;
  const social = Object.keys(SOCIAL_HOSTS).find(name => ends(host, [name]));
  if (social) return SOCIAL_HOSTS[social];
  return `Referral (${host})`;
}

function notify_(lead) {
  const who = lead.name || lead.email;
  const subject = `${lead.type}: ${who}${lead.company ? ` (${lead.company})` : ''}`;
  const body = FIELDS
    .filter(([key]) => lead[key])
    .map(([key, header]) => `${header}: ${lead[key]}`)
    .join('\n') +
    `\n\nAll leads: ${SpreadsheetApp.getActiveSpreadsheet().getUrl()}`;
  MailApp.sendEmail({ to: recipient_(), replyTo: lead.email, subject, body });
}

function recipient_() {
  return NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
}

function clean_(value) {
  return String(value == null ? '' : value).trim().slice(0, MAX_FIELD_LENGTH);
}

// A leading apostrophe stores the value as plain text: "=HYPERLINK(...)" can't run
// as a formula, and phone numbers or codes aren't turned into numbers or dates.
// Sheets hides the apostrophe.
function asText_(value) {
  return value ? `'${value}` : value;
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
