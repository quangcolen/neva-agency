import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { db, paths, tx, changeCredits } from './db.js';
import { startWorker, verifyUploadSig } from './worker.js';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// ---------- helpers ----------
const id = () => crypto.randomUUID();
const shortCode = (n = 8) => crypto.randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, n).toUpperCase();

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, credits: u.credits, isAdmin: !!u.is_admin, referralCode: u.referral_code, commission: u.commission };
}

function setSession(res, user) {
  const token = jwt.sign({ uid: user.id }, config.jwtSecret, { expiresIn: '30d' });
  res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https'), maxAge: 30 * 86400e3 });
}

function auth(req, _res, next) {
  try {
    const { uid } = jwt.verify(req.cookies.sid || '', config.jwtSecret);
    req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  } catch { /* not logged in */ }
  if (!req.user) return next(new HttpError(401, 'Phiên đăng nhập đã hết hạn.', 'UNAUTHENTICATED'));
  next();
}
const admin = (req, _res, next) => (req.user?.is_admin ? next() : next(new HttpError(403, 'Chỉ quản trị viên.')));

function jobView(j) {
  return {
    id: j.id, kind: j.kind, status: j.status, name: j.name, prompt: j.prompt,
    options: JSON.parse(j.options || '{}'), error: j.error, cost: j.cost, refunded: !!j.refunded,
    hasVideo: !!j.output_file, videoUrl: j.output_file ? `/files/o/${j.output_file}` : null,
    imageUrl: j.image_upload ? `/api/uploads/${j.image_upload}` : null,
    sourceVideoUrl: j.video_upload ? `/api/uploads/${j.video_upload}` : null,
    canRetry: j.status === 'failed', createdAt: j.created_at, updatedAt: j.updated_at,
  };
}

// ---------- public ----------
app.get('/api/site-info', (_req, res) => {
  res.json({
    siteName: config.siteName, supportUrl: config.supportUrl, communityUrl: config.communityUrl,
    signupBonus: config.signupBonus,
    kinds: Object.fromEntries(Object.entries(config.kinds).map(([k, v]) => [k, v])),
    packages: config.packages, limits: { maxImageMB: config.maxImageMB, maxVideoMB: config.maxVideoMB, maxBatch: config.maxBatch },
  });
});

// ---------- auth ----------
app.post('/api/auth/register', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const name = String(req.body.name || '').trim().slice(0, 60) || email.split('@')[0];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Email không hợp lệ.');
  if (password.length < 6) throw new HttpError(400, 'Mật khẩu tối thiểu 6 ký tự.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Email đã được đăng ký.');
  const ref = req.body.ref ? db.prepare('SELECT id FROM users WHERE referral_code = ?').get(String(req.body.ref).toUpperCase()) : null;
  const hash = await bcrypt.hash(password, 10);
  const user = tx(() => {
    const isAdmin = email === config.adminEmail ? 1 : 0;
    const r = db.prepare('INSERT INTO users (email, name, password_hash, referral_code, referred_by, is_admin) VALUES (?, ?, ?, ?, ?, ?)')
      .run(email, name, hash, shortCode(7), ref?.id ?? null, isAdmin);
    if (config.signupBonus > 0) changeCredits(r.lastInsertRowid, config.signupBonus, 'signup_bonus');
    return db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  });
  setSession(res, user);
  res.json({ user: publicUser(user) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.password_hash))) {
    throw new HttpError(401, 'Sai email hoặc mật khẩu.');
  }
  setSession(res, user);
  res.json({ user: publicUser(user) });
}));

