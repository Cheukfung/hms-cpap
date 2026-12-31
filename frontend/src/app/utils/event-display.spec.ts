import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventLabel, eventDetails, eventDuration } from './event-display.ts';

function page(name: string, lang = 'zh-CN') {
  return JSON.parse(
    readFileSync(new URL('../i18n/pages/' + name + '.' + lang + '.json', import.meta.url), 'utf8'),
  );
}
const dictionary = { ...page('events'), ...page('sessionDetail') };
function tr(key: string) {
  const result = key.split('.').reduce((obj, part) => obj[part], dictionary);
  assert.equal(typeof result, 'string', key);
  return result;
}
const detail = (raw: string | null) => eventDetails(raw, tr, true);

test('event translations have matching keys in every locale', () => {
  for (const lang of ['en', 'fr', 'es', 'de', 'hu', 'pt']) {
    for (const [name, section] of [
      ['events', 'display'],
      ['sessionDetail', 'eventType'],
    ]) {
      assert.deepEqual(
        Object.keys(page(name, lang)[name][section]).sort(),
        Object.keys(dictionary[name][section]).sort(),
      );
    }
  }
});

test('classification stays distinct even for device aliases', () => {
  for (const [raw, expected] of [
    ['Clear Airway', '气道开放型呼吸暂停'],
    [' CLEAR_AIRWAY ', '气道开放型呼吸暂停'],
    ['Central', '中枢性呼吸暂停'],
    ['Obstructive', '阻塞性呼吸暂停'],
    ['Apnea', '未分类呼吸暂停'],
    ['RERA', '呼吸努力相关觉醒（RERA）'],
    ['CSR', '潮式呼吸（CSR）'],
    ['Hypopnea', '低通气'],
    ['Desaturation', '血氧下降'],
    ['Periodic Breathing', '周期性呼吸'],
    ['Other', '其他'],
    ['Flow Limitation', '气流受限'],
    ['Large Leak', '大漏气'],
    ['Vibratory Snore', '振动性鼾声'],
  ]) {
    assert.equal(eventLabel(raw, tr, true), expected);
    assert.equal(eventLabel(raw, tr, false), raw);
  }
  assert.equal(
    eventLabel('Central', (k) => k, false, true),
    'sessionDetail.eventType.central',
  );
});

test('device details translate complete phrases and retain event ID', () => {
  assert.equal(detail('BMC apnea, not classified by the machine'), 'BMC 呼吸暂停（设备未分类）');
  assert.equal(detail('central hypopnea'), '中枢性低通气');
  assert.equal(detail('Obstructive hypopnea'), '阻塞性低通气');
  assert.equal(detail('prisma RespEventID 1230 (therapy start)'), 'prisma RespEventID 1230（治疗开始）');
  assert.equal(
    detail('{"event_id":"001","subtype":"central hypopnea"}'),
    '事件编号：001，亚型：中枢性低通气',
  );
  assert.equal(detail('{"nadir":91.5,"depth":0}'), '最低血氧饱和度：91.5%，血氧下降幅度：0 个百分点');
  assert.equal(eventDuration(65, tr, true), '1分5秒');
  assert.equal(eventDuration(-1, tr, true), '-');
});

test('unrecognized details are preserved and other locales keep the old format', () => {
  for (const raw of [
    '__proto__',
    'Vendor apnea (99)',
    '<img onerror="x">',
    '{"invalid"',
    '{"x":1}',
    '{"source":{"id":42}}',
  ]) {
    assert.equal(detail(raw), raw);
    assert.equal(eventLabel(raw, tr, true), raw);
  }
  assert.equal(detail(null), '');
  assert.equal(eventDetails('central hypopnea', tr, false), 'central hypopnea');
  assert.equal(eventDetails('{"nadir":89,"depth":4}', tr, false), 'nadir: 89, depth: 4');
});
