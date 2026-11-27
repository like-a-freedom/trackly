// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect } from 'vitest';
import { parseJwt } from '../pkce';

describe('pkce', () => {
    describe('parseJwt', () => {
        it('parses a valid JWT payload', () => {
            // Minimal JWT: header.payload.signature
            const payload = { sub: '123', exp: 9999999999 };
            const encoded = btoa(JSON.stringify(payload));
            const token = `header.${encoded}.signature`;
            const result = parseJwt(token);
            expect(result).toEqual(payload);
        });

        it('returns null for invalid tokens', () => {
            expect(parseJwt('invalid')).toBeNull();
            expect(parseJwt('')).toBeNull();
        });
    });
});
