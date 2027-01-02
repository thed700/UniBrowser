// Downloads the sidecar binaries (yt-dlp, deno, ffmpeg, ffprobe, aria2c) for one platform into
// desktop/resources/bin/<win|linux>/ so electron-builder can ship them.
//   node scripts/fetch-binaries.mjs <win|linux> [--only=yt-dlp,deno,ffmpeg,aria2]
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, copyFileSync, chmodSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const platform = process.argv[2];
if (!['win', 'linux'].includes(platform)) { console.error('usage: fetch-binaries.mjs <win|linux> [--only=a,b]'); process.exit(2); }
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const want = (n) => !only.length || only.includes(n);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'resources', 'bin', platform);
const cache = join(root, '.cache', 'downloads');
mkdirSync(out, { recursive: true }); mkdirSync(cache, { recursive: true });
const exe = (n) => (platform === 'win' ? `${n}.exe` : n);

// Pinned where upstream offers stable URLs; "latest" ones are verified against the checksum file published next to them.
const SRC = {
  ytdlp: {
    file: platform === 'win' ? 'yt-dlp.exe' : 'yt-dlp_linux',
    base: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/',
    sums: 'SHA2-256SUMS',
  },
  ffmpeg: {
    file: platform === 'win' ? 'ffmpeg-master-latest-win64-gpl.zip' : 'ffmpeg-master-latest-linux64-gpl.tar.xz',
    base: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/',
    sums: 'checksums.sha256',
  },
  // yt-dlp needs a JavaScript runtime to extract from YouTube; it auto-detects `deno` on PATH (we prepend resources/bin).
  deno: {
    file: platform === 'win' ? 'deno-x86_64-pc-windows-msvc.zip' : 'deno-x86_64-unknown-linux-gnu.zip',
    base: 'https://github.com/denoland/deno/releases/latest/download/',
    sums: platform === 'win' ? 'deno-x86_64-pc-windows-msvc.zip.sha256sum' : 'deno-x86_64-unknown-linux-gnu.zip.sha256sum',
  },
  aria2: platform === 'win'
    ? { file: 'aria2-1.37.0-win-64bit-build1.zip', base: 'https://github.com/aria2/aria2/releases/download/release-1.37.0/' }
    : { file: 'aria2-x86_64-linux-musl_static.zip', base: 'https://github.com/abcfy2/aria2-static-build/releases/latest/download/' },
};

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) { console.log(`  cached ${dest}`); return; }
  console.log(`  GET ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

async function fetchVerified(src, retry = true) {
  const { file, base, sums } = src;
  const dest = join(cache, file);
  await download(base + file, dest);
  if (sums) {
    const sumsFile = join(cache, `${file}.sums`);
    rmSync(sumsFile, { force: true });
    await download(base + sums, sumsFile);
    // Accepts "<hash>  <file>" lists (yt-dlp, BtbN) and single-asset files, including PowerShell
    // Get-FileHash output ("Hash : ABC..." + "Path : C:\\...\\file.zip"), whose hash is upper-case.
    const text = readFileSync(sumsFile, 'utf8');
    const hex = /\b[0-9a-fA-F]{64}\b/g;
    const namedLine = text.split(/\r?\n/).find((l) => l.includes(file) && /\b[0-9a-fA-F]{64}\b/.test(l));
    let expected = namedLine && namedLine.match(hex)[0];
    if (!expected) {
      const all = [...new Set(text.match(hex) || [])];
      if (all.length === 1) expected = all[0];
    }
    if (!expected) throw new Error(`no checksum for ${file} in ${sums}`);
    expected = expected.toLowerCase();
    if (sha256(dest) !== expected) {
      rmSync(dest, { force: true });
      if (retry) { console.log('  checksum mismatch (stale cache or moving "latest" tag), downloading again'); return fetchVerified(src, false); }
      throw new Error(`checksum mismatch for ${file}`);
    }
    console.log(`  sha256 ok (${expected.slice(0, 12)}…)`);
  }
  return dest;
}

function extract(archive, into) {
  rmSync(into, { recursive: true, force: true }); mkdirSync(into, { recursive: true });
  const isZip = archive.endsWith('.zip');
  let r;
  if (process.platform === 'win32') {
    // Do NOT use the bare `tar`: under Git Bash it is GNU tar, which reads "D:\..." as a remote host and cannot do zip.
    // Windows' own bsdtar handles both zip and tar.xz.
    const bsdtar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    r = existsSync(bsdtar) && spawnSync(bsdtar, ['-xf', archive, '-C', into], { stdio: 'inherit' });
    if ((!r || r.status !== 0) && isZip) {
      r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${into}' -Force`], { stdio: 'inherit' });
    }
  } else if (isZip) {
    r = spawnSync('unzip', ['-q', '-o', archive, '-d', into], { stdio: 'inherit' });
  } else {
    r = spawnSync('tar', ['-xf', archive, '-C', into], { stdio: 'inherit' });
  }
  if (!r || r.status !== 0) throw new Error(`extracting ${archive} failed`);
}

function find(dir, name) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { const f = find(p, name); if (f) return f; }
    else if (e.name === name) return p;
  }
  return null;
}

function install(src, name) {
  if (!src) throw new Error(`${name} not found in archive`);
  const dest = join(out, exe(name));
  copyFileSync(src, dest);
  if (platform === 'linux') chmodSync(dest, 0o755);
  console.log(`  -> ${dest}`);
}

if (want('yt-dlp')) {
  console.log('yt-dlp'); install(await fetchVerified(SRC.ytdlp), 'yt-dlp');
}
if (want('ffmpeg')) {
  console.log('ffmpeg'); const arc = await fetchVerified(SRC.ffmpeg); const tmp = join(cache, 'ffmpeg-x'); extract(arc, tmp);
  install(find(tmp, exe('ffmpeg')), 'ffmpeg'); install(find(tmp, exe('ffprobe')), 'ffprobe'); rmSync(tmp, { recursive: true, force: true });
}
if (want('deno')) {
  console.log('deno'); const arc = await fetchVerified(SRC.deno); const tmp = join(cache, 'deno-x'); extract(arc, tmp);
  install(find(tmp, exe('deno')), 'deno'); rmSync(tmp, { recursive: true, force: true });
}
if (want('aria2')) {
  console.log('aria2'); const arc = await fetchVerified(SRC.aria2); const tmp = join(cache, 'aria2-x'); extract(arc, tmp);
  install(find(tmp, exe('aria2c')), 'aria2c'); rmSync(tmp, { recursive: true, force: true });
}
console.log('\nBinaries ready in', out);