app.post('/api/auth/logout', (_req, res) => { res.clearCookie('sid'); res.json({ ok: true }); });
app.get('/api/session', auth, (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- stats ----------
app.get('/api/me/stats', auth, (req, res) => {
  const s = db.prepare(`SELECT COUNT(*) total,
      SUM(status = 'done') done, SUM(status IN ('queued','processing')) running, SUM(status = 'failed') failed
    FROM jobs WHERE user_id = ?`).get(req.user.id);
  const recent = db.prepare('SELECT * FROM jobs WHERE user_id = ? AND hidden = 0 AND status = \'done\' ORDER BY created_at DESC LIMIT 6').all(req.user.id);
  res.json({ credits: req.user.credits, jobs: { total: s.total, done: s.done || 0, running: s.running || 0, failed: s.failed || 0 }, recent: recent.map(jobView) });
});

// ---------- uploads ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: paths.uploads,
    filename: (_req, file, cb) => cb(null, id() + (path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '')),
  }),
  limits: { fileSize: config.maxVideoMB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/octet-stream') {
      const byExt = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
      file.mimetype = byExt[path.extname(file.originalname).toLowerCase()] || file.mimetype;
    }
    const ok = /^image\/(png|jpeg|webp)$/.test(file.mimetype) || /^video\/(mp4|quicktime|webm)$/.test(file.mimetype);
    cb(ok ? null : new HttpError(400, 'Chỉ nhận ảnh PNG/JPEG/WebP hoặc video MP4/MOV/WebM.'), ok);
  },
});

app.post('/api/uploads', auth, upload.single('file'), (req, res) => {
  const f = req.file;
  if (!f) throw new HttpError(400, 'Thiếu file.');
  const kind = f.mimetype.startsWith('image/') ? 'image' : 'video';
  if (kind === 'image' && f.size > config.maxImageMB * 1024 * 1024) {
    fs.unlinkSync(f.path);
    throw new HttpError(400, `Ảnh tối đa ${config.maxImageMB} MB.`);
  }
  const uid = path.parse(f.filename).name;
  db.prepare('INSERT INTO uploads (id, user_id, kind, filename, mime, size) VALUES (?, ?, ?, ?, ?, ?)')
    .run(uid, req.user.id, kind, f.filename, f.mimetype, f.size);
  res.json({ id: uid, kind, url: `/api/uploads/${uid}` });
});

app.get('/api/uploads/:id', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM uploads WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!u) throw new HttpError(404, 'Không tìm thấy file.');
  res.type(u.mime).sendFile(path.join(paths.uploads, u.filename));
});

