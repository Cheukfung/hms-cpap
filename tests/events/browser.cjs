// From repository root after frontend build, with playwright-core on NODE_PATH.
// Every request is intercepted. No running service, existing profile or credentials.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve('frontend/dist/frontend/browser');
const base = 'http://127.0.0.1:18991';
const day = '2099-07-01';
const raw = [
  'Obstructive',
  'Central',
  'Hypopnea',
  'RERA',
  'Clear Airway',
  'Apnea',
  'CSR',
  'Desaturation',
];
const zh = [
  '阻塞性呼吸暂停',
  '中枢性呼吸暂停',
  '低通气',
  '呼吸努力相关觉醒（RERA）',
  '气道开放型呼吸暂停',
  '未分类呼吸暂停',
  '潮式呼吸（CSR）',
  '血氧下降',
];
const details = [
  'obstructive hypopnea',
  null,
  'central hypopnea',
  null,
  null,
  'BMC apnea, not classified by the machine',
  'CSR Start',
  '{"nadir":89,"depth":4}',
  '<img src=x onerror=alert(1)>',
];
const rows = [...raw, 'Vendor 87'].map((event_type, i) => ({
  event_type,
  event_timestamp: day + ' 23:0' + i + ':00',
  sleep_day: day,
  duration_seconds: '12',
  details: details[i],
}));
const night = {
  sleep_day: day,
  session_start: day + ' 23:00:00',
  session_end: '2099-07-02 05:00:00',
  duration_hours: '6',
  total_events: '9',
  ahi: '1.00',
  obstructive_apneas: '1',
  central_apneas: '1',
  hypopneas: '1',
  reras: '1',
  therapy_mode: '0',
  clock_shift_s: '60',
};
const requests = [];
async function fixture(r) {
  const u = new URL(r.request().url());
  if (u.origin !== base) return r.abort();
  const k = u.pathname;
  const send = (json) => r.fulfill({ json });
  if (k === '/api/events') {
    const types = u.searchParams.get('types');
    requests.push(types);
    return send(rows.filter((e) => !types || types.split(',').includes(e.event_type)));
  }
  if (k === '/api/config')
    return send({ setup_complete: true, device_name: 'Fixture', desat_drop_pct: 3 });
  if (k === '/health') return send({ status: 'ok' });
  if (k === '/api/dashboard')
    return send({
      latest_night: { date: day, ahi: 1, usage_hours: 6 },
      ahi_trend: [{ date: day, ahi: 1 }],
      usage_trend: [{ date: day, usage_hours: 6 }],
      monthly_stats: {},
    });
  if (k === '/api/daily-summary' || k === '/api/trends/events')
    return send([
      {
        record_date: day,
        ahi: '1',
        duration_minutes: '360',
        oai: '0.17',
        cai: '0.33',
        hi: '0.17',
        rin: '0.17',
        uai: '0.17',
      },
    ]);
  if (k === '/api/devices') return send({ devices: [] });
  if (k === '/api/sessions/' + day || k === '/api/sessions') return send([night]);
  if (k === '/api/sessions/' + day + '/events') return send(rows);
  if (k === '/api/sessions/' + day + '/signals')
    return send({ timestamps: rows.map((e) => e.event_timestamp), flow_avg: rows.map((_, i) => i + 1) });
  if (k.startsWith('/api/')) return send([]);
  const file = path.join(root, k);
  if (file.startsWith(root + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    return r.fulfill({ path: file });
  return r.request().isNavigationRequest()
    ? r.fulfill({ path: path.join(root, 'index.html') })
    : r.abort();
}
async function run() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking'],
  });
  const p = await browser.newPage({ locale: 'zh-CN' });
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.setDefaultTimeout(6000);
  try {
    await p.route('**/*', fixture);
    await p.routeWebSocket('**/*', () => {});
    await p.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.fillText;
      window.draws = [];
      window.signals = [];
      const arc = CanvasRenderingContext2D.prototype.arc;
      CanvasRenderingContext2D.prototype.arc = function (x, y, r, ...a) {
        if (this.canvas.closest('.doughnut-container') && r > 0) {
          if (a[1] >= 1.5 * Math.PI - 0.001) window.completeRing = true;
          const scale = (this.canvas.clientWidth / this.canvas.width) * this.getTransform().a;
          if (!window.ring || r * scale > window.ring.r)
            window.ring = { x: x * scale, y: y * scale, r: r * scale };
        }
        return arc.call(this, x, y, r, ...a);
      };
      CanvasRenderingContext2D.prototype.fillText = function (t, ...a) {
        if (this.canvas.closest('.doughnut-container')) window.draws.push(String(t));
        if (this.canvas.closest('.detail-chart-container')) window.signals.push(String(t));
        return draw.call(this, t, ...a);
      };
    });
    const lang = async (name) => {
      await p.locator('.lang-trigger:visible').first().click();
      await p.locator('.lang-item').filter({ hasText: name }).click();
    };
    await p.goto(base + '/events');
    const chips = p.locator('.type-chip');
    const badges = p.locator('.type-badge');
    await badges.first().waitFor();
    assert.deepEqual(await chips.allTextContents(), zh);
    assert.deepEqual(await badges.allTextContents(), [...zh, 'Vendor 87']);
    assert.equal(requests.at(-1), null);
    const table = await p.locator('.events-table').innerText();
    for (const s of [
      '中枢性低通气',
      '阻塞性低通气',
      '设备未分类',
      '最低血氧饱和度：89%',
      '血氧下降幅度：4 个百分点',
      details[8],
    ])
      assert.ok(table.includes(s), s);
    assert.equal(await p.locator('.events-table img').count(), 0);
    const color = await badges.nth(4).evaluate((el) => el.style.background);
    for (const name of ['English', 'Deutsch']) {
      await lang(name);
      await p
        .locator('.type-chip')
        .getByText('Obstructive', { exact: true })
        .or(p.getByRole('button', { name: 'Obstructive', exact: true }))
        .first()
        .waitFor();
      assert.deepEqual(await chips.allTextContents(), raw);
      assert.equal(await badges.nth(4).evaluate((el) => el.style.background), color);
      assert.ok((await p.locator('.events-table').innerText()).includes(details[5]));
    }
    await lang('简体中文');
    await p.getByRole('button', { name: zh[0] }).waitFor();
    for (let i = 0; i < 8; i++)
      if (i !== 4) {
        await Promise.all([
          p.waitForResponse((r) => r.url().includes('/api/events?')),
          chips.nth(i).click(),
        ]);
      }
    assert.equal(requests.at(-1), 'Clear Airway');
    await p.waitForFunction(() => document.querySelectorAll('.type-badge').length === 1);
    assert.equal(await badges.first().innerText(), zh[4]);
    console.log('PASS events, language switching, safe raw details, types=Clear Airway');
    await badges.first().click();
    await p.waitForURL(base + '/sessions/' + day);
    await p.locator('.night-event-list summary').click();
    const list = p.locator('.night-event-list');
    await list.locator('tbody tr').first().waitFor();
    assert.equal(await list.locator('tbody tr').count(), rows.length);
    await list.locator('select').selectOption('Clear Airway');
    assert.equal(await list.locator('tbody tr').count(), 1);
    assert.match(await list.innerText(), /23:05:00/);
    assert.equal(await list.locator('tbody td').nth(1).innerText(), zh[4]);
    await p.locator('.event-legend').waitFor();
    assert.ok((await p.locator('.event-legend').innerText()).includes(zh[0]));
    const drawn = async (text) => p.waitForFunction((t) => window.draws.includes(t), text);
    await drawn(zh[0]);
    const signal = p.locator('.detail-chart-container canvas');
    await signal.hover();
    await p.waitForFunction(() => window.signals.some((s) => s.includes('气道开放型呼吸暂停 · 12秒')));
    const ring = p.locator('.doughnut-container canvas');
    await ring.scrollIntoViewIfNeeded();
    await p.waitForFunction(() => window.completeRing);
    const { x, y, r } = await p.evaluate(() => window.ring);
    await ring.hover({ position: { x: x + r * 0.52, y: y - r * 0.52 } });
    await p.waitForFunction(() =>
      window.draws.some((s, i) => s === '1' && window.draws[i - 1] === '阻塞性呼吸暂停'),
    );
    console.log('PASS signal event and distribution hover tooltips');
    await lang('English');
    await drawn('Obstructive');
    await p.evaluate(() => (window.draws = []));
    await lang('简体中文');
    await drawn(zh[1]);
    await p.goto(base + '/sessions');
    await p.locator('.session-table th').first().waitFor();
    assert.deepEqual(
      (await p.locator('.session-table th').allTextContents()).slice(5, 9),
      zh.slice(0, 4),
    );
    await lang('English');
    await p.getByRole('columnheader', { name: 'OA', exact: true }).waitFor();
    assert.deepEqual((await p.locator('.session-table th').allTextContents()).slice(5, 9), [
      'OA',
      'CA',
      'H',
      'RERA',
    ]);
    await lang('简体中文');
    await p.goto(base + '/dashboard');
    const dot = p.locator('.dot.pick[aria-label*="气道开放型呼吸暂停"]');
    await dot.hover();
    await p.locator('.ev-pick').filter({ hasText: zh[4] }).waitFor();
    assert.ok(await p.locator('.dot.pick[aria-label*="中枢性呼吸暂停"]').count());
    console.log('PASS session headers and separate dashboard event hover labels');
    assert.deepEqual(errors, []);
    console.log('PASS night list, raw filter, shifted time, signal legend and translated doughnut');
  } catch (e) {
    console.error(p.url(), (await p.locator('body').innerText()).slice(0, 850));
    throw e;
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
