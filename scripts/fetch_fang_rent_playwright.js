#!/usr/bin/env node
/**
 * Fetch Fang rental search-result pages with Playwright (open-source browser
 * automation) instead of curl.  This mirrors the request pattern of a real
 * Chrome session and writes raw HTML pages for the Go parser.
 *
 * Usage: node scripts/fetch_fang_rent_playwright.js <jobs.json> [--force]
 * jobs.json: [{ "short": "深圳", "code": "sz", "page": 1 }, ...]
 * Output: data/raw/fang_rent_pw_html/<short>__<page>.html
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'raw', 'fang_rent_pw_html');
const STATUS = path.join(ROOT, 'data', 'raw', 'fang_rent_pw_status.json');
const jobsFile = process.argv[2];
const force = process.argv.includes('--force');
if (!jobsFile) {
  console.error('usage: node scripts/fetch_fang_rent_playwright.js <jobs.json> [--force]');
  process.exit(2);
}
const jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
  });
  const page = await context.newPage();
  const status = { startedAt: new Date().toISOString(), total: jobs.length, done: 0, skipped: 0, failed: [], exhausted: [], aborted: false };
  let consecutiveFailures = 0;
  const maxPageByCode = {};

  for (const job of jobs) {
    const file = path.join(OUT, `${job.short}__${job.page}.html`);
    if (!force && fs.existsSync(file) && fs.statSync(file).size > 20000) {
      status.skipped += 1;
      console.log(`skip ${job.short} p${job.page} (cached)`);
      continue;
    }
    const knownMax = maxPageByCode[job.code];
    if (knownMax && job.page > knownMax) {
      status.skipped += 1;
      console.log(`skip ${job.short} p${job.page} (city only has ${knownMax} page(s))`);
      continue;
    }
    const url = job.page <= 1
      ? `https://zu.fang.com/${job.code}/house/`
      : `https://zu.fang.com/${job.code}/house/i3${job.page}/`;
    let ok = false;
    let html = '';
    let detail = '';
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForTimeout(1800 + Math.random() * 900);
        const finalUrl = page.url();
        const title = await page.title();
        html = await page.content();
        const count = (html.match(/<dd[^>]*class="info rel"/g) || []).length;
        const pager = html.match(/共\s*(\d+)\s*页/);
        if (pager) {
          const n = parseInt(pager[1], 10);
          if (n > 0) maxPageByCode[job.code] = maxPageByCode[job.code] ? Math.min(maxPageByCode[job.code], n) : n;
        }
        detail = `status=${resp ? resp.status() : '?'} url=${finalUrl.slice(0, 110)} listings=${count} pages=${pager ? pager[1] : '?'}`;
        const validUrl = new RegExp(`zu\\.fang\\.com/${job.code}/house`, 'i').test(finalUrl);
        if (count >= 1 && validUrl) {
          fs.writeFileSync(file, html);
          ok = true;
          status.done += 1;
          console.log(`${job.short} p${job.page} ${detail}`);
          break;
        }
        if (count === 0 && validUrl && !/验证|安全验证/.test(title)) {
          // A valid search-result URL with no listings means this city has no
          // further pages (often small cities have just one page).
          const exhaustedMax = Math.max(0, job.page - 1);
          maxPageByCode[job.code] = maxPageByCode[job.code] ? Math.min(maxPageByCode[job.code], exhaustedMax) : exhaustedMax;
          status.exhausted.push({ short: job.short, code: job.code, page: job.page });
          console.log(`${job.short} p${job.page}: valid empty page, stop fetching further pages for this city (${detail})`);
          break;
        }
        console.log(`${job.short} p${job.page} attempt ${attempt}: blocked/no listings (${detail})`);
      } catch (e) {
        detail = e.message.slice(0, 160);
        console.log(`${job.short} p${job.page} attempt ${attempt}: ${detail}`);
      }
      if (attempt < 3) await sleep(15000 + attempt * 8000);
    }
    if (!ok && !status.exhausted.some((x) => x.code === job.code && x.page === job.page)) {
      status.failed.push({ short: job.short, code: job.code, page: job.page, detail });
      consecutiveFailures += 1;
      if (consecutiveFailures >= 2) {
        status.aborted = true;
        console.log('two consecutive failures; stopping to avoid further blocking');
        break;
      }
    } else {
      consecutiveFailures = 0;
    }
    await sleep(3500 + Math.random() * 2500);
  }
  status.finishedAt = new Date().toISOString();
  status.processed = status.done + status.skipped + status.failed.length;
  fs.writeFileSync(STATUS, JSON.stringify(status, null, 1));
  console.log('STATUS', JSON.stringify({ done: status.done, skipped: status.skipped, failed: status.failed.length, aborted: status.aborted }));
  await browser.close();
  if (status.aborted) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
