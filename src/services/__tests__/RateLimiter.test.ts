import { RateLimiter } from '../rateLimit/RateLimiter';

describe('RateLimiter', () => {
  let rateLimiter: RateLimiter;

  beforeEach(() => {
    rateLimiter = RateLimiter.getInstance();
    rateLimiter.reset();
  });

  describe('checkLimit', () => {
    it('should allow requests within rate limit', async () => {
      const provider = 'openai';

      for (let i = 0; i < 5; i++) {
        const allowed = await rateLimiter.checkLimit(provider);
        expect(allowed).toBe(true);
      }
    });

    it('should block requests exceeding rate limit', async () => {
      const provider = 'openai';

      // Exhaust the rate limit (60 requests for OpenAI)
      for (let i = 0; i < 60; i++) {
        await rateLimiter.checkLimit(provider);
      }

      // Next request should be blocked
      const allowed = await rateLimiter.checkLimit(provider);
      expect(allowed).toBe(false);
    });

    it('should use different limits for different providers', async () => {
      const openaiRemaining = rateLimiter.getRemainingRequests('openai');
      const anthropicRemaining = rateLimiter.getRemainingRequests('anthropic');

      expect(openaiRemaining).toBe(60);
      expect(anthropicRemaining).toBe(50);
    });
  });

  describe('getRemainingRequests', () => {
    it('should return correct remaining requests', async () => {
      const provider = 'gemini';

      expect(rateLimiter.getRemainingRequests(provider)).toBe(60);

      await rateLimiter.checkLimit(provider);
      expect(rateLimiter.getRemainingRequests(provider)).toBe(59);

      await rateLimiter.checkLimit(provider);
      expect(rateLimiter.getRemainingRequests(provider)).toBe(58);
    });
  });

  describe('waitForSlot', () => {
    it('should wait for available slot when rate limited', async () => {
      jest.useFakeTimers();

      const provider = 'local';

      // Exhaust rate limit (100 for local)
      for (let i = 0; i < 100; i++) {
        await rateLimiter.checkLimit(provider);
      }

      // Should be rate limited now
      expect(await rateLimiter.checkLimit(provider)).toBe(false);

      // Start waiting for slot
      const waitPromise = rateLimiter.waitForSlot(provider);

      // Fast forward time
      jest.advanceTimersByTime(60000);

      // Should resolve after time passes
      await expect(waitPromise).resolves.toBeUndefined();

      jest.useRealTimers();
    });
  });

  describe('reset', () => {
    it('should reset rate limits for specific provider', async () => {
      const provider = 'openai';

      // Use some requests
      for (let i = 0; i < 10; i++) {
        await rateLimiter.checkLimit(provider);
      }

      expect(rateLimiter.getRemainingRequests(provider)).toBe(50);

      // Reset the provider
      rateLimiter.reset(provider);

      expect(rateLimiter.getRemainingRequests(provider)).toBe(60);
    });

    it('should reset all rate limits when no provider specified', async () => {
      // Use requests for multiple providers
      await rateLimiter.checkLimit('openai');
      await rateLimiter.checkLimit('anthropic');
      await rateLimiter.checkLimit('gemini');

      expect(rateLimiter.getRemainingRequests('openai')).toBe(59);
      expect(rateLimiter.getRemainingRequests('anthropic')).toBe(49);
      expect(rateLimiter.getRemainingRequests('gemini')).toBe(59);

      // Reset all
      rateLimiter.reset();

      expect(rateLimiter.getRemainingRequests('openai')).toBe(60);
      expect(rateLimiter.getRemainingRequests('anthropic')).toBe(50);
      expect(rateLimiter.getRemainingRequests('gemini')).toBe(60);
    });
  });
});