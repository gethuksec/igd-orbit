import {
  DEFAULT_OUTLET_TARGET_CONFIG,
  INDONESIAN_MONTHS,
  buildExpectedSection,
  buildGroupShares,
  buildMetricDataset,
  buildShiftSection,
  getDaysInMonth,
  getPeriodContext,
  getWibDateParts,
} from './outlet-targets-calc.util';

type MonthInput = {
  month: number;
  prev: number;
  kontribusi: number;
  target: number;
  realisasi: number;
  prevTrx: number;
  realisasiTrx: number;
};

function makeMonths(): MonthInput[] {
  return Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    prev: 0,
    kontribusi: 0,
    target: 0,
    realisasi: 0,
    prevTrx: 0,
    realisasiTrx: 0,
  }));
}

function makeOmzetFixture(): MonthInput[] {
  const months = makeMonths();
  months[0] = {
    month: 1,
    prev: 100,
    kontribusi: 10,
    target: 200,
    realisasi: 150,
    prevTrx: 10,
    realisasiTrx: 10,
  };
  months[1] = {
    month: 2,
    prev: 200,
    kontribusi: 20,
    target: 400,
    realisasi: 500,
    prevTrx: 20,
    realisasiTrx: 25,
  };
  months[2] = {
    month: 3,
    prev: 300,
    kontribusi: 10,
    target: 600,
    realisasi: 450,
    prevTrx: 30,
    realisasiTrx: 30,
  };
  months[3] = {
    month: 4,
    prev: 400,
    kontribusi: 15,
    target: 800,
    realisasi: 900,
    prevTrx: 40,
    realisasiTrx: 45,
  };
  months[4] = {
    month: 5,
    prev: 500,
    kontribusi: 15,
    target: 1000,
    realisasi: 1200,
    prevTrx: 50,
    realisasiTrx: 60,
  };
  months[5] = {
    month: 6,
    prev: 1000,
    kontribusi: 30,
    target: 2000,
    realisasi: 1600,
    prevTrx: 80,
    realisasiTrx: 100,
  };
  return months;
}

describe('date helpers', () => {
  it('exposes the canonical Indonesian month names', () => {
    expect(INDONESIAN_MONTHS).toEqual([
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ]);
  });

  it('computes days in month including leap years', () => {
    expect(getDaysInMonth(2026, 1)).toBe(31);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 4)).toBe(30);
    expect(getDaysInMonth(2026, 12)).toBe(31);
  });

  it('reads WIB calendar parts across UTC day boundaries', () => {
    const lateUtc = new Date('2026-06-30T18:30:00.000Z');
    expect(getWibDateParts(lateUtc)).toEqual({
      year: 2026,
      month: 7,
      day: 1,
      daysInMonth: 31,
    });

    const leapFeb = new Date('2024-02-15T00:00:00.000Z');
    expect(getWibDateParts(leapFeb)).toEqual({
      year: 2024,
      month: 2,
      day: 15,
      daysInMonth: 29,
    });
  });

  it('builds period context for past, current, and future years', () => {
    const now = new Date('2026-06-15T05:00:00.000Z');
    expect(getPeriodContext(2025, now)).toEqual({
      refMonth: 12,
      elapsedDays: 31,
      daysInRefMonth: 31,
    });
    expect(getPeriodContext(2026, now)).toEqual({
      refMonth: 6,
      elapsedDays: 15,
      daysInRefMonth: 30,
    });
    expect(getPeriodContext(2027, now)).toEqual({
      refMonth: 12,
      elapsedDays: 0,
      daysInRefMonth: 31,
    });
  });
});

