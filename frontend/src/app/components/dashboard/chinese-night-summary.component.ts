import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { DashboardData, OximetryData, SessionEvent } from '../../models/session.model';
import { nightPressure } from './pressure-source';
import { chineseNightSummary, type ChineseSummaryLine } from './chinese-night-summary';

@Component({
  selector: 'app-chinese-night-summary',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="night-summary" aria-label="中文治疗数据摘要">
      <div class="summary-heading"><i class="fa-regular fa-clipboard" aria-hidden="true"></i> 当晚治疗数据摘要</div>
      <p class="summary-note">根据已导入的记录自动整理 · 本地生成 · 非 AI 推断</p>
      <div class="summary-line" *ngFor="let item of lines">
        <strong>{{ item.label }}</strong>
        <p>{{ item.text }}</p>
      </div>
      <p class="summary-note" *ngIf="!lines.length">暂无该晚的治疗记录。</p>
      <p class="summary-foot">数据会随导入更新。本摘要仅用于了解记录，不用于诊断或调整治疗设置。</p>
    </section>
  `,
  styles: [`
    .night-summary { background: #1e1e2f; border: 1px solid #333; border-radius: 12px; padding: 1.25rem; box-sizing: border-box; }
    .summary-heading { color: #e0e0e0; font-size: 1rem; font-weight: 600; }
    .summary-heading i { color: #64b5f6; margin-right: .25rem; }
    .summary-note, .summary-foot { color: #aaa; font-size: .78rem; line-height: 1.55; margin: .35rem 0 .8rem; }
    .summary-line { padding: .62rem 0; border-top: 1px solid #383848; }
    .summary-line strong { color: #cbd5e1; font-size: .86rem; }
    .summary-line p { margin: .25rem 0 0; color: #d0d0d0; font-size: .86rem; line-height: 1.65; overflow-wrap: anywhere; }
    .summary-foot { margin: .65rem 0 0; }
  `]
})
export class ChineseNightSummaryComponent implements OnChanges {
  @Input() night: DashboardData['latest_night'] | null | undefined;
  @Input() daily: Record<string, unknown> | null = null;
  @Input() events: SessionEvent[] | null = null;
  @Input() oximetry: OximetryData | null = null;
  @Input() usageTarget = 4;
  lines: ChineseSummaryLine[] = [];
  ngOnChanges(): void {
    this.lines = chineseNightSummary(this.night, this.daily, this.events, this.oximetry, this.usageTarget, nightPressure(this.daily));
  }
}
