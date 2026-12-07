import { parseCorsOrigins } from './cors.util';

describe('parseCorsOrigins', () => {
  it('defaults to * when unset or empty', () => {
    expect(parseCorsOrigins(undefined)).toBe('*');
    expect(parseCorsOrigins('  ')).toBe('*');
    expect(parseCorsOrigins(' , ')).toBe('*');
  });

  it('returns a single origin as a string', () => {
    expect(parseCorsOrigins('https://grh-rh.vercel.app')).toBe(
      'https://grh-rh.vercel.app',
    );
  });

  it('splits, trims and drops empty entries in a list', () => {
    expect(
      parseCorsOrigins(
        ' https://grh-rh.vercel.app , https://hr-frontend-neon.vercel.app , ',
      ),
    ).toEqual([
      'https://grh-rh.vercel.app',
      'https://hr-frontend-neon.vercel.app',
    ]);
  });

  it('keeps * as a wildcard', () => {
    expect(parseCorsOrigins('*,https://example.com')).toBe('*');
  });
});
