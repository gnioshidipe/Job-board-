const grid = document.getElementById('grid');
const q = document.getElementById('q');
const chips = document.getElementById('chips');
const count = document.getElementById('count');
let all = [];
let company = 'All';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  const units = [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  for (const [sec, name] of units) {
    const n = Math.floor(s / sec);
    if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`;
  }
}

function card(job) {
  const isNew = Date.now() - job.createdAt < 3 * 86400 * 1000;
  const initials = esc((job.company || job.host || '?').slice(0, 30));
  const thumb = job.image
    ? `<img class="cover" src="${esc(job.image)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'placeholder',textContent:${esc(JSON.stringify(job.company || ''))}}))">`
    : `<div class="placeholder">${initials}</div>`;
  const tags = [job.location, job.type, job.pay].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  return `
  <a class="job" href="/go/${esc(job.id)}" target="_blank" rel="noopener">
    <div class="thumb">${thumb}${isNew ? '<span class="badge">NEW</span>' : ''}</div>
    <div class="body">
      <div class="company">${job.icon ? `<img src="${esc(job.icon)}" alt="" onerror="this.remove()">` : ''}${esc(job.company || job.host)}</div>
      <h2>${esc(job.title)}</h2>
      ${job.description ? `<p class="desc">${esc(job.description)}</p>` : ''}
      ${tags ? `<div class="tags">${tags}</div>` : ''}
      <div class="foot"><span class="time">Posted ${timeAgo(job.createdAt)}</span><span class="apply">View job →</span></div>
    </div>
  </a>`;
}

function render() {
  const term = q.value.trim().toLowerCase();
  const list = all.filter((j) =>
    (company === 'All' || j.company === company) &&
    (!term || [j.title, j.description, j.company, j.location, j.type].join(' ').toLowerCase().includes(term)));
  count.textContent = `${list.length} job${list.length === 1 ? '' : 's'}`;
  grid.innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${all.length ? 'No jobs match your search.' : 'No jobs posted yet — check back soon.'}</div>`;
}

function renderChips() {
  const names = ['All', ...new Set(all.map((j) => j.company).filter(Boolean))];
  if (names.length < 3) { chips.innerHTML = ''; return; }
  chips.innerHTML = names.map((n) => `<button class="chip ${n === company ? 'active' : ''}" data-c="${esc(n)}">${esc(n)}</button>`).join('');
}
chips.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  company = b.dataset.c;
  renderChips();
  render();
});
q.addEventListener('input', render);

fetch('/api/config').then((r) => r.json()).then((c) => {
  document.getElementById('siteName').textContent = c.siteName;
  document.getElementById('tagline').textContent = c.tagline;
  document.title = c.siteName;
});
fetch('/api/jobs').then((r) => r.json()).then((jobs) => { all = jobs; renderChips(); render(); })
  .catch(() => { grid.innerHTML = '<div class="empty">Could not load jobs. Please refresh.</div>'; });
