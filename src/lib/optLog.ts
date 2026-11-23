/**
 * OpenPrintTag debug logging. In dev builds (`__DEV__`), console output from
 * the dev client streams to the `expo start` terminal, so these lines show up
 * on the dev server. Silent in preview/production builds.
 */
import { toHex, type InspectReport } from './openPrintTagInspect';

declare const __DEV__: boolean;
const enabled = typeof __DEV__ !== 'undefined' && __DEV__;

export function optLog(event: string, details?: Record<string, unknown>): void {
  if (!enabled) return;
  const parts = Object.entries(details ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`);
  console.log(`[OPT] ${event}${parts.length ? ' ' + parts.join(' ') : ''}`);
}

export function optLogHex(label: string, bytes: Uint8Array | number[]): void {
  if (!enabled) return;
  console.log(`[OPT] ${label} (${bytes.length} B)\n${toHex(bytes)}`);
}

export function optLogReport(label: string, report: InspectReport): void {
  if (!enabled) return;
  const lines = [`[OPT] ${label}: payload ${report.payloadSize} B`];
  for (const r of report.regions) {
    lines.push(
      `  ${r.name} @${r.offset} ${r.used ?? '?'}/${r.size} B: ` +
        r.fields.map((f) => `${f.name}(${f.key})=${f.display} <${f.encoding}>`).join(', '),
    );
  }
  for (const i of report.issues) lines.push(`  ${i.severity.toUpperCase()}: ${i.message}`);
  console.log(lines.join('\n'));
}

export function optLogError(event: string, err: unknown, errorType?: string | null): void {
  if (!enabled) return;
  const e = err as { message?: string; code?: unknown; constructor?: { name?: string } };
  const type =
    errorType ?? (e?.constructor?.name && e.constructor.name !== 'Object' ? e.constructor.name : typeof err);
  let json = '';
  try {
    json = JSON.stringify(err, Object.getOwnPropertyNames(err ?? {}));
  } catch {
    /* ignore */
  }
  console.warn(
    `[OPT] ${event} FAILED: type=${type} message=${JSON.stringify(e?.message ?? String(err))}` +
      (e?.code != null ? ` code=${String(e.code)}` : '') +
      (json && json !== '{}' ? ` raw=${json}` : ''),
  );
}
