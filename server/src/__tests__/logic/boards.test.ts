import { describe, expect, it } from 'vitest';
import {
  ADD_BOARD_DOMAIN_PREFERENCE,
  defaultDimensionForDomain,
  normalizeBoardDomain,
  parseGrantDomains,
  pickAddBoardDomain,
} from '../../logic/boards.js';
import { compositionDomainsCompatible } from '../../logic/composition.js';

describe('pickAddBoardDomain', () => {
  it('auto-picks the first unused preferred domain', () => {
    expect(pickAddBoardDomain(['poly'])).toEqual({ ok: true, domain: 'vector' });
    expect(pickAddBoardDomain(['poly', 'vector'])).toEqual({ ok: true, domain: 'matrix' });
    expect(pickAddBoardDomain(['poly', 'vector', 'matrix'])).toEqual({ ok: true, domain: 'trig' });
  });

  it('honors an explicit legal request even if the player already has that domain', () => {
    expect(pickAddBoardDomain(['poly', 'vector'], 'trig')).toEqual({ ok: true, domain: 'trig' });
    expect(pickAddBoardDomain(['poly'], 'poly')).toEqual({ ok: true, domain: 'poly' });
  });

  it('rejects an unsupported or disallowed request', () => {
    expect(pickAddBoardDomain(['poly'], 'banana')).toEqual({
      ok: false,
      reason: 'unsupported board domain: banana',
    });
    expect(pickAddBoardDomain(['poly'], 'trig', ['vector', 'matrix'])).toEqual({
      ok: false,
      reason: 'unsupported board domain: trig',
    });
  });

  it('falls back to the first allowed domain when every space is already in play', () => {
    expect(pickAddBoardDomain([...ADD_BOARD_DOMAIN_PREFERENCE])).toEqual({
      ok: true,
      domain: 'vector',
    });
  });

  it('treats an empty existing domain as poly', () => {
    expect(pickAddBoardDomain([''])).toEqual({ ok: true, domain: 'vector' });
    expect(normalizeBoardDomain('')).toBe('poly');
    expect(normalizeBoardDomain(undefined)).toBe('poly');
  });
});

describe('board domain helpers', () => {
  it('gives vector and matrix boards a default rank of 2', () => {
    expect(defaultDimensionForDomain('vector')).toBe(2);
    expect(defaultDimensionForDomain('matrix')).toBe(2);
    expect(defaultDimensionForDomain('poly')).toBe(0);
    expect(defaultDimensionForDomain('')).toBe(0);
  });

  it('reads grantDomains from catalog effect params', () => {
    expect(parseGrantDomains({ grantDomains: ['vector', 'trig'] })).toEqual(['vector', 'trig']);
    expect(parseGrantDomains({ grantDomains: [] })).toBeUndefined();
    expect(parseGrantDomains(undefined)).toBeUndefined();
  });

  it('allows composition only across different normalized domains', () => {
    expect(compositionDomainsCompatible('poly', 'exp')).toBe(true);
    expect(compositionDomainsCompatible('poly', 'poly')).toBe(false);
    expect(compositionDomainsCompatible('', 'poly')).toBe(false);
    expect(compositionDomainsCompatible('vector', 'matrix')).toBe(true);
  });
});
