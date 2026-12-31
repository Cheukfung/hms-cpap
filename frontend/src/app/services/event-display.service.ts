import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { eventDetails, eventDuration, eventLabel } from '../utils/event-display';

@Injectable({ providedIn: 'root' })
export class EventDisplay {
  private t = inject(TranslateService);
  private tr = (key: string): string => this.t.instant(key);
  get chinese(): boolean { return this.t.getCurrentLang() === 'zh-CN'; }

  type(raw: string, original = raw): string {
    return this.chinese ? eventLabel(raw, this.tr, true) : original;
  }

  legend(raw: string): string { return eventLabel(raw, this.tr, this.chinese, true); }
  details(raw: string | null): string { return eventDetails(raw, this.tr, this.chinese); }
  duration(value: string | number | null): string { return eventDuration(value, this.tr, this.chinese); }
}
