import {
  rankTiers,
  toTierPriceMap,
  normalizeTierPrices,
  ladderErrors,
  deriveMirrors,
} from './tier-pricing';

const TIERS = [
  { id: 'id-user', code: 'USER', level: 0 },
  { id: 'id-silver', code: 'SILVER', level: 1 },
  { id: 'id-gold', code: 'GOLD', level: 2 },
  { id: 'id-plat', code: 'PLATINUM', level: 3 },
];

describe('rankTiers', () => {
  it('orders by level asc with canonical code tiebreak', () => {
    const shuffled = [TIERS[3], TIERS[1], TIERS[0], TIERS[2]];
    expect(rankTiers(shuffled).map((t) => t.code)).toEqual(['USER', 'SILVER', 'GOLD', 'PLATINUM']);
  });

  it('breaks level ties canonically, then alphabetically for customs', () => {
    const tied = [
      { id: 'x', code: 'VIP', level: 0 },
      { id: 'id-user', code: 'USER', level: 0 },
      { id: 'z', code: 'AAA', level: 0 },
    ];
    expect(rankTiers(tied).map((t) => t.code)).toEqual(['USER', 'AAA', 'VIP']);
  });
});

describe('toTierPriceMap', () => {
  it('keeps positive prices keyed by tier id, drops the rest', () => {
    expect(
      toTierPriceMap([
        { tierId: 'a', price: 150000 },
        { tierId: 'b', price: 0 },
        { tierId: '', price: 5 },
      ]),
    ).toEqual({ a: { price: 150000 } });
  });
});

describe('normalizeTierPrices', () => {
  it('accepts tier ids and codes, numbers and {price}', () => {
    const { rows, errors } = normalizeTierPrices(
      { 'id-silver': 145000, GOLD: { price: 140000 }, PLATINUM: '', USER: 0 },
      TIERS,
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { tierId: 'id-silver', price: 145000 },
      { tierId: 'id-gold', price: 140000 },
    ]);
  });

  it('rejects unknown tiers and legacy {discount} shapes', () => {
    const { rows, errors } = normalizeTierPrices(
      { NOPE: 5, 'id-gold': { discount: 10 } },
      TIERS,
    );
    expect(rows).toEqual([]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/Tier 'NOPE' tidak dikenal/);
    expect(errors[1]).toMatch(/Harga GOLD harus berupa angka/);
  });

  it('rejects non-numeric and negative values', () => {
    const { errors } = normalizeTierPrices({ 'id-user': 'abc', 'id-silver': -5 }, TIERS);
    expect(errors).toEqual(['Harga USER harus berupa angka', 'Harga SILVER harus berupa angka']);
  });

  it('validates warranty days when present', () => {
    const bad = normalizeTierPrices({ 'id-user': { price: 150000, warrantyDays: -2 } }, TIERS);
    expect(bad.errors).toEqual(['Masa Garansi USER harus berupa angka >= 0']);
    const good = normalizeTierPrices({ 'id-user': { price: 150000, warrantyDays: 30 } }, TIERS);
    expect(good.errors).toEqual([]);
    expect(good.rows).toEqual([{ tierId: 'id-user', price: 150000, warrantyDays: 30 }]);
  });
});

describe('ladderErrors', () => {
  it('passes a descending ladder, names the offending pair', () => {
    const ranked = rankTiers(TIERS);
    expect(ladderErrors({ 'id-user': 150000, 'id-silver': 145000 }, ranked)).toEqual([]);
    const errs = ladderErrors({ 'id-user': 150000, 'id-silver': 160000 }, ranked);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/Harga SILVER \(160000\) tidak boleh lebih besar dari Harga USER \(150000\)/);
  });

  it('skips missing ranks', () => {
    const ranked = rankTiers(TIERS);
    expect(ladderErrors({ 'id-user': 150000, 'id-plat': 100 }, ranked)).toEqual([]);
  });
});

describe('deriveMirrors', () => {
  it('mirrors rank0/rank1, falls back down the chain', () => {
    const ranked = rankTiers(TIERS);
    expect(deriveMirrors({ 'id-user': 150000, 'id-silver': 145000 }, ranked, 0)).toEqual({
      sellingPrice: 150000,
      minSellingPrice: 145000,
    });
    expect(deriveMirrors({ 'id-user': 150000 }, ranked, 0)).toEqual({
      sellingPrice: 150000,
      minSellingPrice: 150000,
    });
    expect(deriveMirrors({}, ranked, 999)).toEqual({ sellingPrice: 999, minSellingPrice: 999 });
  });
});