describe('buildMetricDataset', () => {
  const config = DEFAULT_OUTLET_TARGET_CONFIG;
  const currentPeriod = { refMonth: 6, elapsedDays: 15, daysInRefMonth: 30 };

  it('computes Omzet rows with VoT metrics, YTD, MoM/MTD, and run-rate', () => {
    const dataset = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months: makeOmzetFixture(),
      config,
      period: currentPeriod,
    });

    expect(dataset.kind).toBe('omzet');
    expect(dataset.months).toHaveLength(12);

    const june = dataset.months[5];
    expect(june.month).toBe(6);
    expect(june.monthName).toBe('Juni');
    expect(june.prev).toBe(1000);
    expect(june.target).toBe(2000);
    expect(june.kontribusi).toBe(30);
    expect(june.realisasi).toBe(1600);
    expect(june.pencapaian).toBeCloseTo(80);
    expect(june.grow).toBeCloseTo(60);

    // VoT, % VoT, Compare VoT
    expect(june.vot).toBeCloseTo(16);
    expect(june.prevVot).toBeCloseTo(12.5);
    expect(june.pctVot).toBeCloseTo(28);
    expect(june.compareVot).toBeCloseTo(3.5);

    // YTD Jan-Jun
    expect(dataset.ytd.prev).toBe(2500);
    expect(dataset.ytd.target).toBe(5000);
    expect(dataset.ytd.realisasi).toBe(4800);
    expect(dataset.ytd.pencapaian).toBeCloseTo(96);
    expect(dataset.ytd.grow).toBeCloseTo(92);

    // MoM / MTD
    expect(dataset.momMtd.momPrev).toBe(1200);
    expect(dataset.momMtd.momCurr).toBe(1600);
    expect(dataset.momMtd.momPct).toBeCloseTo(((1600 - 1200) / 1200) * 100);
    expect(dataset.momMtd.difference).toBe(-400);
    expect(dataset.momMtd.mtd).toBeCloseTo(30);
    expect(dataset.momMtd.mtdValue).toBeCloseTo(600);

    // Run rate
    expect(dataset.runRate.anualPrev).toBe(2500);
    expect(dataset.runRate.anualTarget).toBe(5000);
    expect(dataset.runRate.kontribusiTotal).toBe(100);
    expect(dataset.runRate.monthPrev).toBeCloseTo(2500 / 12);
    expect(dataset.runRate.monthTarget).toBeCloseTo(5000 / 12);
    expect(dataset.runRate.dailyPrev).toBeCloseTo(2500 / 12 / 30);
    expect(dataset.runRate.dailyTarget).toBeCloseTo(5000 / 12 / 30);
    expect(dataset.runRate.forecast).toBeCloseTo(160);
    expect(dataset.runRate.dailyAvg).toBeCloseTo(1600 / 15);
    expect(dataset.runRate.trxAvg).toBeCloseTo(4800 / 270);
  });

  it('computes Transaksi (count) without VoT, forecast, or transaction average', () => {
    const dataset = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months: makeOmzetFixture(),
      config,
      period: currentPeriod,
    });

    expect(dataset.kind).toBe('count');
    const june = dataset.months[5];
    expect(june.pencapaian).toBeCloseTo(80);
    expect(june.grow).toBeCloseTo(60);
    expect(june.vot).toBeNull();
    expect(june.prevVot).toBeNull();
    expect(june.pctVot).toBeNull();
    expect(june.compareVot).toBeNull();

    expect(dataset.ytd.realisasi).toBe(4800);
    expect(dataset.momMtd.difference).toBe(-400);
    expect(dataset.momMtd.mtdValue).toBeCloseTo(600);
    expect(dataset.runRate.forecast).toBeNull();
    expect(dataset.runRate.trxAvg).toBeNull();
    expect(dataset.runRate.dailyAvg).toBeCloseTo(1600 / 15);
  });

  it('computes Customer (count) metrics with MoM/MTD and null guard branches', () => {
    const months = makeMonths();
    months[2] = {
      month: 3,
      prev: 50,
      kontribusi: 100,
      target: 100,
      realisasi: 80,
      prevTrx: 0,
      realisasiTrx: 0,
    };

    const dataset = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months,
      config,
      period: { refMonth: 3, elapsedDays: 10, daysInRefMonth: 31 },
    });

    const march = dataset.months[2];
    expect(march.monthName).toBe('Maret');
    expect(march.pencapaian).toBeCloseTo(80);
    expect(march.grow).toBeCloseTo(60);
    expect(march.vot).toBeNull();
    expect(march.prevVot).toBeNull();
    expect(march.pctVot).toBeNull();
    expect(march.compareVot).toBeNull();

    expect(dataset.ytd.prev).toBe(50);
    expect(dataset.ytd.target).toBe(100);
    expect(dataset.ytd.realisasi).toBe(80);
    expect(dataset.ytd.pencapaian).toBeCloseTo(80);
    expect(dataset.ytd.grow).toBeCloseTo(60);

    expect(dataset.momMtd.momPrev).toBe(0);
    expect(dataset.momMtd.momCurr).toBe(80);
    expect(dataset.momMtd.momPct).toBeNull();
    expect(dataset.momMtd.difference).toBe(-20);
    expect(dataset.momMtd.mtd).toBeCloseTo(80 - (10 / 31) * 100);
    expect(dataset.momMtd.mtdValue).toBeCloseTo(80 - (100 * 10) / 31);
    expect(dataset.runRate.forecast).toBeNull();
    expect(dataset.runRate.dailyAvg).toBeCloseTo(8);
    expect(dataset.runRate.trxAvg).toBeNull();
  });

  it('handles prev=0, target=0, and missing transaction volumes', () => {
    const months = makeMonths();
    months[5] = {
      month: 6,
      prev: 0,
      kontribusi: 0,
      target: 0,
      realisasi: 50,
      prevTrx: 5,
      realisasiTrx: 0,
    };

    const dataset = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months,
      config,
      period: currentPeriod,
    });

    const june = dataset.months[5];
    expect(june.pencapaian).toBeNull();
    expect(june.grow).toBeNull();
    expect(june.vot).toBeNull();
    expect(june.prevVot).toBe(0);
    expect(june.pctVot).toBeNull();
    expect(june.compareVot).toBeNull();

    expect(dataset.ytd.target).toBe(0);
    expect(dataset.ytd.pencapaian).toBeNull();
    expect(dataset.ytd.grow).toBeNull();
    expect(dataset.momMtd.momPct).toBeNull();
    expect(dataset.momMtd.difference).toBe(50);
    expect(dataset.momMtd.mtd).toBeNull();
    expect(dataset.momMtd.mtdValue).toBe(50);
    expect(dataset.runRate.forecast).toBeNull();
    expect(dataset.runRate.trxAvg).toBeNull();
  });

  it('still computes grow when prev > 0 and target = 0', () => {
    const months = makeMonths();
    months[5] = {
      month: 6,
      prev: 100,
      kontribusi: 0,
      target: 0,
      realisasi: 50,
      prevTrx: 0,
      realisasiTrx: 10,
    };

    const dataset = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months,
      config,
      period: currentPeriod,
    });

    const june = dataset.months[5];
    expect(june.pencapaian).toBeNull();
    expect(june.grow).toBeCloseTo(-50);
    expect(june.vot).toBeCloseTo(5);
    expect(june.prevVot).toBeNull();
    expect(june.pctVot).toBeNull();
    expect(june.compareVot).toBeNull();
  });

  it('returns null January MoM while keeping MTD figures', () => {
    const months = makeMonths();
    months[0] = {
      month: 1,
      prev: 150,
      kontribusi: 100,
      target: 200,
      realisasi: 100,
      prevTrx: 10,
      realisasiTrx: 20,
    };

    const dataset = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months,
      config,
      period: { refMonth: 1, elapsedDays: 10, daysInRefMonth: 31 },
    });

    expect(dataset.momMtd.momPrev).toBeNull();
    expect(dataset.momMtd.momCurr).toBe(100);
    expect(dataset.momMtd.momPct).toBeNull();
    expect(dataset.momMtd.difference).toBe(-100);
    expect(dataset.momMtd.mtd).toBeCloseTo(50 - (10 / 31) * 100);
    expect(dataset.momMtd.mtdValue).toBeCloseTo(100 - (200 * 10) / 31);
  });

  it('handles past, current, and future year periods', () => {
    const activeMonths = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      prev: 10,
      kontribusi: 1,
      target: 100,
      realisasi: 50,
      prevTrx: 1,
      realisasiTrx: 2,
    }));

    const past = buildMetricDataset({
      kind: 'omzet',
      year: 2025,
      months: activeMonths,
      config,
      period: { refMonth: 12, elapsedDays: 31, daysInRefMonth: 31 },
    });
    expect(past.ytd.prev).toBe(120);
    expect(past.ytd.target).toBe(1200);
    expect(past.ytd.realisasi).toBe(600);
    expect(past.ytd.pencapaian).toBeCloseTo(50);
    expect(past.ytd.grow).toBeCloseTo(400);
    expect(past.momMtd.mtd).toBeCloseTo(-50);
    expect(past.momMtd.mtdValue).toBeCloseTo(-50);
    expect(past.runRate.forecast).toBeCloseTo(50);
    expect(past.runRate.dailyAvg).toBeCloseTo(50 / 31);
    expect(past.runRate.trxAvg).toBeCloseTo(25);

    const current = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months: activeMonths,
      config,
      period: { refMonth: 6, elapsedDays: 15, daysInRefMonth: 30 },
    });
    expect(current.ytd.prev).toBe(60);
    expect(current.ytd.target).toBe(600);
    expect(current.ytd.realisasi).toBe(300);
    expect(current.ytd.pencapaian).toBeCloseTo(50);
    expect(current.ytd.grow).toBeCloseTo(400);
    expect(current.momMtd.mtd).toBeCloseTo(0);
    expect(current.momMtd.mtdValue).toBeCloseTo(0);
    expect(current.runRate.forecast).toBeCloseTo(100);
    expect(current.runRate.dailyAvg).toBeCloseTo(50 / 15);
    expect(current.runRate.trxAvg).toBeCloseTo(25);

    const futureMonths = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      prev: 10,
      kontribusi: 1,
      target: 100,
      realisasi: 0,
      prevTrx: 1,
      realisasiTrx: 0,
    }));
    const future = buildMetricDataset({
      kind: 'omzet',
      year: 2027,
      months: futureMonths,
      config,
      period: { refMonth: 12, elapsedDays: 0, daysInRefMonth: 31 },
    });
    expect(future.ytd.prev).toBe(120);
    expect(future.ytd.target).toBe(1200);
    expect(future.ytd.realisasi).toBe(0);
    expect(future.ytd.pencapaian).toBe(0);
    expect(future.ytd.grow).toBeCloseTo(-100);
    expect(future.runRate.forecast).toBeNull();
    expect(future.runRate.dailyAvg).toBeNull();
    expect(future.runRate.trxAvg).toBeNull();

    // Future-year target fallback always sums all 12 months even if refMonth is partial.
    const futurePartialPeriod = buildMetricDataset({
      kind: 'omzet',
      year: 2027,
      months: futureMonths,
      config,
      period: { refMonth: 3, elapsedDays: 0, daysInRefMonth: 31 },
    });
    expect(futurePartialPeriod.ytd.target).toBe(1200);
    expect(futurePartialPeriod.ytd.realisasi).toBe(0);
  });
});

