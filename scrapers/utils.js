import axios from 'axios';
import fs from 'fs';

export const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

export async function fetchPage(url, opts = {}) {
  const { data } = await axios.get(url, {
    headers: { ...HEADERS, ...opts.headers },
    timeout: opts.timeout || 30000,
  });
  return data;
}

export function dedupeByUrl(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!item.sourceUrl || seen.has(item.sourceUrl)) return false;
    seen.add(item.sourceUrl);
    return true;
  });
}

export function detectType(text) {
  const t = (text || '').toLowerCase();
  if (/hackathon|hack\b/i.test(t)) return 'hackathon';
  if (/accelerat/i.test(t)) return 'accelerator';
  if (/incubat/i.test(t)) return 'incubator';
  if (/grant|funding|fund\b/i.test(t)) return 'grant';
  if (/challenge|competition|contest/i.test(t)) return 'challenge';
  if (/program|programme|scheme/i.test(t)) return 'program';
  if (/conference|summit|meet/i.test(t)) return 'conference';
  return 'other';
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Chrome path detection for puppeteer-core. CHROME_PATH wins; otherwise the first installed browser. */
export function findChrome() {
  const paths = [
    process.env.CHROME_PATH || '',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe` : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return paths.find((p) => fs.existsSync(p)) || null;
}
