import { NetworkRequest } from '@/types';
import { holdsNumericSecret, isSensitiveKey } from './sensitiveKeys';

const MASK = '***MASKED***';
/** Kept, so generated tests know how to send the credential. */
const AUTH_SCHEME = /^(Bearer|Basic|Token|JWT|ApiKey|Digest)\s+/i;
/** JSON.parse would round these, and an id that changed can't be matched to later requests. */
const LONG_NUMBER = /([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g;
const FORM_BODY = /^[^\s=&{}<>"]+=[^\s{}<>"]*$/;

export class DataMaskingService {
  private static instance: DataMaskingService;

  // Patterns for sensitive data detection
  private patterns = {
    email: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    // Require phone-like structure with separators so plain numeric IDs
    // (order numbers, timestamps) aren't over-masked.
    phone: /(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g,
    ssn: /\d{3}-\d{2}-\d{4}/g,
    creditCard: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    apiKey: /(api[_-]?key|apikey|api_secret|access[_-]?token|auth[_-]?token|authentication[_-]?token|bearer)\s*[:=]\s*["']?[a-zA-Z0-9\-._~+/]{20,}["']?/gi,
    password: /(password|passwd|pwd|pass)\s*[:=]\s*["']?[^"'\s]{6,}["']?/gi,
    jwt: /eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g,
    ipAddress: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    uuid: /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi,
    // Well-known opaque secret formats that carry no surrounding key= context
    // (so the apiKey pattern above misses them). Conservative, low false-positive.
    opaqueSecret: /\b(sk-[a-zA-Z0-9]{20,}|sk-proj-[a-zA-Z0-9_-]{20,}|sk-ant-[a-zA-Z0-9_-]{20,}|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{50,}|xox[baprs]-[a-zA-Z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|glpat-[a-zA-Z0-9_-]{20})\b/g,
  };

  private customPatterns: RegExp[] = [];

  private constructor() {}

  static getInstance(): DataMaskingService {
    if (!DataMaskingService.instance) {
      DataMaskingService.instance = new DataMaskingService();
    }
    return DataMaskingService.instance;
  }

  /** Replaces the user's patterns, so removed ones stop applying. */
  setCustomPatterns(patterns: string[]): void {
    this.customPatterns = [];
    patterns.forEach((pattern) => this.addCustomPattern(pattern));
  }

  addCustomPattern(pattern: string): void {
    try {
      this.customPatterns.push(new RegExp(pattern, 'gi'));
    } catch {
      console.error('Invalid regex pattern:', pattern);
    }
  }

  maskRequest(request: NetworkRequest, options?: MaskingOptions): NetworkRequest {
    const maskedRequest = { ...request };

    // Mask URL parameters
    maskedRequest.url = this.maskUrl(request.url, options);

    // Mask headers
    if (request.requestHeaders) {
      maskedRequest.requestHeaders = this.maskHeaders(request.requestHeaders, options);
    }

    if (request.responseHeaders) {
      maskedRequest.responseHeaders = this.maskHeaders(request.responseHeaders, options);
    }

    // Mask request body
    if (request.requestBody) {
      maskedRequest.requestBody = this.maskBody(request.requestBody, options);
    }

    // Mask response body
    if (request.responseBody) {
      maskedRequest.responseBody = this.maskBody(request.responseBody, options);
    }

    return maskedRequest;
  }

  private maskUrl(url: string, options?: MaskingOptions): string {
    try {
      const urlObj = new URL(url);

      // Mask query parameters
      const params = new URLSearchParams(urlObj.search);
      const maskedParams = new URLSearchParams();

      params.forEach((value, key) => {
        if (isSensitiveKey(key)) {
          maskedParams.append(key, '***MASKED***');
        } else {
          maskedParams.append(key, this.maskSensitiveData(value, options));
        }
      });

      urlObj.search = maskedParams.toString();

      // Mask PII embedded in path segments (e.g. /users/john@example.com,
      // /accounts/123-45-6789) — decode per segment so pattern matching sees
      // the raw value, then re-encode. Previously only the query was masked.
      if (urlObj.pathname && urlObj.pathname !== '/') {
        urlObj.pathname = urlObj.pathname
          .split('/')
          .map(seg => {
            if (!seg) return seg;
            let decoded = seg;
            try { decoded = decodeURIComponent(seg); } catch { /* keep raw */ }
            const masked = this.maskSensitiveData(decoded, options);
            return masked === decoded ? seg : encodeURIComponent(masked);
          })
          .join('/');
      }

      return urlObj.toString();
    } catch {
      return this.maskSensitiveData(url, options);
    }
  }

  private maskHeaders(
    headers: Record<string, string>,
    options?: MaskingOptions
  ): Record<string, string> {
    const maskedHeaders: Record<string, string> = {};

    Object.entries(headers).forEach(([key, value]) => {
      if (!isSensitiveKey(key)) maskedHeaders[key] = this.maskSensitiveData(value, options);
      else maskedHeaders[key] = `${String(value).match(AUTH_SCHEME)?.[0] ?? ''}${MASK}`;
    });

    return maskedHeaders;
  }

  private maskBody(body: unknown, options?: MaskingOptions): unknown {
    if (typeof body !== 'string') return this.maskValue(body, options);
    const text = body.trim();
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(text.replace(LONG_NUMBER, '$1"@long:$2"'));
        return JSON.stringify(this.maskValue(parsed, options)).replace(/"@long:(-?\d+)"/g, '$1');
      } catch {
        return this.maskSensitiveData(body, options);
      }
    }
    if (FORM_BODY.test(text)) {
      const fields = new URLSearchParams();
      new URLSearchParams(text).forEach((value, key) => fields.append(key, isSensitiveKey(key) ? MASK : this.maskSensitiveData(value, options)));
      return fields.toString();
    }
    return this.maskSensitiveData(body, options);
  }

  /** Masks by field name and by pattern. Types stay the same, so structure can still be learned. */
  private maskValue(value: unknown, options?: MaskingOptions, key = '', secret = false): unknown {
    const hide = secret || (key !== '' && isSensitiveKey(key));
    if (Array.isArray(value)) return value.map((item) => this.maskValue(item, options, key, hide));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, this.maskValue(item, options, name, hide)]));
    }
    if (typeof value === 'number') return holdsNumericSecret(key) && hide ? 0 : value;
    if (typeof value !== 'string') return value;
    // An empty secret has nothing to hide, and that it was empty can matter.
    if (hide) return value === '' ? value : MASK;
    return this.maskSensitiveData(value, options);
  }

  private maskSensitiveData(text: string, options?: MaskingOptions): string {
    if (!text || typeof text !== 'string') return text;

    let masked = text;

    // Apply default patterns
    if (options?.maskEmails !== false) {
      masked = masked.replace(this.patterns.email, '***EMAIL***');
    }

    if (options?.maskPhones !== false) {
      masked = masked.replace(this.patterns.phone, '***PHONE***');
    }

    if (options?.maskSSN !== false) {
      masked = masked.replace(this.patterns.ssn, '***SSN***');
    }

    if (options?.maskCreditCards !== false) {
      masked = masked.replace(this.patterns.creditCard, '***CARD***');
    }

    if (options?.maskApiKeys !== false) {
      masked = masked.replace(this.patterns.apiKey, '$1=***API_KEY***');
    }

    if (options?.maskPasswords !== false) {
      masked = masked.replace(this.patterns.password, '$1=***PASSWORD***');
    }

    if (options?.maskJWT !== false) {
      masked = masked.replace(this.patterns.jwt, '***JWT***');
    }

    // Well-known secret token formats are always masked when token masking is on.
    if (options?.maskApiKeys !== false) {
      masked = masked.replace(this.patterns.opaqueSecret, '***SECRET***');
    }

    if (options?.maskIPs !== false) {
      masked = masked.replace(this.patterns.ipAddress, (match) => {
        // Don't mask localhost
        if (match === '127.0.0.1' || match === '0.0.0.0') return match;
        return '***IP***';
      });
    }

    if (options?.maskUUIDs !== false) {
      masked = masked.replace(this.patterns.uuid, '***UUID***');
    }

    // Apply custom patterns
    this.customPatterns.forEach(pattern => {
      masked = masked.replace(pattern, '***CUSTOM***');
    });

    return masked;
  }

  detectSensitiveData(text: string): SensitiveDataReport {
    const report: SensitiveDataReport = {
      hasSensitiveData: false,
      types: [],
      count: 0,
      locations: [],
    };

    const checks = [
      { pattern: this.patterns.email, type: 'email' },
      { pattern: this.patterns.phone, type: 'phone' },
      { pattern: this.patterns.ssn, type: 'ssn' },
      { pattern: this.patterns.creditCard, type: 'creditCard' },
      { pattern: this.patterns.apiKey, type: 'apiKey' },
      { pattern: this.patterns.password, type: 'password' },
      { pattern: this.patterns.jwt, type: 'jwt' },
      { pattern: this.patterns.uuid, type: 'uuid' },
      { pattern: this.patterns.opaqueSecret, type: 'secret' },
    ];

    checks.forEach(({ pattern, type }) => {
      const matches = text.match(pattern);
      if (matches) {
        report.hasSensitiveData = true;
        report.types.push(type);
        report.count += matches.length;
        
        matches.forEach(match => {
          const index = text.indexOf(match);
          report.locations.push({
            type,
            start: index,
            end: index + match.length,
            preview: this.getPreview(text, index, match.length),
          });
        });
      }
    });

    return report;
  }

  private getPreview(text: string, index: number, length: number): string {
    const contextLength = 20;
    const start = Math.max(0, index - contextLength);
    const end = Math.min(text.length, index + length + contextLength);
    
    let preview = text.substring(start, end);
    if (start > 0) preview = '...' + preview;
    if (end < text.length) preview = preview + '...';
    
    return preview;
  }
}

interface MaskingOptions {
  maskEmails?: boolean;
  maskPhones?: boolean;
  maskSSN?: boolean;
  maskCreditCards?: boolean;
  maskApiKeys?: boolean;
  maskPasswords?: boolean;
  maskJWT?: boolean;
  maskIPs?: boolean;
  maskUUIDs?: boolean;
}

interface SensitiveDataReport {
  hasSensitiveData: boolean;
  types: string[];
  count: number;
  locations: Array<{
    type: string;
    start: number;
    end: number;
    preview: string;
  }>;
}