describe('buildShiftSection', () => {
  const config = DEFAULT_OUTLET_TARGET_CONFIG;
  const srvOmzetTarget = Array.from({ length: 12 }, () => 0);
  const srvTrxTarget = [20, 40, 80, 60, 100, 120, 140, 160, 180, 200, 220, 240];
  const srvCustomerTarget = Array.from({ length: 12 }, () => 0);
  const slsOmzetTarget = Array.from({ length: 12 }, () => 0);
  const slsTrxTarget = Array.from({ length: 12 }, () => 0);
  const doneReadyByMonth = [10, 20, 60, 40, 30, 20, 10, 0, 0, 0, 0, 0];

  srvOmzetTarget[2] = 30000;
  srvCustomerTarget[2] = 100;
  slsOmzetTarget[2] = 50000;
  slsTrxTarget[2] = 90;

  it('computes CS, SE, TC cards for the selected shift month', () => {
    const shift = buildShiftSection({
      shiftMonth: 3,
      branchLabel: 'Cabang Jember',
      srvOmzetTarget,
      srvTrxTarget,
      srvCustomerTarget,
      slsOmzetTarget,
      slsTrxTarget,
      doneReadyByMonth,
      config,
    });

    expect(shift.month).toBe(3);
    expect(shift.monthName).toBe('Maret');

    expect(shift.cs.label).toBe('Target Shift CS');
    expect(shift.cs.scope).toBe('Cabang Jember SRV');
    expect(shift.cs.rows).toEqual([
      { label: 'Omzet', monthly: 18000, daily: 600, isCurrency: true },
      { label: 'Transaksi', monthly: 60, daily: 2, isCurrency: false },
      { label: 'Rating', monthly: 20, daily: 1, isCurrency: false },
    ]);

    expect(shift.se.label).toBe('Target Shift SE');
    expect(shift.se.scope).toBe('Cabang Jember SLS');
    expect(shift.se.rows).toEqual([
      { label: 'Omzet', monthly: 30000, daily: 1000, isCurrency: true },
      { label: 'Transaksi', monthly: 54, daily: 2, isCurrency: false },
    ]);

    expect(shift.tc.label).toBe('Target TC');
    expect(shift.tc.scope).toBe('Teknisi');
    expect(shift.tc.rows).toEqual([
      { label: 'HP Done', monthly: 68, daily: 2, isCurrency: false },
    ]);
  });

  it('computes 12-month Ach Teknisi rows and totals', () => {
    const shift = buildShiftSection({
      shiftMonth: 3,
      branchLabel: 'Cabang Jember',
      srvOmzetTarget,
      srvTrxTarget,
      srvCustomerTarget,
      slsOmzetTarget,
      slsTrxTarget,
      doneReadyByMonth,
      config,
    });

    expect(shift.achTeknisi).toHaveLength(12);
    expect(shift.achTeknisi.map((row) => row.month)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(shift.achTeknisi.map((row) => row.monthName)).toEqual([
      ...INDONESIAN_MONTHS,
    ]);
    expect(shift.achTeknisi.map((row) => row.target)).toEqual([
      17, 34, 68, 51, 85, 102, 119, 136, 153, 170, 187, 204,
    ]);
    expect(shift.achTeknisi.map((row) => row.doneReady)).toEqual(doneReadyByMonth);
    expect(shift.achTeknisi[0].capaian).toBeCloseTo((10 / 17) * 100);
    expect(shift.achTeknisi[2].capaian).toBeCloseTo((60 / 68) * 100);
    expect(shift.achTeknisi[8].capaian).toBeCloseTo(0);

    expect(shift.achTeknisiTotals.target).toBe(1326);
    expect(shift.achTeknisiTotals.doneReady).toBe(190);
    expect(shift.achTeknisiTotals.capaian).toBeCloseTo((190 / 1326) * 100);
  });

  it('returns null Ach Teknisi achievement when targets are zero', () => {
    const zeros = Array.from({ length: 12 }, () => 0);
    const shift = buildShiftSection({
      shiftMonth: 1,
      branchLabel: 'Cabang Jember',
      srvOmzetTarget: zeros,
      srvTrxTarget: zeros,
      srvCustomerTarget: zeros,
      slsOmzetTarget: zeros,
      slsTrxTarget: zeros,
      doneReadyByMonth: Array.from({ length: 12 }, () => 5),
      config,
    });

    expect(shift.achTeknisi.every((row) => row.capaian === null)).toBe(true);
    expect(shift.achTeknisiTotals.target).toBe(0);
    expect(shift.achTeknisiTotals.doneReady).toBe(60);
    expect(shift.achTeknisiTotals.capaian).toBeNull();
  });
});

describe('buildExpectedSection', () => {
  it('projects +50% expected omzet per stream and computes sums/growth', () => {
    const srvTarget = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200];
    const slsTarget = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600];
    const srvKontribusi = Array.from({ length: 12 }, (_, index) => index + 1);
    const slsKontribusi = Array.from({ length: 12 }, (_, index) => (index + 1) * 2);

    const expected = buildExpectedSection({
      srvOmzetTarget: srvTarget,
      srvKontribusi,
      slsOmzetTarget: slsTarget,
      slsKontribusi,
      config: DEFAULT_OUTLET_TARGET_CONFIG,
    });

    expect(expected.rows).toHaveLength(12);
    expect(expected.rows[0]).toMatchObject({
      month: 1,
      monthName: 'Januari',
      srvTarget: 100,
      srvKontribusi: 1,
      srvOmzet: 150,
      slsTarget: 50,
      slsKontribusi: 2,
      slsOmzet: 75,
      totalTarget: 150,
      totalOmzet: 225,
    });

    expect(expected.totalSrvTarget).toBe(7800);
    expect(expected.totalSlsTarget).toBe(3900);
    expect(expected.totalTarget).toBe(11700);
    expect(expected.totalSrvOmzet).toBe(11700);
    expect(expected.totalSlsOmzet).toBe(5850);
    expect(expected.totalOmzet).toBe(17550);
    expect(expected.srvGrowPct).toBeCloseTo(50);
    expect(expected.slsGrowPct).toBeCloseTo(50);
    expect(expected.totalGrowPct).toBeCloseTo(50);
  });

  it('respects custom expected percentages and null growth for zero targets', () => {
    const zeros = Array.from({ length: 12 }, () => 0);
    const targets = Array.from({ length: 12 }, (_, index) => (index + 1) * 10);
    const kontribusi = Array.from({ length: 12 }, () => 0);

    const custom = buildExpectedSection({
      srvOmzetTarget: targets,
      srvKontribusi: kontribusi,
      slsOmzetTarget: targets,
      slsKontribusi: kontribusi,
      config: { ...DEFAULT_OUTLET_TARGET_CONFIG, expectedSrvPct: 10, expectedSlsPct: 20 },
    });
    expect(custom.rows[0].srvOmzet).toBeCloseTo(11);
    expect(custom.rows[0].slsOmzet).toBeCloseTo(12);
    expect(custom.rows[0].totalOmzet).toBeCloseTo(23);
    expect(custom.srvGrowPct).toBeCloseTo(10);
    expect(custom.slsGrowPct).toBeCloseTo(20);

    const empty = buildExpectedSection({
      srvOmzetTarget: zeros,
      srvKontribusi: zeros,
      slsOmzetTarget: zeros,
      slsKontribusi: zeros,
      config: DEFAULT_OUTLET_TARGET_CONFIG,
    });
    expect(empty.totalOmzet).toBe(0);
    expect(empty.srvGrowPct).toBeNull();
    expect(empty.slsGrowPct).toBeNull();
    expect(empty.totalGrowPct).toBeNull();
  });
});

