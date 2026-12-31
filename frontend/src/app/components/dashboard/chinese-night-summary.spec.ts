import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chineseNightSummary } from './chinese-night-summary.ts';
import { nightPressure } from './pressure-source.ts';
import type { DashboardData } from '../../models/session.model';
const night = (data: Partial<DashboardData['latest_night']> = {}) => ({ date: '2025-01-01', ahi: '2.30', usage_hours: '6.50', leak_avg: '8.1', compliance_pct: '', therapy_mode: '1', sleep_index: null, sleep_index_band: null, ...data });
const texts = (lines: ReturnType<typeof chineseNightSummary>) => lines.map(x => x.text).join('\n');
test('Chinese summary uses measured duration, AHI, precise event names, pressure and leak', () => {
  const s = texts(chineseNightSummary(night(), { duration_minutes: 390, therapy_press_50: 8.1, therapy_press_95: 10.2, leak_95: 14.0 },
    [{ event_type: 'Obstructive' }, { event_type: 'Apnea' }, { event_type: 'Clear Airway' }, { event_type: 'Hypopnea' }, { event_type: 'RERA' }],
    { spo2: [96, 0, null, 98], heart_rate: [60, 0, 70] }, 4, nightPressure({therapy_press_50: 8.1, therapy_press_95: 10.2})));
  assert.match(s, /6 小时 30 分钟/); assert.match(s, /AHI）为 2\.30/);
  assert.match(s, /阻塞性呼吸暂停 1 次/); assert.match(s, /气道通畅型呼吸暂停 1 次/); assert.match(s, /低通气 1 次/);
  assert.match(s, /RERA） 1 次/); assert.match(s, /治疗压力：中位数（P50）8\.1/);
  assert.match(s, /漏气量第 95 百分位（P95）14\.0/); assert.match(s, /97\.0%/); assert.match(s, /65 次\/分/);
});
test('mask pressure is clearly distinguished; missing or zero SpO2 never becomes a result', () => {
  const s = texts(chineseNightSummary(night({ leak_avg: '' }), { mask_press_50: 6.5 }, [], { spo2: [0, null, 255], heart_rate: [0, null] }, 8, nightPressure({mask_press_50: 6.5})));
  assert.match(s, /面罩测得压力/); assert.doesNotMatch(s, /治疗压力：/);
  assert.match(s, /没有有效的血氧或脉率/); assert.doesNotMatch(s, /0\.0%/);
  assert.doesNotMatch(s, /漏气量第 95 百分位/); assert.doesNotMatch(s, /低通气 0 次/);
});
test('zero AHI is valid only when a therapy duration exists, and apnea-only index is not graded', () => {
  const real = texts(chineseNightSummary(night({ ahi: '0', index_kind: 'ungraded' }), null, [], null, 4));
  assert.match(real, /呼吸暂停指数（非 AHI）为 0\.00/);
  const missing = texts(chineseNightSummary(night({ ahi: '0', usage_hours: '0', leak_avg: '0' }), null, null, null, 4));
  assert.doesNotMatch(missing, /为 0\.00/); assert.match(missing, /没有可确认的事件指数/);
});
test('summary-only machine record does not infer pressure/leak units or AHI', () => {
  const s = texts(chineseNightSummary(night({ index_source: 'prisma_ble', ahi: '0' }), { leak_95: 5 }, [], null, 4));
  assert.match(s, /未提供 AHI/); assert.doesNotMatch(s, /漏气量 5\.0/);
  assert.equal(chineseNightSummary(null, null, null, null, 4).length, 0);
});
test('manufacturer and calculated index are distinct, without inventing a QR report', () => {
  const s = texts(chineseNightSummary(night({ ahi: '4.25', ahi_str: '3.8', index_source: 'computed' }), null, [], null, 4));
  assert.match(s, /HMS-CPAP 计算的/); assert.match(s, /呼吸机每日摘要记录的 AHI 为 3\.80/);
});
