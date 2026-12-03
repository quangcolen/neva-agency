// NEVA AGENCY - single-page frontend (no build step). Hash routes: #/home #/create #/jobs #/credits #/referral #/settings #/login
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const vnd = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';
const when = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '');

const state = { user: null, site: null, timers: [] };
const ICON = {
  home: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  create: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg>',
  jobs: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  credits: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h4.5a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3H15"/></svg>',
  referral: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M17 8v6M14 11h6"/></svg>',
  settings: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};
const NAV = [['home', 'Trang chủ'], ['create', 'Tạo video'], ['jobs', 'Tác vụ'], ['credits', 'Mua lượt'], ['referral', 'Giới thiệu'], ['settings', 'Cài đặt']];
const STATUS = { queued: 'Đang chờ', processing: 'Đang xử lý', done: 'Hoàn tất', failed: 'Có lỗi' };

// ---------------- API ----------------
async function api(url, opts = {}) {
  const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/auth')) { state.user = null; go('login'); }
  if (!r.ok) throw new Error(data.message || 'Có lỗi xảy ra.');
  return data;
}

function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append('file', file);
    const x = new XMLHttpRequest();
    x.open('POST', '/api/uploads');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      const d = JSON.parse(x.responseText || '{}');
      x.status < 300 ? resolve(d) : reject(new Error(d.message || 'Tải lên thất bại.'));
    };
    x.onerror = () => reject(new Error('Mất kết nối khi tải lên.'));
    x.send(fd);
  });
}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ''), 3500);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

function modal(html) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('click', (e) => e.target === bg && close());
  document.body.append(bg);
  function close() { bg.remove(); bg.onclose?.(); }
  bg.close = close;
  $$('[data-close]', bg).forEach((b) => (b.onclick = close));
  return bg;
}

async function refreshCredits() {
  try { const { user } = await api('/api/session'); state.user = user; $$('[data-credits]').forEach((e) => (e.textContent = user.credits)); } catch {}
}

