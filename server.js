// Job board: public list of jobs + password-protected admin to add job links.
const express = require('express');
const cheerio = require('cheerio');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const SITE_NAME = process.env.SITE_NAME || 'Remote Job Board';
const SITE_TAGLINE = process.env.SITE_TAGLINE || 'Hand-picked remote and AI-training jobs, updated regularly.';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('jb:' + ADMIN_PASSWORD).digest('hex');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'jobs.json');
const SHOT_DIR = path.join(DATA_DIR, 'screenshots');

fs.mkdirSync(SHOT_DIR, { recursive: true });
if (ADMIN_PASSWORD === 'changeme') {
  console.warn('WARNING: ADMIN_PASSWORD is not set. Using the default "changeme" — set it before going live.');
}

// ---------- storage (simple JSON file) ----------
function loadJobs() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return []; }
}
function saveJobs(jobs) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(jobs, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
let jobs = loadJobs();

// ---------- auth (signed cookie) ----------
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('hex');
}
function makeToken() {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 14; // 14 days
  return `${exp}.${sign(String(exp))}`;
}
function validToken(token) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(exp);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function requireAdmin(req, res, next) {
  if (validToken(getCookie(req, 'jb_session'))) return next();
  res.status(401).json({ error: 'Not logged in' });
}

// ---------- page metadata extraction ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function clean(text, max = 600) {
  if (!text) return '';
  const t = cheerio.load(`<div>${text}</div>`)('div').text().replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

function findJobPosting(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) { const f = findJobPosting(n); if (f) return f; }
    return null;
  }
  const type = node['@type'];
  if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) return node;
  if (node['@graph']) return findJobPosting(node['@graph']);
  return null;
}

function formatSalary(bs) {
  if (!bs || typeof bs !== 'object') return '';
  const cur = bs.currency || '';
  const v = bs.value || {};
  const unit = (v.unitText || '').toLowerCase();
  const amt = v.minValue && v.maxValue ? `${v.minValue}–${v.maxValue}` : (v.value || v.minValue || v.maxValue || '');
  if (!amt) return '';
  return `${cur === 'USD' ? '$' : cur + ' '}${amt}${unit ? ' / ' + unit : ''}`;
}

async function fetchMetadata(rawUrl) {
  const url = new URL(rawUrl);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http(s) links are supported');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let html = '';
  let finalUrl = url.href;
  try {
    const r = await fetch(url.href, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    finalUrl = r.url || finalUrl;
    html = (await r.text()).slice(0, 3_000_000);
  } finally {
    clearTimeout(timer);
  }

  const $ = cheerio.load(html);
  const meta = (...names) => {
    for (const n of names) {
      const v = $(`meta[property="${n}"]`).attr('content') || $(`meta[name="${n}"]`).attr('content');
      if (v && v.trim()) return v.trim();
    }
    return '';
  };
  const abs = (u) => { try { return u ? new URL(u, finalUrl).href : ''; } catch { return ''; } };

  // Structured job data (JSON-LD JobPosting) — most accurate when present
  let job = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (job) return;
    try { job = findJobPosting(JSON.parse($(el).contents().text())); } catch { /* ignore bad JSON */ }
  });

  const host = new URL(finalUrl).hostname.replace(/^www\./, '');
  const siteName = meta('og:site_name', 'application-name') || '';
  const title = clean(job?.title, 160) || clean(meta('og:title', 'twitter:title'), 160) || clean($('title').first().text(), 160) || host;
  const description = clean(job?.description, 500) || clean(meta('og:description', 'twitter:description', 'description'), 500);
  const company = clean(job?.hiringOrganization?.name, 80) || siteName || prettyHost(host);
  const image = abs(meta('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'))
    || abs(job?.hiringOrganization?.logo?.url || job?.hiringOrganization?.logo);
  const icon = abs($('link[rel="apple-touch-icon"]').attr('href') || $('link[rel~="icon"]').attr('href') || '/favicon.ico');

  let location = '';
  if (job) {
    if (String(job.jobLocationType || '').toUpperCase().includes('TELECOMMUTE')) location = 'Remote';
    else {
      const loc = Array.isArray(job.jobLocation) ? job.jobLocation[0] : job.jobLocation;
      const a = loc?.address || {};
      location = [a.addressLocality, a.addressRegion, a.addressCountry?.name || a.addressCountry].filter((x) => typeof x === 'string' && x).join(', ');
    }
  }
  const pay = formatSalary(job?.baseSalary);
  const type = Array.isArray(job?.employmentType) ? job.employmentType.join(', ') : (job?.employmentType || '');

  return { title, description, company, image, icon, location, pay, type: String(type).replace(/_/g, ' ').toLowerCase(), host };
}

