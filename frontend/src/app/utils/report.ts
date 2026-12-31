export function writerKey(row: {writer?: string; source?: string}): string {
  const writer = row.writer ?? row.source;
  return 'report.' + (writer && ['llm', 'builtin', 'template'].includes(writer) ? writer : 'unknown');
}

export function reportError(reason: string, translate: (key: string) => string): string {
  if (/^HTTP [1-5]\d\d$/.test(reason)) return reason;
  const key = 'report.' + (reason === 'language' ? 'lang' : reason);
  const message = translate(key);
  return message && message !== key ? message : translate('report.unavailable');
}
