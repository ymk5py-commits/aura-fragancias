/**
 * Avisos de la Content-Security-Policy en modo de prueba (Report-Only).
 * El navegador manda un JSON cada vez que algo "se habría bloqueado"; acá se lo reduce a una línea
 * corta y sin datos personales para leerla en los registros del servidor.
 */
export interface CspViolation {
  directive: string;
  blocked: string;
  page: string;
  source: string;
  line: number;
}

const MAX_FIELD = 200;
const MAX_REPORTS = 10;
// Extensiones del navegador (bloqueadores, traductores…) generan avisos que no son del sitio.
const EXTENSION_SCHEME = /^(?:chrome|moz|safari|safari-web|ms-browser)-extension:/i;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Quita parámetros y fragmento (pueden llevar datos de la persona) y recorta. */
function clean(value: string): string {
  const short = value.slice(0, 2000);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(short)) return short.slice(0, MAX_FIELD); // 'inline', 'eval', 'data', 'blob'…
  try {
    const url = new URL(short);
    // No url.origin: para esquemas como chrome-extension:// devuelve "null" y se perdería de dónde viene.
    return `${url.protocol}//${url.host}${url.pathname}`.slice(0, MAX_FIELD);
  } catch {
    return short.slice(0, MAX_FIELD);
  }
}

function fromLegacy(report: Record<string, unknown>): CspViolation {
  return {
    directive: text(report['effective-directive'] || report['violated-directive']).split(' ')[0].slice(0, 60),
    blocked: clean(text(report['blocked-uri'])),
    page: clean(text(report['document-uri'])),
    source: clean(text(report['source-file'])),
    line: Number.isFinite(report['line-number']) ? Number(report['line-number']) : 0,
  };
}

function fromModern(body: Record<string, unknown>): CspViolation {
  return {
    directive: text(body.effectiveDirective || body.violatedDirective).split(' ')[0].slice(0, 60),
    blocked: clean(text(body.blockedURL)),
    page: clean(text(body.documentURL)),
    source: clean(text(body.sourceFile)),
    line: Number.isFinite(body.lineNumber) ? Number(body.lineNumber) : 0,
  };
}

/** Acepta los dos formatos: `report-uri` ({"csp-report": {...}}) y `report-to` (lista de {type, body}). */
export function parseCspReports(body: unknown): CspViolation[] {
  const found: CspViolation[] = [];
  const items = Array.isArray(body) ? body : [body];
  for (const item of items.slice(0, MAX_REPORTS)) {
    if (!isRecord(item)) continue;
    if (isRecord(item['csp-report'])) found.push(fromLegacy(item['csp-report']));
    else if (item.type === 'csp-violation' && isRecord(item.body)) found.push(fromModern(item.body));
  }
  return found;
}

export function isExtensionNoise(violation: Pick<CspViolation, 'blocked' | 'source'>): boolean {
  return EXTENSION_SCHEME.test(violation.blocked) || EXTENSION_SCHEME.test(violation.source);
}

/** Una línea por aviso; JSON.stringify escapa saltos de línea, así nadie puede falsificar líneas del registro. */
export function describeViolation(violation: CspViolation): string {
  return `[csp-report] ${JSON.stringify(violation)}`;
}
