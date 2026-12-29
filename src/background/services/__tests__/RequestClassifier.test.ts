import { isApiRequest, passesUserFilters, hasApiContentType, isAuthenticationRelated } from '../RequestClassifier';

describe('RequestClassifier', () => {
  describe('isApiRequest', () => {
    it('treats XHR/Fetch as API calls', () => {
      expect(isApiRequest('https://x.com/anything', 'XHR')).toBe(true);
      expect(isApiRequest('https://x.com/anything', 'Fetch')).toBe(true);
    });

    it('rejects static assets and analytics/tracking', () => {
      expect(isApiRequest('https://x.com/app.js', 'Other')).toBe(false);
      expect(isApiRequest('https://x.com/logo.png', 'Other')).toBe(false);
      expect(isApiRequest('https://www.google-analytics.com/collect', 'Other')).toBe(false);
    });

    it('does NOT treat a .json endpoint as a static .js asset', () => {
      // Regression: `.js` is a substring of `.json`; a JSON XHR must still be captured.
      expect(isApiRequest('https://x.com/data.json', 'XHR')).toBe(true);
    });

    it('accepts strong API URL patterns without XHR/Fetch', () => {
      expect(isApiRequest('https://x.com/api/v1/users', 'Other')).toBe(true);
      expect(isApiRequest('https://x.com/graphql', 'Other')).toBe(true);
    });

    it('accepts by API content-type', () => {
      expect(isApiRequest('https://x.com/thing', 'Other', { headers: { 'content-type': 'application/json' } })).toBe(true);
    });

    it('requires two weak signals otherwise', () => {
      // One weak signal (.json) alone is not enough.
      expect(isApiRequest('https://x.com/data.json', 'Other')).toBe(false);
      // .json (weak pattern) + POST (non-GET method) = two signals.
      expect(isApiRequest('https://x.com/data.json', 'Other', { method: 'POST' })).toBe(true);
    });
  });

  describe('hasApiContentType', () => {
    it('detects JSON accept/content-type', () => {
      expect(hasApiContentType({ 'content-type': 'application/json' })).toBe(true);
      expect(hasApiContentType({ Accept: 'application/vnd.api+json' })).toBe(true);
      expect(hasApiContentType({ 'content-type': 'text/html' })).toBe(false);
    });
  });

  describe('isAuthenticationRelated', () => {
    it('flags auth URLs, headers, and query params', () => {
      expect(isAuthenticationRelated('https://x.com/login')).toBe(true);
      expect(isAuthenticationRelated('https://x.com/x', { headers: { authorization: 'Bearer z' } })).toBe(true);
      expect(isAuthenticationRelated('https://x.com/x?access_token=z')).toBe(true);
      expect(isAuthenticationRelated('https://x.com/products')).toBe(false);
    });
  });

  describe('passesUserFilters', () => {
    it('allows everything when no filtering is configured', () => {
      expect(passesUserFilters('https://x.com/api', 'XHR', undefined)).toBe(true);
    });

    it('excludes matching domains (incl. subdomains)', () => {
      const f: any = { excludeDomains: ['ads.com'], includeDomains: [], includeTypes: [] };
      expect(passesUserFilters('https://ads.com/x', 'XHR', f)).toBe(false);
      expect(passesUserFilters('https://sub.ads.com/x', 'XHR', f)).toBe(false);
      expect(passesUserFilters('https://api.com/x', 'XHR', f)).toBe(true);
    });

    it('restricts to includeDomains when set', () => {
      const f: any = { excludeDomains: [], includeDomains: ['api.com'], includeTypes: [] };
      expect(passesUserFilters('https://api.com/x', 'XHR', f)).toBe(true);
      expect(passesUserFilters('https://other.com/x', 'XHR', f)).toBe(false);
    });

    it('restricts to includeTypes when set', () => {
      const f: any = { excludeDomains: [], includeDomains: [], includeTypes: ['XHR'] };
      expect(passesUserFilters('https://api.com/x', 'XHR', f)).toBe(true);
      expect(passesUserFilters('https://api.com/x', 'WebSocket', f)).toBe(false);
    });
  });
});
