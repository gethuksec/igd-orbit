import {
  buildPerWordOrSearch,
  buildPerWordSearch,
  rankByPhrase,
  splitSearchWords,
} from './search.utils';

describe('search.utils (IGDERP-392 flexible token-AND)', () => {
  describe('splitSearchWords', () => {
    it('returns [] for empty/blank/undefined', () => {
      expect(splitSearchWords(undefined)).toEqual([]);
      expect(splitSearchWords('')).toEqual([]);
      expect(splitSearchWords('   ')).toEqual([]);
    });

    it('splits on whitespace runs', () => {
      expect(splitSearchWords('  charger   65W ')).toEqual(['charger', '65W']);
    });
  });

  describe('buildPerWordSearch', () => {
    it('returns undefined for empty search or empty fields', () => {
      expect(buildPerWordSearch('', ['name'])).toBeUndefined();
      expect(buildPerWordSearch('   ', ['name'])).toBeUndefined();
      expect(buildPerWordSearch(undefined, ['name'])).toBeUndefined();
      expect(buildPerWordSearch('charger', [])).toBeUndefined();
    });

    it('single word keeps the legacy OR shape', () => {
      expect(buildPerWordSearch('charger', ['name', 'sku'])).toEqual({
        OR: [
          { name: { contains: 'charger', mode: 'insensitive' } },
          { sku: { contains: 'charger', mode: 'insensitive' } },
        ],
      });
    });

    it('multi-word returns AND of per-word ORs (charger 65 case)', () => {
      expect(buildPerWordSearch('charger 65', ['name', 'sku'])).toEqual({
        AND: [
          {
            OR: [
              { name: { contains: 'charger', mode: 'insensitive' } },
              { sku: { contains: 'charger', mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { name: { contains: '65', mode: 'insensitive' } },
              { sku: { contains: '65', mode: 'insensitive' } },
            ],
          },
        ],
      });
    });

    it('trims and collapses whitespace before tokenizing', () => {
      const filter = buildPerWordSearch('  charger   65  ', ['name']);
      expect(filter).toBeDefined();
      expect((filter as any).AND).toHaveLength(2);
    });
  });

  describe('buildPerWordOrSearch', () => {
    const orForWord = (word: string) => [
      { name: { contains: word, mode: 'insensitive' } },
      { user: { fullName: { contains: word, mode: 'insensitive' } } },
    ];

    it('returns undefined for empty search', () => {
      expect(buildPerWordOrSearch('  ', orForWord)).toBeUndefined();
    });

    it('single word returns a plain OR block', () => {
      expect(buildPerWordOrSearch('budi', orForWord)).toEqual({
        OR: orForWord('budi'),
      });
    });

    it('multi-word returns AND of per-word OR blocks', () => {
      const filter = buildPerWordOrSearch('budi jember', orForWord);
      expect(filter).toEqual({
        AND: [{ OR: orForWord('budi') }, { OR: orForWord('jember') }],
      });
    });
  });

  describe('rankByPhrase', () => {
    const rows = [
      { name: 'ADAPTOR CHARGER XIAOMI 65W' },
      { name: 'CHARGER OPPO 33W' },
      { name: 'CHARGER 65' },
      { name: 'CHARGER 65W PRO' },
      { name: 'SALE CHARGER 65 CLEARANCE' },
    ];
    const texts = (r: { name: string }) => [r.name];

    it('floats exact-phrase hits first, then prefix, then substring', () => {
      const ranked = rankByPhrase(rows, 'charger 65', texts);
      expect(ranked.map((r) => r.name)).toEqual([
        'CHARGER 65', // exact phrase (case-insensitive)
        'CHARGER 65W PRO', // phrase prefix
        'SALE CHARGER 65 CLEARANCE', // phrase substring
        'ADAPTOR CHARGER XIAOMI 65W', // token-AND only, words scattered
        'CHARGER OPPO 33W', // token-AND only
      ]);
    });

    it('is stable within a tier and a no-op for <2 rows', () => {
      const single = [{ name: 'CHARGER 65' }];
      expect(rankByPhrase(single, 'charger 65', texts)).toBe(single);
      const pair = [{ name: 'B CHARGER 65' }, { name: 'A CHARGER 65' }];
      expect(rankByPhrase(pair, 'zzz', texts).map((r) => r.name)).toEqual([
        'B CHARGER 65',
        'A CHARGER 65',
      ]);
    });

    it('returns rows untouched for empty search', () => {
      expect(rankByPhrase(rows, '', texts)).toBe(rows);
      expect(rankByPhrase(rows, undefined, texts)).toBe(rows);
    });
  });
});
