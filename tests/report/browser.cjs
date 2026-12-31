// Run from repository root. No external endpoints, browser profile or real config.
const { chromium } = require('playwright-core');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve('frontend/dist/frontend/browser');
const temp = fs.mkdtempSync('build/qa/mock-');
const day = '2099-07-01';
let base,
  browser,
  last,
  mode = 'ok',
  saves = 0;
// Each driver opens the fixture file and runs SQLite schema initialization.
let previous = Promise.resolve();
function run(op, llm, date) {
  const next = previous.then(() => invoke(op, llm, date));
  previous = next.catch(() => {});
  return next;
}
function invoke(op, llm, date) {
  return new Promise((resolve, reject) => {
    const p = spawn('build/qa/driver.bin', [temp + '/mock.json'], { env: { NO_PROXY: '*' } });
    let data = '';
    p.stdout.on('data', (c) => (data += c));
    p.stderr.on('data', (c) => console.error(String(c)));
    p.on('close', (code) => {
      if (code) return reject(Error('driver ' + code));
      try {
        resolve(JSON.parse(data.split('\n').at(-1)));
      } catch (e) {
        reject(e);
      }
    });
    p.stdin.end(JSON.stringify({ op, llm, date }));
  });
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url, base),
    u = url.pathname;
  let raw = '';
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const json = (x) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(x));
  };
  if (req.method === 'POST' && (/^\/v[1-9]/.test(u) || u === '/api/generate')) {
    last = { body, u, auth: req.headers.authorization };
    if (mode === 'timeout') await new Promise((r) => setTimeout(r, 1400));
    if (mode === '401') {
      res.statusCode = 401;
      return json({ error: 'private error body' });
    }
    const text = JSON.stringify(body).includes('AHI: 1.00 events/hour')
      ? '使用时长为6小时，残余AHI为1.00次/小时。'
      : ({
          english: 'English only',
          empty: ' ',
          unsafe: '请把压力调到 12 cmH2O',
          invent: '使用了 99 小时。',
          falseAhi: '残余AHI为0，使用正常。',
        }[mode] ??
        (JSON.stringify(body).includes('模型连接成功')
          ? '模型连接成功'
          : '使用时长为 6.50 小时，AHI 未记录。'));
    if (u === '/api/generate') return json({ response: text });
    if (u === '/v1/messages') return json({ content: [{ text }] });
    if (u.startsWith('/v1beta')) return json({ candidates: [{ content: { parts: [{ text }] } }] });
    return json({
      choices: [{ message: { content: text }, finish_reason: mode === 'limit' ? 'length' : 'stop' }],
    });
  }
  if (u === '/health') return json({ status: 'ok' });
  if (u === '/api/live') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(': connected\\n\\n');
    return;
  }
  if (u === '/api/sleepbridge/qr') return json({ size: 1, rows: ['1'] });
  if (u === '/api/devices') return json({ devices: [] });
  if (u === '/api/health/apple/setup')
    return json({
      set_up: true,
      stages: 2,
      nights: 1,
      readings: 3,
      last_upload: {
        at: 1741230000,
        last_reading_utc: 1741229000,
        sleep: { new: 2, skipped: 1, last_end_utc: 1741229900 },
      },
    });
  if (u === '/api/config') {
    if (req.method === 'PUT') saves++;
    return json(await run(req.method === 'PUT' ? 'save' : 'get', body.llm));
  }
  if (u === '/api/config/test-llm') return json(await run('probe', body));
  if (u === '/api/dashboard')
    return json({
      latest_night: { date: day, usage_hours: '6.5' },
      ahi_trend: [],
      usage_trend: [],
      monthly_stats: {},
    });
  if (u === '/api/sessions')
    return json([
      { sleep_day: day, session_start: day + ' 23:00:00', usage_hours: 6.5, status: 'completed' },
    ]);
  if (u === '/api/summaries') {
    assert.equal(url.searchParams.get('date'), day);
    return json(await run('rows', undefined, day));
  }
  if (u === '/api/sessions/' + day + '/generate-summary') {
    const r = await run('report');

    return json({ status: r.ok ? 'completed' : 'failed', error: r.error, date: day });
  }
  if (u.startsWith('/api/')) return json([]);
  const file = path.resolve(root, '.' + u);
  if (!file.startsWith(root + '/') || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(fs.readFileSync(root + '/index.html'));
  }
  res.setHeader(
    'Content-Type',
    file.endsWith('.js')
      ? 'text/javascript'
      : file.endsWith('.css')
        ? 'text/css'
        : 'application/octet-stream',
  );
  res.end(fs.readFileSync(file));
});
async function test() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const cfg = {
    enabled: true,
    model: 'qa',
    provider: 'openai',
    endpoint: base + '/v1/',
    report_language: 'zh-CN',
    api_key: 'dummy',
    timeout_seconds: 1,
    max_tokens: 321,
  };
  for (const provider of ['ollama', 'gemini', 'anthropic', 'openai']) {
    assert.equal((await run('report', { ...cfg, provider, endpoint: base })).ok, true, provider);
  }
  assert.equal(last.body.max_tokens, 321);
  for (const endpoint of [base + '/v1', base + '/v1/', base + '/v1/chat/completions']) {
    assert.equal((await run('report', { ...cfg, endpoint })).ok, true);
    assert.equal(last.u, '/v1/chat/completions');
  }
  for (const bad of [{ model: ' ' }, { timeout_seconds: 0 }, { max_tokens: 0 }, { provider: 'bad' }]) {
    assert.equal((await run('probe', { ...cfg, ...bad })).error, 'config');
  }
  assert.match(last.body.messages[0].content, /AHI: not available/);
  assert.match(last.body.messages[0].content, /12.40 L\/min/);
  assert.match(last.body.messages[0].content, /简体中文/);
  for (const [key, error] of Object.entries({
    english: 'language',
    empty: 'invalid',
    unsafe: 'unsafe',
    invent: 'unverified',
    falseAhi: 'unverified',
    401: 'HTTP 401',
    timeout: 'timeout',
    limit: 'truncated',
  })) {
    mode = key;
    assert.equal((await run('report', cfg)).error, error, key);
  }
  console.log('PASS native model protocols, missing data, safety and errors');
  mode = 'ok';
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking'],
  });
  const p = await browser.newPage({ locale: 'zh-CN' });
  p.setDefaultTimeout(5000);
  await p.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(base + '/')
      ? r.continue()
      : r.abort(),
  );
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && m.text().startsWith('ERROR')) errors.push(m.text());
  });
  const field = (name) => p.locator('[name=llm_' + name + ']');
  const section = () =>
    p.locator('.section-header').filter({ hasText: '大语言模型（LLM）治疗分析' }).click();
  await p.goto(base + '/settings');
  await section();
  await field('enabled').check();
  await field('provider').selectOption('openai');
  await field('endpoint').fill(cfg.endpoint);
  await field('model').fill('qa');
  await field('api_key').fill('dummy');
  await field('language').selectOption('zh-CN');
  await field('timeout').fill('1');
  await field('max_tokens').fill('321');
  await p.getByText('测试模型', { exact: true }).click();
  await p.getByText(/模型已回复/).waitFor();
  assert.equal(saves, 0);
  assert.equal(last.u, '/v1/chat/completions');
  assert.equal(last.auth, 'Bearer dummy');
  assert.doesNotMatch(JSON.stringify(last.body), /usage|AHI|2099/i);
  await Promise.all([
    p.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/config')),
    p.locator('button.btn-save[type=submit]').click(),
  ]);
  await p.reload();
  await section();
  assert.equal(await field('language').inputValue(), 'zh-CN');
  assert.equal(await field('api_key').inputValue(), '********');
  assert.equal(await field('timeout').inputValue(), '1');
  assert.equal(
    (await run('probe', { ...cfg, endpoint: base + '/else', api_key: '********' })).error,
    'config',
  );
  console.log('PASS settings probe, save, reload, masked key');
  assert.deepEqual(await run('rows', undefined, '2099-06-30'), []);
  await p.goto(base + '/dashboard');
  const generate = () => p.locator('.refresh-summary-btn').click();
  await p
    .locator('.summary-body')
    .getByText(/AHI 未记录/)
    .waitFor();
  await generate();
  await p.getByText('报告已保存').waitFor();
  assert.equal(last.auth, 'Bearer dummy');
  assert.equal((await run('rows', undefined, day))[0].avg_ahi, null);
  mode = '401';
  await generate();
  await p.getByText(/HTTP 401/).waitFor();
  mode = 'timeout';
  await generate();
  await p.getByText('模型请求超时').waitFor();
  assert.match(await p.locator('.summary-body').innerText(), /AHI 未记录/);
  for (const [writer, label] of [
    ['template', '统计摘要（未使用 AI）'],
    ['builtin', '内置模型'],
  ]) {
    await run(writer);
    await p.reload();
    await p.locator('.section-subtitle').filter({ hasText: label }).waitFor();
  }
  console.log('PASS dashboard date, generation, retained report, fallback labels');
  mode = 'ok';
  await p.goto(base + '/sessions');
  await p.locator('.menu-btn').first().click();
  await p.getByText('AI 分析', { exact: true }).click();
  await p
    .locator('dialog')
    .getByText(/残余AHI为1.00/)
    .waitFor();
  assert.match(last.body.messages[0].content, /hypopnea=6/);
  assert.doesNotMatch(last.body.messages[0].content, /mock-serial/);
  console.log('PASS history generation and report view');
  await p.goto(base + '/devices');
  await p.getByText(/已跳过 1 段睡眠记录/).waitFor();
  await p.getByText(/本次上传的最新读数时间/).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS watch intake diagnostics');
}
test()
  .catch(async (e) => {
    console.error(e);
    if (browser)
      console.log((await browser.contexts()[0].pages()[0].locator('body').innerText()).slice(0, 750));
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  });
