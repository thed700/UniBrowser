'use strict';
// yt-dlp wrapper: one child process per download. Pause = kill, resume = restart (yt-dlp continues .part files).
const { spawn } = require('node:child_process');
const path = require('node:path');
const { binDir, binPath } = require('../binaries');

const PROGRESS_PREFIX = 'UNIPROG|';
const num = (s) => { const n = Number(s); return Number.isFinite(n) ? Math.round(n) : null; };

function buildArgs({ url, dir, headers = {}, options = {} }) {
  const args = [
    '--no-playlist', '--newline', '--no-colors', '--no-mtime',
    '--ffmpeg-location', binDir(),
    '-o', path.join(dir, '%(title).180B [%(id)s].%(ext)s'),
    '--progress-template', `download:${PROGRESS_PREFIX}%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s`,
  ];
  if (options.audioOnly) {
    args.push('-x', '--audio-format', options.audioFormat || 'mp3', '--audio-quality', '0');
  } else {
    args.push('-f', options.format || 'bv*+ba/b', '--merge-output-format', 'mp4');
  }
  for (const [k, v] of Object.entries(headers)) args.push('--add-header', `${k}:${v}`);
  const extra = (process.env.UNIBROWSER_YTDLP_EXTRA_ARGS || '').split(' ').filter(Boolean);
  args.push(...extra, '--', url);
  return args;
}

/** Parses one stdout line. Returns {progress} | {destination} | null. */
function parseLine(line) {
  if (line.startsWith(PROGRESS_PREFIX)) {
    const [done, total, est, speed] = line.slice(PROGRESS_PREFIX.length).split('|');
    return { progress: { bytesDone: num(done) ?? 0, bytesTotal: num(total) ?? num(est), speedBps: num(speed) ?? 0 } };
  }
  let m = /^\[download\] Destination: (.+)$/.exec(line)
    || /^\[ExtractAudio\] Destination: (.+)$/.exec(line)
    || /^\[Merger\] Merging formats into "(.+)"$/.exec(line)
    || /^\[download\] (.+) has already been downloaded$/.exec(line);
  return m ? { destination: m[1] } : null;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

/**
 * @returns {{ child, kill: () => void, done: Promise<{destination: string|null}> }}
 * Rejects with Error on non-zero exit (unless killed on purpose).
 */
function run({ url, dir, headers, options }, onUpdate) {
  const child = spawn(binPath('yt-dlp'), buildArgs({ url, dir, headers, options }), {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, PATH: `${binDir()}${path.delimiter}${process.env.PATH || ''}`, PYTHONIOENCODING: 'utf-8' },
  });
  let destination = null;
  let errTail = '';
  let killed = false;
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      const parsed = parseLine(line);
      if (!parsed) continue;
      if (parsed.destination) destination = parsed.destination;
      onUpdate(parsed);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });

  const done = new Promise((resolve, reject) => {
    child.once('error', (e) => reject(new Error(`cannot start yt-dlp: ${e.message}`)));
    child.once('exit', (code) => {
      if (killed) return resolve({ destination, killed: true });
      if (code === 0) return resolve({ destination });
      const msg = errTail.split('\n').reverse().find((l) => l.includes('ERROR')) || errTail.trim() || `yt-dlp exited with code ${code}`;
      reject(new Error(msg.replace(/^ERROR:\s*/, '')));
    });
  });
  return { child, kill: () => { killed = true; killTree(child); }, done };
}

module.exports = { run, buildArgs, parseLine };
