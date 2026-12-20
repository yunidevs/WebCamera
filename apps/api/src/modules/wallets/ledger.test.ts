import { describe, expect, it } from 'vitest';
import { completeBillableMinutes } from './ledger.js';

describe('server billing intervals', () => {
  it('bills only complete elapsed minutes', () => {
    expect(completeBillableMinutes(59)).toBe(0);
    expect(completeBillableMinutes(60)).toBe(1);
    expect(completeBillableMinutes(179)).toBe(2);
  });

  it('never returns a negative minute count', () => {
    expect(completeBillableMinutes(-100)).toBe(0);
  });
});
