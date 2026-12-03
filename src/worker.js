// Background loop: sends queued jobs to the provider and polls running ones.
import path from 'node:path';
import crypto from 'node:crypto';
import { db, paths, tx, changeCredits } from './db.js';
import { provider, downloadTo } from './providers.js';
import { config } from './config.js';

const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT || 4);

/** Short-lived signed URL so the AI provider can fetch an uploaded file. */
export function signedUploadUrl(uploadId, ttlSec = 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(`${uploadId}.${exp}`).digest('hex').slice(0, 32);
  return `${config.baseUrl}/files/u/${uploadId}?exp=${exp}&sig=${sig}`;
}
export function verifyUploadSig(uploadId, exp, sig) {
  if (!exp || Number(exp) < Date.now() / 1000) return false;
  const good = crypto.createHmac('sha256', config.jwtSecret).update(`${uploadId}.${exp}`).digest('hex').slice(0, 32);
  return typeof sig === 'string' && sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}

function setJob(id, fields) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .run(...keys.map((k) => fields[k]), id);
}

function failJob(job, error) {
  tx(() => {
    setJob(job.id, { status: 'failed', error });
    // Failed videos give the credit back.
    if (job.cost > 0 && !job.refunded) {
      changeCredits(job.user_id, job.cost, 'refund', job.id);
      setJob(job.id, { refunded: 1 });
    }
  });
}

function inputsFor(job) {
  const up = (id) => (id ? db.prepare('SELECT * FROM uploads WHERE id = ?').get(id) : null);
  const img = up(job.image_upload);
  let vid = up(job.video_upload);
  let videoPath = vid ? path.join(paths.uploads, vid.filename) : null;
  let videoUrl = vid ? signedUploadUrl(vid.id) : null;
  if (job.source_job) {
    // Upscale of an earlier result.
    const src = db.prepare('SELECT output_file FROM jobs WHERE id = ?').get(job.source_job);
    if (src?.output_file) {
      videoPath = path.join(paths.outputs, src.output_file);
      videoUrl = `${config.baseUrl}/files/o/${src.output_file}`;
    }
  }
  return {
    imagePath: img ? path.join(paths.uploads, img.filename) : null,
    imageUrl: img ? signedUploadUrl(img.id) : null,
    videoPath,
    videoUrl,
    prompt: job.prompt,
    options: JSON.parse(job.options || '{}'),
  };
}

async function tick() {
  // 1. Start queued jobs up to the concurrency limit.
  const running = db.prepare("SELECT COUNT(*) n FROM jobs WHERE status = 'processing'").get().n;
  const queued = db.prepare("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT ?").all(Math.max(0, MAX_CONCURRENT - running));
  for (const job of queued) {
    try {
      setJob(job.id, { status: 'processing' });
      const { ref } = await provider.submit(job, inputsFor(job));
      setJob(job.id, { provider_ref: ref });
    } catch (e) {
      console.error('submit failed', job.id, e.message);
      failJob(job, 'Dịch vụ xử lý không chấp nhận yêu cầu. Thử tạo lại hoặc liên hệ hỗ trợ.');
    }
  }

  // 2. Poll running jobs.
  const active = db.prepare("SELECT * FROM jobs WHERE status = 'processing' AND provider_ref IS NOT NULL").all();
  for (const job of active) {
    try {
      const r = await provider.poll(job);
      if (r.status === 'done') {
        let file = r.file;
        if (!file && r.url) {
          file = `${job.id}.mp4`;
          await downloadTo(r.url, file);
        }
        setJob(job.id, { status: 'done', output_file: file, error: null });
      } else if (r.status === 'failed') {
        failJob(job, r.error);
      } else {
        // Give up after 1 hour.
        const age = Date.now() - new Date(job.created_at + 'Z').getTime();
        if (age > 60 * 60 * 1000) failJob(job, 'Quá thời gian xử lý.');
      }
    } catch (e) {
      console.error('poll failed', job.id, e.message);
    }
  }

  // 3. Expire unpaid orders.
  db.prepare(`UPDATE orders SET status = 'expired' WHERE status = 'pending' AND created_at < datetime('now', ?)`)
    .run(`-${config.orderTtlMinutes} minutes`);
}

export function startWorker() {
  // Jobs left "processing" by a mock run cannot resume after a restart.
  if (provider.name === 'mock') {
    for (const j of db.prepare("SELECT * FROM jobs WHERE status = 'processing'").all()) failJob(j, 'Máy chủ khởi động lại khi đang xử lý.');
  }
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await tick(); } catch (e) { console.error(e); } finally { busy = false; }
  }, 3000);
  console.log(`Worker started (provider: ${provider.name})`);
}