function prettyHost(host) {
  const base = host.split('.').slice(-2, -1)[0] || host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

// Screenshot of the job page ("the interface"), used when the site has no preview image.
// Needs Playwright + Chromium installed on the server; skipped gracefully otherwise.
let browserPromise = null;
async function getBrowser() {
  if (!browserPromise) {
    const { chromium } = require('playwright');
    browserPromise = chromium.launch({ args: ['--no-sandbox'] }).catch((e) => { browserPromise = null; throw e; });
  }
  return browserPromise;
}
async function takeScreenshot(rawUrl) {
  const browser = await getBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  try {
    const page = await ctx.newPage();
    await page.goto(rawUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const name = crypto.randomBytes(8).toString('hex') + '.jpg';
    await page.screenshot({ path: path.join(SHOT_DIR, name), type: 'jpeg', quality: 75 });
    return `/screenshots/${name}`;
  } finally {
    await ctx.close();
  }
}
function screenshotsAvailable() {
  try { require.resolve('playwright'); return true; } catch { return false; }
}

// ---------- app ----------
const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/screenshots', express.static(SHOT_DIR, { maxAge: '30d' }));

const publicJob = ({ clicks, ...j }) => j;

// Public: list jobs, newest first
app.get('/api/jobs', (req, res) => {
  const list = [...jobs].sort((a, b) => b.createdAt - a.createdAt);
  res.json(list.map(publicJob));
});

// Public: click-through to the job site (with your referral link), counts clicks
app.get('/go/:id', (req, res) => {
  const job = jobs.find((j) => j.id === req.params.id);
  if (!job) return res.redirect('/');
  job.clicks = (job.clicks || 0) + 1;
  saveJobs(jobs);
  res.redirect(302, job.url);
});

// Admin auth
app.post('/api/login', (req, res) => {
  const pw = String(req.body?.password || '');
  const a = crypto.createHash('sha256').update(pw).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Wrong password' });
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `jb_session=${makeToken()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=1209600${secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'jb_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/config', (req, res) => res.json({ siteName: SITE_NAME, tagline: SITE_TAGLINE }));
app.get('/api/me', (req, res) => res.json({ admin: validToken(getCookie(req, 'jb_session')), screenshots: screenshotsAvailable() }));

// Admin: list with click counts
app.get('/api/admin/jobs', requireAdmin, (req, res) => {
  res.json([...jobs].sort((a, b) => b.createdAt - a.createdAt));
});

// Admin: fetch details from a link (before saving)
app.post('/api/admin/preview', requireAdmin, async (req, res) => {
  const url = String(req.body?.url || '').trim();
  try {
    new URL(url);
  } catch {
    return res.status(400).json({ error: 'That does not look like a valid link (it should start with https://)' });
  }
  let data;
  try {
    data = await fetchMetadata(url);
  } catch (e) {
    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
    data = { title: '', description: '', company: prettyHost(host), image: '', icon: '', location: '', pay: '', type: '', host, warning: `Could not read the page (${e.message}). Fill in the details by hand.` };
  }
  // No preview image from the site? Take a screenshot of the page instead.
  if (!data.image && req.body?.screenshot !== false && screenshotsAvailable()) {
    try { data.image = await takeScreenshot(url); data.imageIsScreenshot = true; } catch (e) { data.screenshotError = e.message; }
  }
  res.json(data);
});

// Admin: take a fresh screenshot on demand
app.post('/api/admin/screenshot', requireAdmin, async (req, res) => {
  try { res.json({ image: await takeScreenshot(String(req.body?.url || '')) }); }
  catch (e) { res.status(500).json({ error: 'Screenshot failed: ' + e.message }); }
});

const FIELDS = ['url', 'title', 'description', 'company', 'image', 'icon', 'location', 'pay', 'type'];
function pickFields(body) {
  const out = {};
  for (const f of FIELDS) if (body[f] !== undefined) out[f] = String(body[f]).trim().slice(0, f === 'description' ? 2000 : 1000);
  return out;
}
function validUrl(u) {
  try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; }
}

app.post('/api/admin/jobs', requireAdmin, (req, res) => {
  const data = pickFields(req.body || {});
  if (!validUrl(data.url)) return res.status(400).json({ error: 'A valid job link is required' });
  if (!data.title) return res.status(400).json({ error: 'A title is required' });
  const job = { id: crypto.randomBytes(6).toString('hex'), ...data, clicks: 0, createdAt: Date.now() };
  jobs.push(job);
  saveJobs(jobs);
  res.json(job);
});

app.put('/api/admin/jobs/:id', requireAdmin, (req, res) => {
  const job = jobs.find((j) => j.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Not found' });
  const data = pickFields(req.body || {});
  if (data.url !== undefined && !validUrl(data.url)) return res.status(400).json({ error: 'Invalid link' });
  Object.assign(job, data);
  if (req.body?.bumpToTop) job.createdAt = Date.now();
  saveJobs(jobs);
  res.json(job);
});

app.delete('/api/admin/jobs/:id', requireAdmin, (req, res) => {
  const job = jobs.find((j) => j.id === req.params.id);
  if (job?.image?.startsWith('/screenshots/')) fs.rm(path.join(SHOT_DIR, path.basename(job.image)), () => {});
  jobs = jobs.filter((j) => j.id !== req.params.id);
  saveJobs(jobs);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`Job board running on http://localhost:${PORT}  (admin: /admin)`));
