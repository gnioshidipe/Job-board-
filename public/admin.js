const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELDS = ['title', 'company', 'location', 'pay', 'type', 'description', 'image', 'icon', 'host'];
let editingId = null;
let jobs = [];

async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Please log in again'); }
  if (!r.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
function setMsg(el, text, kind = '') { el.textContent = text; el.className = 'msg ' + kind; }

// ---------- login ----------
function showLogin() { $('loginBox').classList.remove('hidden'); $('app').classList.add('hidden'); $('logout').classList.add('hidden'); }
function showApp() { $('loginBox').classList.add('hidden'); $('app').classList.remove('hidden'); $('logout').classList.remove('hidden'); loadJobs(); }

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', body: { password: $('pw').value } }); $('pw').value = ''; setMsg($('loginMsg'), ''); showApp(); }
  catch (err) { setMsg($('loginMsg'), err.message, 'err'); }
});
$('logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); showLogin(); });

// ---------- fetch details from link ----------
$('fetchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('fetchBtn');
  btn.disabled = true; btn.textContent = 'Fetching…';
  setMsg($('fetchMsg'), 'Reading the job page and capturing a preview. This can take up to 30 seconds…');
  try {
    const d = await api('/api/admin/preview', { method: 'POST', body: { url: $('url').value.trim() } });
    FIELDS.forEach((f) => { $(f).value = d[f] || ''; });
    $('jobForm').classList.remove('hidden');
    const notes = [];
    if (d.warning) notes.push(d.warning);
    if (d.imageIsScreenshot) notes.push('The site had no preview picture, so a screenshot of the page is used.');
    if (!d.image && d.screenshotError) notes.push('Could not take a screenshot of the page.');
    notes.push('Check the details below, edit anything you like, then click “Publish job”.');
    setMsg($('fetchMsg'), notes.join(' '), d.warning ? 'err' : 'ok');
    updatePreview();
    $('title').focus();
  } catch (err) {
    setMsg($('fetchMsg'), err.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = 'Fetch details';
  }
});

$('shotBtn').addEventListener('click', async () => {
  const btn = $('shotBtn');
  btn.disabled = true; btn.textContent = 'Capturing…';
  try { const d = await api('/api/admin/screenshot', { method: 'POST', body: { url: $('url').value.trim() } }); $('image').value = d.image; updatePreview(); }
  catch (err) { setMsg($('saveMsg'), err.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = 'Use page screenshot'; }
});

// ---------- live preview ----------
function updatePreview() {
  const j = Object.fromEntries(FIELDS.map((f) => [f, $(f).value]));
  const tags = [j.location, j.type, j.pay].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  $('preview').innerHTML = `
    <div class="job" style="pointer-events:none">
      <div class="thumb">${j.image ? `<img class="cover" src="${esc(j.image)}" alt="">` : `<div class="placeholder">${esc(j.company || j.host)}</div>`}<span class="badge">NEW</span></div>
      <div class="body">
        <div class="company">${j.icon ? `<img src="${esc(j.icon)}" alt="" onerror="this.remove()">` : ''}${esc(j.company || j.host)}</div>
        <h2>${esc(j.title || 'Job title')}</h2>
        ${j.description ? `<p class="desc">${esc(j.description)}</p>` : ''}
        ${tags ? `<div class="tags">${tags}</div>` : ''}
        <div class="foot"><span class="time">Posted just now</span><span class="apply">View job →</span></div>
      </div>
    </div>`;
}
FIELDS.forEach((f) => $(f).addEventListener('input', updatePreview));

// ---------- save ----------
function resetForm() {
  editingId = null;
  $('fetchForm').reset();
  FIELDS.forEach((f) => { $(f).value = ''; });
  $('jobForm').classList.add('hidden');
  $('formTitle').textContent = 'Post a new job';
  $('saveBtn').textContent = 'Publish job';
  setMsg($('fetchMsg'), '');
}
$('cancelBtn').addEventListener('click', () => { resetForm(); setMsg($('saveMsg'), ''); });

$('jobForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { url: $('url').value.trim(), ...Object.fromEntries(FIELDS.map((f) => [f, $(f).value])) };
  try {
    if (editingId) await api(`/api/admin/jobs/${editingId}`, { method: 'PUT', body });
    else await api('/api/admin/jobs', { method: 'POST', body });
    const wasEdit = !!editingId;
    resetForm();
    setMsg($('saveMsg'), '');
    setMsg($('fetchMsg'), wasEdit ? 'Job updated.' : 'Job published! It is now at the top of the public site.', 'ok');
    loadJobs();
  } catch (err) {
    setMsg($('saveMsg'), err.message, 'err');
  }
});

// ---------- list ----------
async function loadJobs() {
  jobs = await api('/api/admin/jobs');
  $('total').textContent = `(${jobs.length})`;
  $('list').innerHTML = jobs.length ? jobs.map((j) => `
    <div class="item">
      ${j.image ? `<img src="${esc(j.image)}" alt="">` : '<img alt="">'}
      <div class="info">
        <b>${esc(j.title)}</b>
        <small>${esc(j.company)} · ${new Date(j.createdAt).toLocaleDateString()} · ${j.clicks || 0} click${j.clicks === 1 ? '' : 's'}</small>
        <small><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.url)}</a></small>
      </div>
      <div class="actions">
        <button class="btn ghost small" data-act="edit" data-id="${j.id}">Edit</button>
        <button class="btn ghost small" data-act="top" data-id="${j.id}">Move to top</button>
        <button class="btn danger small" data-act="del" data-id="${j.id}">Delete</button>
      </div>
    </div>`).join('') : '<p style="color:var(--muted)">No jobs yet. Paste a job link above to post your first one.</p>';
}

$('list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const job = jobs.find((j) => j.id === b.dataset.id);
  if (b.dataset.act === 'del') {
    if (!confirm(`Delete “${job.title}”?`)) return;
    await api(`/api/admin/jobs/${job.id}`, { method: 'DELETE' });
    loadJobs();
  } else if (b.dataset.act === 'top') {
    await api(`/api/admin/jobs/${job.id}`, { method: 'PUT', body: { bumpToTop: true } });
    loadJobs();
  } else if (b.dataset.act === 'edit') {
    editingId = job.id;
    $('url').value = job.url;
    FIELDS.forEach((f) => { $(f).value = job[f] || ''; });
    $('jobForm').classList.remove('hidden');
    $('formTitle').textContent = 'Edit job';
    $('saveBtn').textContent = 'Save changes';
    updatePreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

api('/api/me').then((m) => (m.admin ? showApp() : showLogin()));