// ---------------- router ----------------
function go(page) { location.hash = '#/' + page; }
function route() {
  state.timers.forEach(clearInterval);
  state.timers = [];
  const [path, query] = location.hash.replace(/^#\//, '').split('?');
  const page = path.split('/')[0] || 'home';
  const params = new URLSearchParams(query || '');
  if (!state.user && page !== 'login') return go('login' + (params.get('ref') ? `?ref=${params.get('ref')}` : ''));
  if (state.user && page === 'login') return go('home');
  if (page === 'login') return renderLogin(params);
  const view = PAGES[page] || PAGES.home;
  renderShell(page);
  view($('main'), params);
}

function renderShell(page) {
  const u = state.user;
  $('#app').innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="brand"><div class="logo">N</div>${esc(state.site.siteName)}</div>
      <nav class="nav">${NAV.map(([k, l]) => `<a href="#/${k}" class="${k === page ? 'active' : ''}">${ICON[k]}${l}</a>`).join('')}</nav>
      <div class="bottom">
        <div class="credit-box"><div class="muted small">Lượt còn lại</div><b data-credits>${u.credits}</b>
          <a class="btn sm primary block" style="margin-top:8px" href="#/credits">Mua thêm lượt</a></div>
        ${state.site.supportUrl ? `<a class="muted small" href="${esc(state.site.supportUrl)}" target="_blank" rel="noopener">Hỗ trợ</a>` : ''}
        <div class="row between small"><span class="muted">${esc(u.email)}</span><a href="#" id="logout">Thoát</a></div>
      </div>
    </aside>
    <main></main>
    <nav class="mnav">${NAV.slice(0, 5).map(([k, l]) => `<a href="#/${k}" class="${k === page ? 'active' : ''}">${ICON[k]}${l}</a>`).join('')}</nav>
  </div>`;
  $('#logout').onclick = guard(async (e) => { e.preventDefault(); await api('/api/auth/logout', { body: {} }); state.user = null; go('login'); });
}

// ---------------- login / register ----------------
function renderLogin(params) {
  let mode = 'login';
  const ref = params.get('ref') || localStorage.getItem('ref') || '';
  if (params.get('ref')) { localStorage.setItem('ref', params.get('ref')); mode = 'register'; }
  const draw = () => {
    $('#app').innerHTML = `
    <div class="auth">
      <section class="hero">
        <div class="brand"><div class="logo">N</div>${esc(state.site.siteName)}</div>
        <h1>Biến một tấm ảnh thành<br>video chuyển động.</h1>
        <p class="muted" style="max-width:460px">Ghép ảnh nhân vật với video mẫu để nhân vật nhảy, cử động theo. Hoặc tạo video từ mô tả bằng chữ, từ một ảnh, và nâng chất lượng lên 4K.</p>
        <div class="row small muted"><span class="badge done">Đăng ký tặng ${state.site.signupBonus} lượt</span><span class="badge">Thanh toán QR ngân hàng</span></div>
      </section>
      <section class="form">
        <form class="card" id="authForm">
          <h2>${mode === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản'}</h2>
          ${mode === 'register' ? '<label class="f">Tên hiển thị<input name="name" autocomplete="name"></label>' : ''}
          <label class="f">Email<input name="email" type="email" required autocomplete="email"></label>
          <label class="f">Mật khẩu<input name="password" type="password" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
          <button class="btn primary" type="submit">${mode === 'login' ? 'Đăng nhập' : 'Đăng ký'}</button>
          <p class="small muted" style="margin:0">${mode === 'login' ? 'Bạn chưa có tài khoản? <a href="#" id="sw">Đăng ký ngay</a>' : 'Đã có tài khoản? <a href="#" id="sw">Đăng nhập</a>'}</p>
          ${mode === 'register' && ref ? `<p class="small muted" style="margin:0">Mã giới thiệu: <b>${esc(ref)}</b></p>` : ''}
        </form>
      </section>
    </div>`;
    $('#sw').onclick = (e) => { e.preventDefault(); mode = mode === 'login' ? 'register' : 'login'; draw(); };
    $('#authForm').onsubmit = guard(async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      if (mode === 'register' && ref) body.ref = ref;
      const { user } = await api(`/api/auth/${mode}`, { body });
      state.user = user;
      localStorage.removeItem('ref');
      go(mode === 'register' ? 'create' : 'home');
    });
  };
  draw();
}

// ---------------- pages ----------------
const PAGES = {};

PAGES.home = async (main) => {
  main.innerHTML = `<div class="page-head"><div><h1>Xin chào, ${esc(state.user.name)}</h1><p class="muted">Tổng quan lượt, video và tác vụ của bạn.</p></div>
    <a class="btn primary" href="#/create">${ICON.create}Tạo video</a></div><div id="h"><span class="spin"></span></div>`;
  const s = await api('/api/me/stats');
  $('#h').innerHTML = `
    <div class="grid g4">
      <div class="card stat"><div class="muted small">Lượt còn lại</div><div class="v">${s.credits}</div></div>
      <div class="card stat"><div class="muted small">Video hoàn tất</div><div class="v">${s.jobs.done}</div><div class="muted small">${s.jobs.total} tác vụ từ trước tới nay</div></div>
      <div class="card stat"><div class="muted small">Đang chạy</div><div class="v">${s.jobs.running}</div></div>
      <div class="card stat"><div class="muted small">Lỗi (đã hoàn lượt)</div><div class="v">${s.jobs.failed}</div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="row between"><h2>Video gần đây</h2><a href="#/jobs" class="small">Xem tất cả</a></div>
      ${s.recent.length ? `<div class="gallery">${s.recent.map((j) => `<div><video src="${j.videoUrl}" muted loop playsinline preload="metadata" onmouseenter="this.play()" onmouseleave="this.pause()"></video><div class="small muted">${esc(j.name)}</div></div>`).join('')}</div>`
        : '<div class="empty">Chưa có video nào. <a href="#/create">Tạo video đầu tiên</a></div>'}
    </div>`;
};

// ----- create -----
const CREATE_TABS = [
  ['motion', 'Chuyển động', 'Ghép ảnh nhân vật với video mẫu để nhân vật cử động theo.'],
  ['t2v', 'Chữ → video', 'Tạo video từ mô tả bằng chữ.'],
  ['i2v', 'Ảnh → video', 'Mỗi ảnh thành một video, ảnh làm khung đầu.'],
  ['upscale', 'Nâng chất lượng', 'Phóng to video ×2 hoặc ×4, giữ nguyên tiếng.'],
];

/** A clickable / droppable file slot. Returns an object with the uploaded id. */
function fileSlot(el, accept, label, onChange) {
  const slot = { uploadId: null, busy: false };
  const isImg = accept.startsWith('image');
  const reset = () => {
    slot.uploadId = null;
    el.innerHTML = `<div>${isImg ? '🖼️' : '🎬'}<div style="font-weight:600;margin-top:6px">${label}</div><div class="small">Bấm hoặc kéo thả file</div></div>`;
    onChange?.();
  };
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
  const handle = async (file) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    el.innerHTML = `${isImg ? `<img src="${url}">` : `<video src="${url}" muted playsinline controls></video>`}<div class="small" data-p>Đang tải lên 0%</div>`;
    slot.busy = true; onChange?.();
    try {
      const r = await uploadFile(file, (p) => { const pe = $('[data-p]', el); if (pe) pe.textContent = `Đang tải lên ${Math.round(p * 100)}%`; });
      slot.uploadId = r.id;
      $('[data-p]', el)?.remove();
      const x = Object.assign(document.createElement('button'), { className: 'btn sm x', type: 'button', textContent: '✕', title: 'Bỏ file' });
      x.onclick = (e) => { e.stopPropagation(); reset(); };
      el.append(x);
    } catch (e) { toast(e.message, true); reset(); }
    slot.busy = false; onChange?.();
  };
  el.classList.add('drop');
  el.onclick = (e) => { if (e.target.tagName !== 'VIDEO' && e.target.tagName !== 'BUTTON') input.click(); };
  input.onchange = () => { handle(input.files[0]); input.value = ''; };
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('over'); handle(e.dataTransfer.files[0]); };
  reset();
  return slot;
}

PAGES.create = (main, params) => {
  let tab = params.get('tab') || 'motion';
  const kinds = state.site.kinds;
  main.innerHTML = `<div class="page-head"><div><h1>Tạo video</h1><p class="muted">Chọn loại video muốn tạo.</p></div></div>
    <div class="tabs">${CREATE_TABS.map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join('')}</div><div id="form"></div>`;
  $$('[data-tab]', main).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));

  function draw() {
    $$('[data-tab]', main).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const [, , desc] = CREATE_TABS.find((t) => t[0] === tab);
    const f = $('#form');
    const opts = { keepAudio: true, orientation: 'video', factor: 2, aspect: '9:16', count: 1 };
    let slots = [];

    const submitBar = `<div class="card row between" style="margin-top:16px">
      <div><b id="costLine"></b><div class="small muted">Video lỗi được hoàn lại lượt. Thường mất khoảng ${kinds[tab].typicalMinutes} phút.</div></div>
      <button class="btn primary" id="go">Tạo video</button></div>`;

    if (tab === 'motion') {
      f.innerHTML = `<p class="muted">${desc}</p>
        <div class="card"><div id="pairs"></div><button class="btn sm" id="addPair" type="button">+ Thêm cặp ảnh / video</button></div>
        <div class="grid g2" style="margin-top:16px">
          <div class="card"><h2>Hướng nhân vật</h2><div class="seg" id="orient"><button data-v="video" class="on">Theo video mẫu</button><button data-v="image">Theo ảnh</button></div>
            <p class="small muted" id="orientHelp">Nhân vật quay theo hướng trong video mẫu (nên dùng). Video mẫu 4–30 giây.</p></div>
          <div class="card"><h2>Âm thanh</h2><div class="seg" id="audio"><button data-v="1" class="on">Giữ tiếng video mẫu</button><button data-v="0">Tắt tiếng</button></div>
            <label class="f" style="margin-top:12px">Prompt (tuỳ chọn)<input id="prompt" placeholder="Ví dụ: ánh sáng sân khấu, nền thành phố về đêm"></label></div>
        </div>${submitBar}`;
      const addPair = () => {
        if (slots.length >= state.site.limits.maxBatch) return toast(`Tối đa ${state.site.limits.maxBatch} cặp mỗi lần.`, true);
        const row = document.createElement('div');
        row.className = 'pair';
        row.innerHTML = '<div></div><div></div><button class="btn sm danger" type="button" title="Bỏ cặp">✕</button>';
        $('#pairs').append(row);
        const pair = { img: fileSlot(row.children[0], 'image/png,image/jpeg,image/webp', 'Ảnh nhân vật', update), vid: fileSlot(row.children[1], 'video/mp4,video/quicktime,video/webm', 'Video mẫu (chuyển động)', update), row };
        row.children[2].onclick = () => { if (slots.length > 1) { row.remove(); slots = slots.filter((s) => s !== pair); update(); } };
        slots.push(pair);
        update();
      };
      $('#addPair').onclick = addPair;
      addPair();
      seg('#orient', (v) => { opts.orientation = v; $('#orientHelp').textContent = v === 'video' ? 'Nhân vật quay theo hướng trong video mẫu (nên dùng). Video mẫu 4–30 giây.' : 'Nhân vật giữ hướng như trong ảnh. Chỉ dùng 10 giây đầu của video mẫu.'; });
      seg('#audio', (v) => (opts.keepAudio = v === '1'));
    } else if (tab === 't2v') {
      f.innerHTML = `<p class="muted">${desc}</p><div class="card grid">
        <label class="f">Mô tả video<textarea id="prompt" maxlength="2000" placeholder="Ví dụ: Một cô gái mỉm cười và vẫy tay chào trong công viên, ánh nắng chiều dịu"></textarea></label>
        <div class="small muted">Viết tiếng Anh thường cho kết quả sát hơn.</div>
        <div class="row"><span>Khung hình</span><div class="seg" id="aspect"><button data-v="9:16" class="on">Dọc 9:16</button><button data-v="16:9">Ngang 16:9</button><button data-v="1:1">Vuông 1:1</button></div>
          <span style="margin-left:12px">Số video</span><select id="count" style="width:80px">${[1, 2, 3, 4].map((n) => `<option>${n}</option>`).join('')}</select></div>
        <div class="row" id="saved"></div></div>${submitBar}`;
      seg('#aspect', (v) => (opts.aspect = v));
      $('#count').onchange = (e) => { opts.count = Number(e.target.value); update(); };
      $('#prompt').oninput = update;
      savedPrompts();
    } else if (tab === 'i2v') {
      f.innerHTML = `<p class="muted">${desc}</p><div class="card"><div class="grid g3" id="imgs"></div>
        <button class="btn sm" id="addImg" type="button" style="margin-top:12px">+ Thêm ảnh</button>
        <label class="f" style="margin-top:14px">Mô tả chuyển động (dùng chung cho mọi ảnh)<textarea id="prompt" placeholder="Ví dụ: Nhân vật mỉm cười và vẫy tay chào, ánh sáng ban ngày dịu"></textarea></label></div>${submitBar}`;
      const addImg = () => {
        if (slots.length >= state.site.limits.maxBatch) return toast(`Tối đa ${state.site.limits.maxBatch} ảnh mỗi lần.`, true);
        const d = document.createElement('div');
        $('#imgs').append(d);
        slots.push({ img: fileSlot(d, 'image/png,image/jpeg,image/webp', `Ảnh ${slots.length + 1}`, update) });
        update();
      };
      $('#addImg').onclick = addImg;
      addImg();
    } else {
      f.innerHTML = `<p class="muted">${desc}</p><div class="grid g2"><div class="card"><div id="vslot"></div></div>
        <div class="card"><h2>Mức phóng to</h2><div class="seg" id="factor"><button data-v="2" class="on">×2</button><button data-v="4">×4</button></div>
        <p class="small muted">×4: video 720p ra khoảng 4K. File rất nặng, xử lý lâu hơn. Giữ nguyên tiếng.</p>
        <p class="small muted">Video đã tạo xong có thể nâng thẳng ở trang <a href="#/jobs">Tác vụ</a>.</p></div></div>${submitBar}`;
      slots.push({ vid: fileSlot($('#vslot'), 'video/mp4,video/quicktime,video/webm', 'Video cần nâng chất lượng', update) });
      seg('#factor', (v) => (opts.factor = Number(v)));
    }

    function seg(sel, cb) {
      $$(`${sel} button`).forEach((b) => (b.onclick = () => { $$(`${sel} button`).forEach((x) => x.classList.toggle('on', x === b)); cb(b.dataset.v); }));
    }
    async function savedPrompts() {
      const { prompts } = await api('/api/prompts');
      const box = $('#saved');
      if (!box) return;
      box.innerHTML = `<button class="btn sm" id="savePrompt" type="button">Lưu prompt</button>` +
        prompts.slice(0, 6).map((p) => `<button class="btn sm" data-p="${p.id}" title="${esc(p.text)}">${esc(p.text.slice(0, 28))}${p.text.length > 28 ? '…' : ''}</button>`).join('');
      $('#savePrompt').onclick = guard(async () => { const text = $('#prompt').value.trim(); if (!text) return toast('Gõ prompt rồi bấm lưu.', true); await api('/api/prompts', { body: { text } }); toast('Đã lưu prompt.'); savedPrompts(); });
      $$('[data-p]', box).forEach((b) => (b.onclick = () => { $('#prompt').value = prompts.find((p) => p.id == b.dataset.p).text; update(); }));
    }

    function items() {
      if (tab === 'motion') return slots.filter((s) => s.img.uploadId && s.vid.uploadId).map((s) => ({ imageId: s.img.uploadId, videoId: s.vid.uploadId }));
      if (tab === 'i2v') return slots.filter((s) => s.img.uploadId).map((s) => ({ imageId: s.img.uploadId }));
      if (tab === 'upscale') return slots.filter((s) => s.vid.uploadId).map((s) => ({ videoId: s.vid.uploadId }));
      return ($('#prompt')?.value.trim() ? Array.from({ length: opts.count }, () => ({})) : []);
    }
    function update() {
      const n = items().length;
      const cost = n * kinds[tab].cost;
      const busy = slots.some((s) => s.img?.busy || s.vid?.busy);
      const line = $('#costLine');
      if (!line) return;
      line.textContent = n ? `${n} video · ${cost} lượt (đang có ${state.user.credits})` : 'Chưa đủ dữ liệu để tạo video';
      const go = $('#go');
      go.disabled = !n || busy;
      go.textContent = cost > state.user.credits ? `Thiếu ${cost - state.user.credits} lượt · Mua thêm` : n > 1 ? `Tạo ${n} video` : 'Tạo video';
    }
    $('#go').onclick = guard(async () => {
      const its = items();
      const cost = its.length * kinds[tab].cost;
      if (cost > state.user.credits) return go('credits');
      $('#go').disabled = true;
      $('#go').innerHTML = '<span class="spin"></span> Đang tạo…';
      try {
        const r = await api('/api/jobs', { body: { kind: tab, prompt: $('#prompt')?.value || '', options: opts, items: its } });
        state.user.credits = r.credits;
        toast(`Đã tạo ${r.jobs.length} tác vụ.`);
        go('jobs');
      } finally { update(); }
    });
    update();
  }
  draw();
};

// ----- jobs -----
PAGES.jobs = (main) => {
  const filter = { status: '', kind: '', range: '', page: 1 };
  main.innerHTML = `<div class="page-head"><div><h1>Tác vụ</h1><p class="muted">Theo dõi trạng thái và tải video về.</p></div>
    <div class="row"><select id="fs" style="width:auto"><option value="">Tất cả</option><option value="running">Đang xử lý</option><option value="done">Hoàn tất</option><option value="failed">Có lỗi</option></select>
    <select id="fk" style="width:auto"><option value="">Mọi loại</option>${CREATE_TABS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    <select id="fr" style="width:auto"><option value="">Tất cả thời gian</option><option value="today">Hôm nay</option><option value="7d">7 ngày qua</option><option value="30d">30 ngày qua</option></select></div></div>
    <div class="card" id="list"><span class="spin"></span></div>`;
  [['#fs', 'status'], ['#fk', 'kind'], ['#fr', 'range']].forEach(([s, k]) => ($(s).onchange = (e) => { filter[k] = e.target.value; filter.page = 1; load(); }));

  async function load() {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    const r = await api('/api/jobs?' + q);
    const list = $('#list');
    if (!list) return;
    if (!r.jobs.length) { list.innerHTML = '<div class="empty">Tạo video để xem trạng thái tại đây. <a href="#/create">Tạo video</a></div>'; return; }
    const kindLabel = Object.fromEntries(CREATE_TABS.map(([k, l]) => [k, l]));
    list.innerHTML = `<table><thead><tr><th></th><th>Tác vụ</th><th class="hide-m">Loại</th><th>Trạng thái</th><th class="hide-m">Thời gian</th><th></th></tr></thead><tbody>
      ${r.jobs.map((j) => `<tr data-id="${j.id}">
        <td>${j.hasVideo ? `<video class="thumb" src="${j.videoUrl}#t=0.5" muted preload="metadata"></video>` : j.imageUrl ? `<img class="thumb" src="${j.imageUrl}">` : '<div class="thumb"></div>'}</td>
        <td><b>${esc(j.name)}</b>${j.prompt ? `<div class="small muted">${esc(j.prompt.slice(0, 80))}</div>` : ''}${j.error ? `<div class="small" style="color:var(--danger)">${esc(j.error)}${j.refunded ? ' · đã hoàn lượt' : ''}</div>` : ''}</td>
        <td class="hide-m">${kindLabel[j.kind]}</td>
        <td><span class="badge ${j.status}">${j.status === 'processing' ? '<span class="spin" style="width:10px;height:10px"></span> ' : ''}${STATUS[j.status]}</span></td>
        <td class="hide-m small muted">${when(j.createdAt)}</td>
        <td><div class="row" style="justify-content:flex-end">
          ${j.hasVideo ? `<button class="btn sm" data-a="play">Xem</button><a class="btn sm" href="/api/jobs/${j.id}/download">Tải</a>${j.kind !== 'upscale' ? '<button class="btn sm" data-a="up">Nâng ×2</button>' : ''}` : ''}
          ${j.canRetry ? '<button class="btn sm" data-a="retry">Tạo lại</button>' : ''}
          <button class="btn sm" data-a="hide" title="Ẩn khỏi danh sách">✕</button></div></td></tr>`).join('')}
      </tbody></table>
      <div class="row between" style="margin-top:12px"><span class="small muted">${r.total} tác vụ</span><div class="row">
        <button class="btn sm" id="prev" ${r.page <= 1 ? 'disabled' : ''}>Trang trước</button><span class="small">${r.page}/${r.pages}</span><button class="btn sm" id="next" ${r.page >= r.pages ? 'disabled' : ''}>Trang sau</button></div></div>`;
    $('#prev').onclick = () => { filter.page--; load(); };
    $('#next').onclick = () => { filter.page++; load(); };
    $$('[data-a]', list).forEach((b) => (b.onclick = guard(async () => {
      const j = r.jobs.find((x) => x.id === b.closest('tr').dataset.id);
      const a = b.dataset.a;
      if (a === 'play') modal(`<video src="${j.videoUrl}" controls autoplay playsinline style="width:100%;border-radius:12px;max-height:70vh;background:#000"></video><div class="row between" style="margin-top:12px"><b>${esc(j.name)}</b><a class="btn sm primary" href="/api/jobs/${j.id}/download">Tải video</a></div>`);
      if (a === 'retry') { await api(`/api/jobs/${j.id}/retry`, { body: {} }); toast('Đã gửi lại tác vụ.'); refreshCredits(); }
      if (a === 'hide') { if (!confirm('Ẩn tác vụ khỏi danh sách?')) return; await api(`/api/jobs/${j.id}/hide`, { body: {} }); }
      if (a === 'up') { if (!confirm(`Nâng chất lượng ×2 tốn ${state.site.kinds.upscale.cost} lượt. Tiếp tục?`)) return; await api('/api/jobs', { body: { kind: 'upscale', options: { factor: 2 }, items: [{ sourceJobId: j.id, name: `${j.name} · nâng chất lượng` }] } }); toast('Đã tạo tác vụ nâng chất lượng.'); refreshCredits(); }
      load();
    })));
    // Keep refreshing while something is running.
    if (r.jobs.some((j) => j.status === 'queued' || j.status === 'processing') && !state.timers.length) {
      state.timers.push(setInterval(() => load().catch(() => {}), 4000));
    } else if (!r.jobs.some((j) => j.status === 'queued' || j.status === 'processing')) {
      state.timers.forEach(clearInterval); state.timers = []; refreshCredits();
    }
  }
  load().catch((e) => toast(e.message, true));
};

// ----- credits -----
const REASON = { signup_bonus: 'Quà đăng ký', create_jobs: 'Tạo video', refund: 'Hoàn lượt (video lỗi)', retry: 'Tạo lại', purchase: 'Mua lượt', redeem: 'Nhập mã', referral_convert: 'Hoa hồng giới thiệu' };
PAGES.credits = async (main) => {
  main.innerHTML = `<div class="page-head"><div><h1>Mua lượt</h1><p class="muted">Mỗi lượt tạo 1 video. Thanh toán bằng chuyển khoản QR, lượt được cộng tự động.</p></div>
    <div class="credit-box"><span class="muted small">Đang có</span> <b data-credits>${state.user.credits}</b> <span class="muted small">lượt</span></div></div><div id="c"><span class="spin"></span></div>`;
  const d = await api('/api/credits');
  $('#c').innerHTML = `
    <div class="grid g3">${d.packages.map((p) => `<div class="card pkg">${p.tag ? `<span class="badge tag">${esc(p.tag)}</span>` : ''}
      <div class="muted">${p.credits} lượt</div><div class="price">${vnd(p.price)}</div><div class="small muted">${vnd(Math.round(p.price / p.credits))} / video</div>
      <button class="btn primary block" style="margin-top:14px" data-pkg="${p.id}">Mua gói này</button></div>`).join('')}</div>
    <div class="grid g2" style="margin-top:16px">
      <form class="card" id="redeem"><h2>Nhập mã kích hoạt</h2><div class="row"><input name="code" placeholder="Mã lượt" required style="flex:1"><button class="btn">Kích hoạt</button></div></form>
      <div class="card"><h2>Lịch sử lượt</h2>${d.history.length ? `<table>${d.history.slice(0, 8).map((h) => `<tr><td>${REASON[h.reason] || h.reason}</td><td style="color:${h.amount > 0 ? 'var(--accent)' : 'var(--muted)'}">${h.amount > 0 ? '+' : ''}${h.amount}</td><td class="small muted">${when(h.createdAt)}</td></tr>`).join('')}</table>` : '<div class="muted">Chưa có.</div>'}</div>
    </div>`;
  $$('[data-pkg]').forEach((b) => (b.onclick = guard(async () => { const { order } = await api('/api/orders', { body: { packageId: b.dataset.pkg } }); payModal(order); })));
  $('#redeem').onsubmit = guard(async (e) => {
    e.preventDefault();
    const r = await api('/api/credits/redeem', { body: { code: e.target.code.value } });
    toast(`Đã cộng ${r.added} lượt.`);
    await refreshCredits();
    PAGES.credits(main);
  });
};

function payModal(order) {
  const m = modal(`<h2>Quét mã QR để thanh toán</h2>
    <img class="qr" src="${esc(order.qrImageUrl)}" alt="Mã QR chuyển ${vnd(order.amount)} với nội dung ${esc(order.code)}">
    <table class="small"><tr><td class="muted">Số tiền</td><td><b>${vnd(order.amount)}</b></td></tr>
      <tr><td class="muted">Nội dung</td><td><b>${esc(order.code)}</b> <button class="btn sm" id="cp">Sao chép</button></td></tr>
      <tr><td class="muted">Tài khoản</td><td>${esc(order.bank.account)} · ${esc(order.bank.accountName)}</td></tr></table>
    <p class="small muted">Giữ đúng nội dung chuyển khoản. Lượt được cộng tự động sau khi ngân hàng báo có (thường dưới 1 phút). Mã hết hạn sau ${order.expiresInMinutes} phút.</p>
    <div class="row between"><span id="pst" class="small"><span class="spin"></span> Đang chờ thanh toán…</span><button class="btn" data-close>Đóng</button></div>`);
  $('#cp', m).onclick = () => navigator.clipboard?.writeText(order.code).then(() => toast('Đã sao chép.'));
  const t = setInterval(async () => {
    try {
      const r = await api(`/api/orders/${order.id}`);
      if (r.order.status === 'paid') {
        clearInterval(t);
        state.user.credits = r.credits;
        $('#pst', m).innerHTML = '<b style="color:var(--accent)">Đã thanh toán! Lượt đã được cộng.</b>';
        $$('[data-credits]').forEach((e) => (e.textContent = r.credits));
        toast(`Đã cộng ${r.order.credits} lượt.`);
      } else if (r.order.status === 'expired') { clearInterval(t); $('#pst', m).textContent = 'Mã QR đã hết hạn.'; }
    } catch {}
  }, 3000);
  m.onclose = () => clearInterval(t);
}

// ----- referral -----
PAGES.referral = async (main) => {
  main.innerHTML = '<div class="page-head"><div><h1>Giới thiệu bạn bè</h1><p class="muted">Chia sẻ link của bạn, nhận hoa hồng mỗi lần bạn bè mua lượt.</p></div></div><div id="r"><span class="spin"></span></div>';
  const r = await api('/api/referral');
  $('#r').innerHTML = `<div class="card"><h2>Link giới thiệu</h2><div class="row"><input readonly value="${esc(r.link)}" style="flex:1" id="lnk"><button class="btn primary" id="cp">Sao chép link</button></div>
      <p class="small muted">Bạn nhận ${Math.round(r.rate * 100)}% số lượt mỗi khi người được giới thiệu mua lượt.</p></div>
    <div class="grid g3" style="margin-top:16px">
      <div class="card stat"><div class="muted small">Đã mời</div><div class="v">${r.invited}</div></div>
      <div class="card stat"><div class="muted small">Hoa hồng (lượt)</div><div class="v">${r.commission}</div></div>
      <div class="card"><div class="muted small">Chuyển hoa hồng sang số dư để tạo video.</div><button class="btn block" style="margin-top:10px" id="conv" ${r.commission ? '' : 'disabled'}>Chuyển sang số dư</button></div>
    </div>`;
  $('#cp').onclick = () => navigator.clipboard?.writeText(r.link).then(() => toast('Đã sao chép link.'));
  $('#conv').onclick = guard(async () => { const x = await api('/api/referral/convert', { body: {} }); toast(`Đã chuyển ${x.converted} lượt sang số dư.`); await refreshCredits(); PAGES.referral(main); });
};

// ----- settings (+ admin) -----
PAGES.settings = async (main) => {
  const u = state.user;
  main.innerHTML = `<div class="page-head"><div><h1>Cài đặt</h1></div></div>
    <div class="card"><h2>Tài khoản</h2><p>${esc(u.name)} · <span class="muted">${esc(u.email)}</span></p></div><div id="adm"></div>`;
  if (!u.isAdmin) return;
  const o = await api('/api/admin/overview');
  $('#adm').innerHTML = `<h2 style="margin-top:24px">Quản trị</h2>
    <div class="grid g3"><div class="card stat"><div class="muted small">Người dùng</div><div class="v">${o.users}</div></div>
      <div class="card stat"><div class="muted small">Doanh thu</div><div class="v">${vnd(o.revenue)}</div></div>
      <div class="card stat"><div class="muted small">Tác vụ</div><div class="v">${o.jobs.reduce((a, j) => a + j.n, 0)}</div><div class="small muted">${o.jobs.map((j) => `${STATUS[j.status]}: ${j.n}`).join(' · ')}</div></div></div>
    <form class="card" id="gen" style="margin-top:16px"><h2>Tạo mã lượt</h2><div class="row"><label class="f">Số lượt/mã<input name="credits" type="number" value="5" min="1"></label><label class="f">Số mã<input name="count" type="number" value="5" min="1" max="200"></label><button class="btn primary" style="align-self:end">Tạo mã</button></div><pre id="codes" class="small"></pre></form>
    <div class="card" style="margin-top:16px"><h2>Đơn hàng gần đây</h2><table>${o.recentOrders.map((x) => `<tr><td>${esc(x.email)}</td><td>${esc(x.code)}</td><td>${vnd(x.amount)}</td><td><span class="badge ${x.status === 'paid' ? 'done' : ''}">${x.status}</span></td><td>${x.status === 'pending' ? `<button class="btn sm" data-ok="${x.id}">Xác nhận đã nhận tiền</button>` : ''}</td></tr>`).join('') || '<tr><td class="muted">Chưa có đơn.</td></tr>'}</table></div>`;
  $('#gen').onsubmit = guard(async (e) => { e.preventDefault(); const r = await api('/api/admin/codes', { body: Object.fromEntries(new FormData(e.target)) }); $('#codes').textContent = r.codes.join('\n'); });
  $$('[data-ok]').forEach((b) => (b.onclick = guard(async () => { await api(`/api/admin/orders/${b.dataset.ok}/confirm`, { body: {} }); toast('Đã xác nhận.'); PAGES.settings(main); })));
};

// ---------------- boot ----------------
(async function boot() {
  state.site = await api('/api/site-info');
  document.title = state.site.siteName;
  try { state.user = (await api('/api/session')).user; } catch {}
  window.addEventListener('hashchange', route);
  route();
})();