describe('buildGroupShares', () => {
  it('computes porsiPct, totals, and pencapaian per branch', () => {
    const rows = buildGroupShares([
      {
        branchId: 'b1',
        branchCode: 'JBR',
        branchName: 'Jember',
        srvTarget: 1000,
        slsTarget: 500,
        srvRealisasi: 800,
        slsRealisasi: 200,
      },
      {
        branchId: 'b2',
        branchCode: 'BWS',
        branchName: 'Banyuwangi',
        srvTarget: 500,
        slsTarget: 500,
        srvRealisasi: 600,
        slsRealisasi: 400,
      },
      {
        branchId: 'b3',
        branchCode: 'SMN',
        branchName: 'Situbondo',
        srvTarget: 0,
        slsTarget: 0,
        srvRealisasi: 0,
        slsRealisasi: 0,
      },
    ]);

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      branchId: 'b1',
      branchCode: 'JBR',
      branchName: 'Jember',
      srvTarget: 1000,
      slsTarget: 500,
      totalTarget: 1500,
      srvRealisasi: 800,
      slsRealisasi: 200,
      totalRealisasi: 1000,
    });
    expect(rows[0].porsiPct).toBeCloseTo(60);
    expect(rows[0].pencapaian).toBeCloseTo((1000 / 1500) * 100);

    expect(rows[1].totalTarget).toBe(1000);
    expect(rows[1].porsiPct).toBeCloseTo(40);
    expect(rows[1].pencapaian).toBeCloseTo(100);

    expect(rows[2].porsiPct).toBeCloseTo(0);
    expect(rows[2].pencapaian).toBeNull();
  });

  it('returns null shares when every branch target is zero', () => {
    const rows = buildGroupShares([
      {
        branchId: 'b1',
        branchCode: 'JBR',
        branchName: 'Jember',
        srvTarget: 0,
        slsTarget: 0,
        srvRealisasi: 100,
        slsRealisasi: 0,
      },
    ]);

    expect(rows[0].porsiPct).toBeNull();
    expect(rows[0].pencapaian).toBeNull();
  });
});