// Signed link used by the AI provider to fetch inputs.
app.get('/files/u/:id', (req, res) => {
  if (!verifyUploadSig(req.params.id, req.query.exp, req.query.sig)) return res.status(403).end();
  const u = db.prepare('SELECT * FROM uploads WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).end();
  res.type(u.mime).sendFile(path.join(paths.uploads, u.filename));
});
// Results: file names are random UUIDs.
app.use('/files/o', express.static(paths.outputs, { fallthrough: false, maxAge: '7d' }));

// ---------- jobs ----------
function ownUpload(userId, uploadId, kind) {
  if (!uploadId) return null;
  const u = db.prepare('SELECT * FROM uploads WHERE id = ? AND user_id = ?').get(uploadId, userId);
  if (!u || u.kind !== kind) throw new HttpError(400, kind === 'image' ? 'Ảnh không hợp lệ.' : 'Video không hợp lệ.');
  return u.id;
}

/**
 * POST /api/jobs  { kind, prompt?, options?, items: [{ imageId?, videoId?, sourceJobId?, prompt?, name? }] }
 * One job per item; each costs config.kinds[kind].cost credits, charged up front and refunded on failure.
 */
app.post('/api/jobs', auth, (req, res) => {
  const { kind, prompt = '', options = {} } = req.body;
  const k = config.kinds[kind];
  if (!k) throw new HttpError(400, 'Loại video không hợp lệ.');
  const items = Array.isArray(req.body.items) && req.body.items.length ? req.body.items : [{}];
  if (items.length > config.maxBatch) throw new HttpError(400, `Tối đa ${config.maxBatch} video mỗi lần.`);

  const prepared = items.map((it, i) => {
    const p = String(it.prompt || prompt || '').slice(0, 2000);
    const imageId = ownUpload(req.user.id, it.imageId, 'image');
    const videoId = ownUpload(req.user.id, it.videoId, 'video');
    let sourceJob = null;
    if (it.sourceJobId) {
      const s = db.prepare("SELECT id FROM jobs WHERE id = ? AND user_id = ? AND status = 'done'").get(it.sourceJobId, req.user.id);
      if (!s) throw new HttpError(400, 'Video gốc không hợp lệ.');
      sourceJob = s.id;
    }
    if (kind === 'motion' && (!imageId || !videoId)) throw new HttpError(400, `Cặp ${i + 1}: cần đủ một ảnh và một video mẫu.`);
    if (kind === 'i2v' && !imageId) throw new HttpError(400, 'Thêm ảnh để tạo video.');
    if (kind === 't2v' && !p.trim()) throw new HttpError(400, 'Nhập mô tả để tạo video.');
    if (kind === 'upscale' && !videoId && !sourceJob) throw new HttpError(400, 'Thêm video để nâng chất lượng.');
    return { p, imageId, videoId, sourceJob, name: String(it.name || '').slice(0, 100) || `${k.label} #${i + 1}` };
  });

  const created = tx(() => {
    changeCredits(req.user.id, -k.cost * prepared.length, 'create_jobs');
    return prepared.map((it) => {
      const jid = id();
      db.prepare(`INSERT INTO jobs (id, user_id, kind, name, prompt, options, image_upload, video_upload, source_job, cost)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(jid, req.user.id, kind, it.name, it.p, JSON.stringify(options), it.imageId, it.videoId, it.sourceJob, k.cost);
      return jobView(db.prepare('SELECT * FROM jobs WHERE id = ?').get(jid));
    });
  });
  res.json({ jobs: created, credits: db.prepare('SELECT credits FROM users WHERE id = ?').get(req.user.id).credits });
});

app.get('/api/jobs', auth, (req, res) => {
  const where = ['user_id = ?', 'hidden = 0'];
  const args = [req.user.id];
  if (req.query.status === 'running') where.push("status IN ('queued','processing')");
  else if (['done', 'failed'].includes(req.query.status)) { where.push('status = ?'); args.push(req.query.status); }
  if (config.kinds[req.query.kind]) { where.push('kind = ?'); args.push(req.query.kind); }
  const days = { today: 1, '7d': 7, '30d': 30 }[req.query.range];
  if (days) { where.push('created_at >= datetime(\'now\', ?)'); args.push(`-${days} days`); }
  const page = Math.max(1, Number(req.query.page) || 1);
  const size = 20;
  const total = db.prepare(`SELECT COUNT(*) n FROM jobs WHERE ${where.join(' AND ')}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM jobs WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
  res.json({ jobs: rows.map(jobView), page, pages: Math.max(1, Math.ceil(total / size)), total });
});

const myJob = (req) => {
  const j = db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!j) throw new HttpError(404, 'Không tìm thấy tác vụ.');
  return j;
};
app.get('/api/jobs/:id', auth, (req, res) => res.json({ job: jobView(myJob(req)) }));

app.post('/api/jobs/:id/retry', auth, (req, res) => {
  const j = myJob(req);
  if (j.status !== 'failed') throw new HttpError(400, 'Chỉ tạo lại được tác vụ lỗi.');
  tx(() => {
    changeCredits(req.user.id, -j.cost, 'retry', j.id);
    db.prepare("UPDATE jobs SET status = 'queued', error = NULL, provider_ref = NULL, refunded = 0, updated_at = datetime('now') WHERE id = ?").run(j.id);
  });
  res.json({ job: jobView(myJob(req)) });
});

app.post('/api/jobs/:id/hide', auth, (req, res) => {
  myJob(req);
  db.prepare('UPDATE jobs SET hidden = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/jobs/:id/download', auth, (req, res) => {
  const j = myJob(req);
  if (!j.output_file) throw new HttpError(404, 'Video chưa sẵn sàng.');
  res.download(path.join(paths.outputs, j.output_file), `${(j.name || j.id).replace(/[^\w.-]+/g, '_')}.mp4`);
});

// ---------- saved prompts ----------
app.get('/api/prompts', auth, (req, res) => res.json({ prompts: db.prepare('SELECT id, text FROM prompts WHERE user_id = ? ORDER BY id DESC').all(req.user.id) }));
app.post('/api/prompts', auth, (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text) throw new HttpError(400, 'Prompt trống.');
  const r = db.prepare('INSERT INTO prompts (user_id, text) VALUES (?, ?)').run(req.user.id, text);
  res.json({ id: Number(r.lastInsertRowid), text });
});
app.delete('/api/prompts/:id', auth, (req, res) => {
  db.prepare('DELETE FROM prompts WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------- credits & payments ----------
app.get('/api/credits', auth, (req, res) => {
  res.json({
    credits: req.user.credits,
    packages: config.packages,
    history: db.prepare('SELECT amount, reason, ref, created_at createdAt FROM credit_tx WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id),
    orders: db.prepare('SELECT id, package_id packageId, credits, amount_vnd amount, code, status, created_at createdAt, paid_at paidAt FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(req.user.id),
  });
});

app.post('/api/credits/redeem', auth, (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const added = tx(() => {
    const c = db.prepare('SELECT * FROM redeem_codes WHERE code = ?').get(code);
    if (!c || c.used_by) throw new HttpError(400, 'Mã không hợp lệ hoặc đã được dùng.');
    db.prepare("UPDATE redeem_codes SET used_by = ?, used_at = datetime('now') WHERE code = ?").run(req.user.id, code);
    changeCredits(req.user.id, c.credits, 'redeem', code);
    return c.credits;
  });
  res.json({ added, credits: req.user.credits + added });
});

function qrUrl(order) {
  const b = config.bank;
  const q = new URLSearchParams({ amount: String(order.amount_vnd), addInfo: order.code, accountName: b.accountName });
  return `https://img.vietqr.io/image/${b.bin}-${b.account}-compact2.png?${q}`;
}
function orderView(o) {
  return { id: o.id, credits: o.credits, amount: o.amount_vnd, code: o.code, status: o.status, createdAt: o.created_at, paidAt: o.paid_at,
    qrImageUrl: qrUrl(o), bank: { account: config.bank.account, accountName: config.bank.accountName }, expiresInMinutes: config.orderTtlMinutes };
}

app.post('/api/orders', auth, (req, res) => {
  const pkg = config.packages.find((p) => p.id === req.body.packageId);
  if (!pkg) throw new HttpError(400, 'Gói không hợp lệ.');
  const oid = id();
  const code = `NV${shortCode(8)}`;
  db.prepare('INSERT INTO orders (id, user_id, package_id, credits, amount_vnd, code) VALUES (?, ?, ?, ?, ?, ?)')
    .run(oid, req.user.id, pkg.id, pkg.credits, pkg.price, code);
  res.json({ order: orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(oid)) });
});

app.get('/api/orders/:id', auth, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o) throw new HttpError(404, 'Không tìm thấy đơn.');
  res.json({ order: orderView(o), credits: db.prepare('SELECT credits FROM users WHERE id = ?').get(req.user.id).credits });
});

/** Mark an order paid, add credits and pay the referrer's commission. Idempotent. */
function markPaid(order) {
  return tx(() => {
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    if (fresh.status === 'paid') return false;
    db.prepare("UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE id = ?").run(order.id);
    changeCredits(fresh.user_id, fresh.credits, 'purchase', fresh.id);
    const buyer = db.prepare('SELECT referred_by FROM users WHERE id = ?').get(fresh.user_id);
    const bonus = Math.floor(fresh.credits * config.referralRate);
    if (buyer.referred_by && bonus > 0) db.prepare('UPDATE users SET commission = commission + ? WHERE id = ?').run(bonus, buyer.referred_by);
    return true;
  });
}

/**
 * Bank webhook (SePay format: { content, transferAmount, transferType }; Casso-like bodies also work if mapped).
 * Header: Authorization: Apikey <PAYMENT_WEBHOOK_KEY>
 */
app.post('/api/payments/webhook', (req, res) => {
  const key = String(req.headers.authorization || '').replace(/^(Apikey|Bearer)\s+/i, '');
  if (key !== config.paymentWebhookKey) return res.status(401).json({ success: false });
  const content = String(req.body.content || req.body.description || '').toUpperCase();
  const amount = Number(req.body.transferAmount ?? req.body.amount ?? 0);
  if (req.body.transferType && req.body.transferType !== 'in') return res.json({ success: true, ignored: true });
  const m = content.match(/NV[A-Z0-9]{8}/);
  const order = m && db.prepare("SELECT * FROM orders WHERE code = ? AND status != 'paid'").get(m[0]);
  if (!order) return res.json({ success: true, matched: false });
  if (amount < order.amount_vnd) return res.json({ success: true, matched: true, paid: false, reason: 'amount_too_low' });
  markPaid(order);
  res.json({ success: true, matched: true, paid: true });
});

// ---------- referral ----------
app.get('/api/referral', auth, (req, res) => {
  const invited = db.prepare('SELECT COUNT(*) n FROM users WHERE referred_by = ?').get(req.user.id).n;
  res.json({ code: req.user.referral_code, link: `${config.baseUrl}/#/login?ref=${req.user.referral_code}`, invited, commission: req.user.commission, rate: config.referralRate });
});
app.post('/api/referral/convert', auth, (req, res) => {
  const amount = tx(() => {
    const u = db.prepare('SELECT commission FROM users WHERE id = ?').get(req.user.id);
    if (u.commission <= 0) throw new HttpError(400, 'Chưa có hoa hồng để chuyển.');
    db.prepare('UPDATE users SET commission = 0 WHERE id = ?').run(req.user.id);
    changeCredits(req.user.id, u.commission, 'referral_convert');
    return u.commission;
  });
  res.json({ converted: amount });
});

// ---------- admin ----------
app.get('/api/admin/overview', auth, admin, (_req, res) => {
  res.json({
    users: db.prepare('SELECT COUNT(*) n FROM users').get().n,
    revenue: db.prepare("SELECT COALESCE(SUM(amount_vnd),0) n FROM orders WHERE status = 'paid'").get().n,
    jobs: db.prepare('SELECT status, COUNT(*) n FROM jobs GROUP BY status').all(),
    recentOrders: db.prepare('SELECT o.id, o.code, o.amount_vnd amount, o.credits, o.status, o.created_at createdAt, u.email FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 20').all(),
  });
});
app.post('/api/admin/codes', auth, admin, (req, res) => {
  const credits = Math.max(1, Number(req.body.credits) || 1);
  const count = Math.min(200, Math.max(1, Number(req.body.count) || 1));
  const codes = tx(() => Array.from({ length: count }, () => {
    const c = shortCode(10);
    db.prepare('INSERT INTO redeem_codes (code, credits) VALUES (?, ?)').run(c, credits);
    return c;
  }));
  res.json({ codes, credits });
});
app.post('/api/admin/orders/:id/confirm', auth, admin, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) throw new HttpError(404, 'Không tìm thấy đơn.');
  res.json({ paid: markPaid(o) });
});

// ---------- static frontend ----------
app.use(express.static(path.resolve('public')));

// ---------- errors ----------
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Không tìm thấy.')));
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) err = new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `File tối đa ${config.maxVideoMB} MB.` : err.message);
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ code: err.code || 'ERROR', message: status >= 500 ? 'Lỗi máy chủ.' : err.message });
});

app.listen(config.port, () => {
  console.log(`${config.siteName} running on ${config.baseUrl}`);
  startWorker();
});
