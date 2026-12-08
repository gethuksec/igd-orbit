import { ORG_DEPARTMENTS, RETIRED_DEPARTMENT_CODES } from '../../../../prisma/org-tree';
import {
  ORG_DIVISIONS,
  ORG_GRADES,
  ORG_POSITION_TITLES,
} from '../../../../prisma/org-structure';

/**
 * Org-structure contract (IGDERP-277, pivot IGDERP-380).
 * Guards the chart-locked shape: 3 departments, 7 divisions, G1-G6 grades,
 * 29 titles (12 non-staff + 17 staff; one position row per title, rungs on
 * the position_grades pivot: 12 x G1 + 17 x G1-G6 = 114 pivot rows).
 */
describe('org-structure contract (IGDERP-277)', () => {
  it('has exactly 3 root departments', () => {
    expect(ORG_DEPARTMENTS.map((d) => d.code).sort()).toEqual(
      ['DEPT-MKT', 'DEPT-OPS', 'DEPT-SUP'].sort(),
    );
  });

  it('retires SC/FIN/HRD as departments', () => {
    expect(RETIRED_DEPARTMENT_CODES.sort()).toEqual(['DEPT-FIN', 'DEPT-HRD', 'DEPT-SC'].sort());
    const live = new Set(ORG_DEPARTMENTS.map((d) => d.code));
    for (const code of RETIRED_DEPARTMENT_CODES) {
      expect(live.has(code)).toBe(false);
    }
  });

  it('has exactly 7 divisions, all under live departments', () => {
    expect(ORG_DIVISIONS).toHaveLength(7);
    const liveDepts = new Set(ORG_DEPARTMENTS.map((d) => d.code));
    const codes = new Set<string>();
    for (const div of ORG_DIVISIONS) {
      expect(codes.has(div.code)).toBe(false);
      codes.add(div.code);
      expect(liveDepts.has(div.department)).toBe(true);
    }
    // 1 marketing + 3 operation + 3 support
    const perDept = ORG_DIVISIONS.reduce<Record<string, number>>((acc, d) => {
      acc[d.department] = (acc[d.department] ?? 0) + 1;
      return acc;
    }, {});
    expect(perDept).toEqual({ 'DEPT-MKT': 1, 'DEPT-OPS': 3, 'DEPT-SUP': 3 });
  });

  it('has grades G1-G6 with unique ranks', () => {
    expect(ORG_GRADES).toHaveLength(6);
    expect(ORG_GRADES.map((g) => g.rank).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(ORG_GRADES.map((g) => g.code)).size).toBe(6);
  });

  it('has 29 chart titles: 12 non-staff + 17 staff', () => {
    expect(ORG_POSITION_TITLES).toHaveLength(29);
    const staff = ORG_POSITION_TITLES.filter((t) => t.rank === 6);
    const rest = ORG_POSITION_TITLES.filter((t) => t.rank !== 6);
    expect(staff).toHaveLength(17);
    expect(rest).toHaveLength(12);
    // One position row per title; rungs live on the pivot:
    // 12 non-staff x G1 + 17 staff x 6 grades = 114 pivot rows
    expect(rest.length * 1 + staff.length * ORG_GRADES.length).toBe(114);
  });

  it('links every non-MU title to a live department/division', () => {
    const liveDepts = new Set(ORG_DEPARTMENTS.map((d) => d.code));
    const liveDivs = new Map(ORG_DIVISIONS.map((d) => [d.code, d.department]));
    for (const t of ORG_POSITION_TITLES) {
      if (t.titleCode === 'MU') continue; // above departments
      expect(liveDepts.has(t.department!)).toBe(true);
      if (t.division) {
        expect(liveDivs.get(t.division)).toBe(t.department);
      }
    }
  });

  it('keeps FL in the sales scope per chart grouping', () => {
    const fl = ORG_POSITION_TITLES.find((t) => t.titleCode === 'FL')!;
    expect(fl.division).toBe('DIV-OPS-SE');
  });

  it('wires a valid N+1 chain: every title except MU has a higher-rank parent, no cycles', () => {
    const byCode = new Map(ORG_POSITION_TITLES.map((t) => [t.titleCode, t]));
    const mu = byCode.get('MU')!;
    expect(mu.parentTitleCode ?? null).toBeNull();
    for (const t of ORG_POSITION_TITLES) {
      if (t.titleCode === 'MU') continue;
      const parent = byCode.get(t.parentTitleCode!);
      expect(parent).toBeDefined();
      expect(parent!.rank).toBeLessThan(t.rank);
    }
    // Walk every chain to the top; all must terminate at MU without looping.
    for (const t of ORG_POSITION_TITLES) {
      const seen = new Set<string>();
      let cursor: string | null | undefined = t.parentTitleCode;
      while (cursor) {
        expect(seen.has(cursor)).toBe(false);
        seen.add(cursor);
        cursor = byCode.get(cursor)!.parentTitleCode;
      }
      expect(seen.has('MU') || t.titleCode === 'MU').toBe(true);
    }
  });
});
