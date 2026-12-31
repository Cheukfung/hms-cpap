import type { DashboardData, OximetryData, SessionEvent } from '../../models/session.model';
import type { NightPressure } from './pressure-source';

type Night = DashboardData['latest_night'];
type Daily = Record<string, unknown>;
export interface ChineseSummaryLine { label: string; text: string; }

function numberOf(v: unknown, allowZero = true): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) && (allowZero ? n >= 0 : n > 0) ? n : null;
}
function one(n: number) { return n.toFixed(1); }
function duration(minutes: number): string {
  const rounded = Math.round(minutes);
  const h = Math.floor(rounded / 60), m = rounded % 60;
  return h ? `${h} 小时${m ? ` ${m} 分钟` : ''}` : `${m} 分钟`;
}
function mean(values: unknown[] | undefined, max: number): number | null {
  const measured = (values || []).flatMap(v => {
    const n = numberOf(v, false);
    return n !== null && n <= max ? [n] : [];
  });
  return measured.length ? measured.reduce((a, b) => a + b, 0) / measured.length : null;
}

// A transparent, deterministic reading of the same night's existing data.
// No severity grades, medical recommendations, inference of missing values,
// LLM calls, or re-scoring. Event names are the parser's labels, not diagnoses.
export function chineseNightSummary(
  night: Night | null | undefined,
  daily: Daily | null,
  events: ReadonlyArray<Pick<SessionEvent, 'event_type'>> | null,
  oximetry: Pick<OximetryData, 'spo2' | 'heart_rate'> | null,
  usageTargetHours: number,
  p: NightPressure | null = null,
): ChineseSummaryLine[] {
  if (!night?.date) return [];
  const lines: ChineseSummaryLine[] = [];
  const rawHours = numberOf(night.usage_hours);
  const fromDaily = numberOf(daily?.['duration_minutes']);
  const mins = fromDaily !== null ? fromDaily : rawHours !== null ? rawHours * 60 : null;
  const source = String(daily?.['index_source'] ?? night.index_source ?? '');
  const summaryOnly = source === 'prisma_ble';
  if (mins !== null && mins > 0) {
    const target = numberOf(usageTargetHours, false);
    const targetText = target === null ? '' : mins >= target * 60
      ? `，已达到设定的每晚 ${target} 小时使用目标` : `，尚未达到设定的每晚 ${target} 小时使用目标`;
    lines.push({ label: '呼吸机使用情况', text: `该晚记录的使用时长为 ${duration(mins)}${targetText}。` });
  } else {
    lines.push({ label: '呼吸机使用情况', text: mins === 0 ? '该晚未记录到有效的呼吸机使用时长。' : '该晚使用时长未记录。' });
  }
  // Do not present a zero as a result when no positive therapy duration exists.
  const ahi = mins !== null && mins > 0 && !summaryOnly ? numberOf(night.ahi) : null;
  const kind = daily?.['index_kind'] ?? night.index_kind;
  const isApneaOnly = kind === 'ungraded';
  if (ahi !== null && (isApneaOnly || kind == null || kind === '' || kind === 'ahi')) {
    const label = isApneaOnly ? '呼吸暂停指数（非 AHI）' : '呼吸暂停低通气指数（AHI）';
    const origin = source === 'str' ? '呼吸机每日摘要记录的' : 'HMS-CPAP 计算的';
    let text = `${origin}${label}为 ${ahi.toFixed(2)} 次/小时。`;
    if (!isApneaOnly && source !== 'str') {
      const machineAhi = numberOf(daily?.['ahi_str'] ?? night.ahi_str);
      if (machineAhi !== null) text += ` 呼吸机每日摘要记录的 AHI 为 ${machineAhi.toFixed(2)} 次/小时。`;
      text += ' 不同厂家的报告可能采用不同的事件统计口径。';
    }
    lines.push({ label: '呼吸事件指数', text });
  } else if (summaryOnly) {
    lines.push({ label: '呼吸事件指数', text: '本次仅有设备蓝牙摘要，未提供 AHI 或呼吸事件明细。' });
  } else {
    lines.push({ label: '呼吸事件指数', text: '该晚没有可确认的事件指数。' });
  }
  // If detailed events are actually present, list only the event types we
  // recognise, without deriving unmeasured classes or adding RERA to AHI.
  if (!summaryOnly && events?.length) {
    const types: [string, string][] = [
      ['Obstructive', '阻塞性呼吸暂停'], ['Central', '中枢性呼吸暂停'],
      ['Clear Airway', '气道通畅型呼吸暂停'], ['Apnea', '未分类呼吸暂停'],
      ['Hypopnea', '低通气'], ['RERA', '呼吸努力相关觉醒（RERA）'],
    ];
    const parts = types.flatMap(([type, label]) => {
      const count = events.filter(e => e.event_type === type).length;
      return count > 0 ? [`${label} ${count} 次`] : [];
    });
    if (parts.length) lines.push({ label: '已记录的事件', text: parts.join('；') + '。事件分类以导入记录为准。' });
  }
  // Never confuse measured mask pressure with the delivered treatment pressure.
  if (p) {
    const name = p.source === 'therapy' ? '治疗压力' : '面罩测得压力';
    const values = [p.p50 > 0 ? `中位数（P50）${one(p.p50)}` : '', p.p95 > 0 ? `第 95 百分位数（P95）${one(p.p95)}` : ''].filter(Boolean);
    if (values.length) lines.push({ label: '压力', text: `${name}：${values.join('，')} cmH₂O。` });
  }
  // Some devices use a different leak unit; zero can be an unsupported channel.
  if (!summaryOnly) {
    // QueryService names the dashboard's P95 `leak_avg` for legacy reasons.
    // It is NOT a mean; never label it as one.
    const p95Leak = numberOf(daily?.['leak_95'], false) ?? numberOf(night.leak_avg, false);
    const p50Leak = numberOf(daily?.['leak_50'], false);
    const leak = [p50Leak !== null ? `漏气量中位数（P50）${one(p50Leak)}` : '', p95Leak !== null ? `漏气量第 95 百分位（P95）${one(p95Leak)}` : ''].filter(Boolean);
    if (leak.length) lines.push({ label: '漏气', text: leak.join('，') + ' L/min。' });
  }
  // Only successful API responses may establish whether a measurement exists.
  if (oximetry !== null) {
    const spo2 = mean(oximetry.spo2, 100), pulse = mean(oximetry.heart_rate, 254);
    const parts = [spo2 !== null ? `平均血氧饱和度 ${one(spo2)}%` : '', pulse !== null ? `平均脉率 ${Math.round(pulse)} 次/分` : ''].filter(Boolean);
    lines.push({ label: '血氧与脉率', text: parts.length ? parts.join('，') + '。' : '该晚没有有效的血氧或脉率采样记录。' });
  }
  return lines;
}
