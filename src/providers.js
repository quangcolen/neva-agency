// AI providers. Each provider exposes:
//   submit(job, inputs) -> { ref }          start generation
//   poll(job)           -> { status: 'processing' } | { status: 'done', url?|file? } | { status: 'failed', error }
// inputs = { imagePath, videoPath, imageUrl, videoUrl, prompt, options }
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from './config.js';
import { paths } from './db.js';

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-500) || `${cmd} exited ${code}`))));
  });
}

// ---------- Mock: makes real MP4 files locally with ffmpeg so the whole flow can be tested for free ----------
const mockState = new Map(); // jobId -> { readyAt, promise }

const mock = {
  name: 'mock',
  async submit(job, inputs) {
    const out = path.join(paths.outputs, `${job.id}.mp4`);
    const opts = inputs.options || {};
    let args;
    if (job.kind === 'motion' && inputs.imagePath && inputs.videoPath) {
      // Picture-in-picture: character image over the reference motion video.
      args = ['-y', '-i', inputs.videoPath, '-i', inputs.imagePath, '-t', '30',
        '-filter_complex', '[0:v]scale=720:-2[bg];[1:v]scale=240:-2[fg];[bg][fg]overlay=W-w-16:16',
        ...(opts.keepAudio === false ? ['-an'] : []), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out];
    } else if (job.kind === 'upscale' && inputs.videoPath) {
      const f = Number(opts.factor) === 4 ? 4 : 2;
      args = ['-y', '-i', inputs.videoPath, '-vf', `scale=iw*${f}:ih*${f}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out];
    } else if (inputs.imagePath) {
      // Slow zoom on the image (Ken Burns), 5 s.
      args = ['-y', '-loop', '1', '-i', inputs.imagePath, '-t', '5',
        '-vf', "scale=1080:-2,zoompan=z='min(zoom+0.0015,1.3)':d=125:s=720x1280:fps=25", '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out];
    } else {
      // Text only: animated gradient with the prompt as a title, 5 s.
      const text = (inputs.prompt || 'NEVA AGENCY').slice(0, 40).replace(/[:'\\%]/g, ' ');
      args = ['-y', '-f', 'lavfi', '-i', 'gradients=s=720x1280:d=5:speed=0.02', '-vf',
        `drawtext=text='${text}':fontcolor=white:fontsize=36:x=(w-tw)/2:y=(h-th)/2`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out];
    }
    const state = { readyAt: Date.now() + 6000, done: false, error: null };
    state.promise = run('ffmpeg', args).then(() => (state.done = true), (e) => (state.error = e.message));
    mockState.set(job.id, state);
    return { ref: `mock-${job.id}` };
  },
  async poll(job) {
    const s = mockState.get(job.id);
    if (!s) return { status: 'failed', error: 'Tác vụ mock không còn (máy chủ đã khởi động lại).' };
    if (s.error) return { status: 'failed', error: 'Máy chủ xử lý báo tác vụ thất bại.' };
    if (!s.done || Date.now() < s.readyAt) return { status: 'processing' };
    mockState.delete(job.id);
    return { status: 'done', file: `${job.id}.mp4` };
  },
};

// ---------- Replicate (https://replicate.com) ----------
// Input field names differ per model; adjust buildInput() for the models you pick.
function buildInput(kind, inputs) {
  const o = inputs.options || {};
  switch (kind) {
    case 'motion':
      return { character_image: inputs.imageUrl, video: inputs.videoUrl, ...(inputs.prompt && { prompt: inputs.prompt }) };
    case 't2v':
      return { prompt: inputs.prompt, aspect_ratio: o.aspect || '9:16' };
    case 'i2v':
      return { image: inputs.imageUrl, prompt: inputs.prompt || '' };
    case 'upscale':
      return { video: inputs.videoUrl, target_resolution: Number(o.factor) === 4 ? '4k' : '1080p' };
  }
}

async function replicateFetch(url, init = {}) {
  const r = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${config.replicateToken}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail || `Replicate HTTP ${r.status}`);
  return body;
}

const replicate = {
  name: 'replicate',
  async submit(job, inputs) {
    const model = config.replicateModels[job.kind];
    const input = buildInput(job.kind, inputs);
    const [name, version] = model.split(':');
    const pred = version
      ? await replicateFetch('https://api.replicate.com/v1/predictions', { method: 'POST', body: JSON.stringify({ version, input }) })
      : await replicateFetch(`https://api.replicate.com/v1/models/${name}/predictions`, { method: 'POST', body: JSON.stringify({ input }) });
    return { ref: pred.id };
  },
  async poll(job) {
    const p = await replicateFetch(`https://api.replicate.com/v1/predictions/${job.provider_ref}`);
    if (p.status === 'succeeded') {
      const url = Array.isArray(p.output) ? p.output[0] : p.output;
      return { status: 'done', url };
    }
    if (p.status === 'failed' || p.status === 'canceled') return { status: 'failed', error: p.error || 'Nhà cung cấp báo lỗi.' };
    return { status: 'processing' };
  },
};

export const provider = config.provider === 'replicate' ? replicate : mock;

/** Download a remote result into the outputs folder. */
export async function downloadTo(url, file) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Không tải được video kết quả về máy chủ.');
  fs.writeFileSync(path.join(paths.outputs, file), Buffer.from(await r.arrayBuffer()));
}
