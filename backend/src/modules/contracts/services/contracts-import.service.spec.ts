/**
 * IGDERP-271 + IGDERP-298 — contract bulk import-as-intake specs.
 * New 13-column shape: NIP = nip, JABATAN + GRADE split,
 * TGL MULAI/SELESAI, EMAIL/NO HP (new NIP), GAJI + PENDIDIKAN required.
 * Unknown NIP runs the intake transaction; active-contract rows are
 * rejected (D1); existing employees upsert their single draft (refresh in
 * place when a draft exists, otherwise create caps-deferred draft). Multi-row
 * same-employee groups are rejected at dry-run.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PasswordService } from '../../../shared/services/password.service';
import { ContractsService } from './contracts.service';
import { ContractsImportService } from './contracts-import.service';

const ExcelJS = require('exceljs');

function mockDelegate(extra: any = {}) {
  return {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(async () => []),
    count: jest.fn(async () => 0),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(async () => ({ count: 1 })),
    delete: jest.fn(),
    createMany: jest.fn(),
    deleteMany: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    ...extra,
  };
}

// NAMA* | NIP* | EMAIL | NO HP | JABATAN* | GRADE* | DIVISI |
// JENIS KONTRAK* | TGL MULAI* | TGL SELESAI | AREA | GAJI POKOK* | PENDIDIKAN TERAKHIR*
const HEADERS = [
  'NAMA*',
  'NIP*',
  'EMAIL',
  'NO HP',
  'JABATAN*',
  'GRADE*',
  'DIVISI',
  'JENIS KONTRAK*',
  'TGL MULAI*',
  'TGL SELESAI',
  'AREA',
  'GAJI POKOK*',
  'PENDIDIKAN TERAKHIR*',
  'STATUS KELUARGA',
];

async function payrollBuffer(dataRows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Payroll');
  ws.addRow(HEADERS);
  for (const r of dataRows) ws.addRow(r);
  return Buffer.from((await wb.xlsx.writeBuffer()) as any);
}

async function boot() {
  const delegates: any = {
    contract: mockDelegate(),
    contractBranch: mockDelegate(),
    contractWorkingLocation: mockDelegate(),
    employee: mockDelegate(),
    workingLocation: mockDelegate(),
    position: mockDelegate(),
    positionGrade: mockDelegate(),
    grade: mockDelegate(),
    division: mockDelegate(),
    department: mockDelegate(),
    branch: mockDelegate(),
    user: mockDelegate(),
    userBranch: mockDelegate(),
    role: mockDelegate(),
    $transaction: jest.fn(),
  };
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      ContractsService,
      ContractsImportService,
      { provide: PrismaService, useValue: delegates },
      {
        provide: PasswordService,
        useValue: {
          validatePasswordStrength: jest.fn(() => ({ isValid: true })),
          hashPassword: jest.fn(async () => 'hashed'),
          generateStrongPassword: jest.fn(() => 'Temp#1234'),
        },
      },
    ],
  }).compile();
  return {
    imports: module.get(ContractsImportService),
    contracts: module.get(ContractsService),
    prisma: delegates,
  };
}

/** Masters matching the dummy rows. */
function stubMasters(prisma: any) {
  prisma.employee.findMany.mockResolvedValue([{ id: 'emp-1', nip: 'IGD.23-0008' }]);
  prisma.user.findMany.mockResolvedValue([]);
  prisma.position.findMany.mockResolvedValue([
    { id: 'pos-tc', code: 'TC', rank: 6, departmentId: 'dept-ops', divisionId: 'div-srv', isActive: true },
    { id: 'pos-hs', code: 'HS', rank: 4, departmentId: 'dept-ops', divisionId: null, isActive: true },
    { id: 'pos-cs', code: 'CS', rank: 6, departmentId: 'dept-ops', divisionId: 'div-srv', isActive: true },
    { id: 'pos-spv-sc', code: 'SPV-SC', rank: 4, departmentId: 'dept-sup', divisionId: null, isActive: true },
    { id: 'pos-as-srv', code: 'AS-SRV', rank: 4, departmentId: 'dept-ops', divisionId: null, isActive: true },
    { id: 'pos-as-se', code: 'AS-SE', rank: 5, departmentId: 'dept-ops', divisionId: null, isActive: true },
  ]);
  prisma.positionGrade.findMany.mockResolvedValue([
    { positionId: 'pos-tc', gradeId: 'g-1' },
    { positionId: 'pos-tc', gradeId: 'g-2' },
    { positionId: 'pos-cs', gradeId: 'g-1' },
  ]);
  // IGDERP-380: commit path validates through the real ContractsService.
  prisma.positionGrade.findFirst.mockImplementation(async (a: any) => {
    const ok =
      (a.where.positionId === 'pos-tc' && (a.where.gradeId === 'g-1' || a.where.gradeId === 'g-2')) ||
      (a.where.positionId === 'pos-cs' && a.where.gradeId === 'g-1') ||
      (a.where.positionId === 'pos-hs' && a.where.gradeId === 'g-1') ||
      (a.where.positionId === 'pos-spv-sc' && a.where.gradeId === 'g-1') ||
      (a.where.positionId === 'pos-as-srv' && a.where.gradeId === 'g-1') ||
      (a.where.positionId === 'pos-as-se' && a.where.gradeId === 'g-1');
    return ok ? { positionId: a.where.positionId, gradeId: a.where.gradeId } : null;
  });
  prisma.grade.findMany.mockResolvedValue([{ id: 'g-1', code: 'G1' }, { id: 'g-2', code: 'G2' }]);
  prisma.division.findMany.mockResolvedValue([
    { id: 'div-srv', code: 'DIV-OPS-SRV' },
    { id: 'div-se', code: 'DIV-OPS-SE' },
  ]);
  prisma.department.findMany.mockResolvedValue([{ id: 'dept-ops', code: 'DEPT-OPS' }]);
  prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', code: 'BR-001', name: 'IGD Jember Pusat', isActive: true }]);
  prisma.contract.findMany.mockResolvedValue([]); // no active contracts
  prisma.employee.findUnique.mockImplementation(async (a: any) =>
    a.where.nip === 'IGD.23-0008' || a.where.id === 'emp-1' ? { id: 'emp-1' } : null,
  );
  const positionImpl = async (a: any) =>
    a.where.code === 'TC' || a.where.id === 'pos-tc'
      ? { id: 'pos-tc', departmentId: 'dept-ops', divisionId: 'div-srv', isActive: true }
      : a.where.code === 'HS' || a.where.id === 'pos-hs'
        ? { id: 'pos-hs', departmentId: 'dept-ops', divisionId: null, isActive: true }
        : a.where.code === 'CS' || a.where.id === 'pos-cs'
          ? { id: 'pos-cs', departmentId: 'dept-ops', divisionId: 'div-srv', isActive: true }
          : a.where.code === 'SPV-SC' || a.where.id === 'pos-spv-sc'
            ? { id: 'pos-spv-sc', departmentId: 'dept-sup', divisionId: null, isActive: true }
            : a.where.code === 'AS-SRV' || a.where.id === 'pos-as-srv'
              ? { id: 'pos-as-srv', departmentId: 'dept-ops', divisionId: null, isActive: true }
              : a.where.code === 'AS-SE' || a.where.id === 'pos-as-se'
                ? { id: 'pos-as-se', departmentId: 'dept-ops', divisionId: null, isActive: true }
                : null;
  prisma.position.findUnique.mockImplementation(positionImpl);
  prisma.position.findFirst.mockImplementation(positionImpl);
  const gradeImpl = async (a: any) =>
    a.where.code === 'G2' || a.where.id === 'g-2'
      ? { id: 'g-2' }
      : a.where.code === 'G1' || a.where.id === 'g-1'
        ? { id: 'g-1' }
        : null;
  prisma.grade.findUnique.mockImplementation(gradeImpl);
  prisma.grade.findFirst.mockImplementation(gradeImpl);
  const divisionImpl = async (a: any) =>
    a.where.code === 'DIV-OPS-SRV' || a.where.id === 'div-srv'
      ? { id: 'div-srv' }
      : a.where.code === 'DIV-OPS-SE' || a.where.id === 'div-se'
        ? { id: 'div-se' }
        : null;
  prisma.division.findUnique.mockImplementation(divisionImpl);
  prisma.division.findFirst.mockImplementation(divisionImpl);
  const departmentImpl = async (a: any) =>
    a.where.code === 'DEPT-OPS' || a.where.id === 'dept-ops' ? { id: 'dept-ops' } : null;
  prisma.department.findUnique.mockImplementation(departmentImpl);
  prisma.department.findFirst.mockImplementation(departmentImpl);
  prisma.branch.findFirst.mockImplementation(async (a: any) =>
    a.where.code === 'BR-001' ? { id: 'b-1' } : null,
  );
  prisma.user.findFirst.mockResolvedValue(null);
}

const CLEAN_ROW = [
  'BINTANG PERMATA',
  'IGD.23-0008',
  '',
  '',
  'TEKNISI',
  2,
  '',
  'ANNUAL',
  45200,
  46446,
  'BR-001',
  1400000,
  'SMA',
  'K-0',
];

describe('ContractsImportService dryRun (IGDERP-298)', () => {
  it('resolves a clean row (JABATAN+GRADE split, division derived, edu+salaire)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const res = await imports.dryRun(await payrollBuffer([CLEAN_ROW]));
    expect(res.total).toBe(1);
    expect(res.valid).toBe(1);
    const row = res.rows[0];
    expect(row.status).toBe('ok');
    expect(row.errors).toEqual([]);
    expect(row.incomplete).toEqual([]);
    expect(row.preview).toMatchObject({
      type: 'pkwt',
      startDate: '2023-10-01',
      endDate: '2027-02-28',
      positionCode: 'TC',
      gradeCode: 'G2',
      divisionCode: 'DIV-OPS-SRV',
      departmentCode: 'DEPT-OPS',
      basicSalary: 1400000,
      education: 'SMA',
      familyStatus: 'K-0',
      isNew: false,
    });
    expect(row.preview.branchCodes).toEqual(['BR-001']);
  });

  it('marks unknown NIP as new, requiring EMAIL', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const res = await imports.dryRun(
      await payrollBuffer([
        ['AYU LESTARI', 'IGD.26-0001', 'ayu@igd.local', '0811', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1'],
        ['TANPA EMAIL', 'IGD.26-0002', '', '', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, '', 1200000, 'SMA'],
      ]),
    );
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.isNew).toBe(true);
    expect(res.rows[0].preview.email).toBe('ayu@igd.local');
    expect(res.rows[1].status).toBe('error');
    expect(res.rows[1].errors.join(' ')).toContain('EMAIL wajib');
  });

  it('matches NIP-less rows to existing hires by email (no duplicate)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.employee.findMany.mockResolvedValue([
      { id: 'emp-1', nip: 'IGD.23-0008', user: { email: 'lama@igd.local' } },
      { id: 'emp-nonip', nip: null, user: { email: 'baru@igd.local' } },
    ]);
    const res = await imports.dryRun(
      await payrollBuffer([
        ['BARU LESTARI', '', 'baru@igd.local', '0811', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1', 'K-2'],
      ]),
    );
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.isNew).toBe(false);
    expect(res.rows[0].preview.employeeId).toBe('emp-nonip');
    expect(res.rows[0].errors).toEqual([]);
  });

  it('marks NIP-less unknown emails as new, requiring EMAIL', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const res = await imports.dryRun(
      await payrollBuffer([
        ['AYU BARU', '', 'ayubaru@igd.local', '0811', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1', 'K-0'],
      ]),
    );
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.isNew).toBe(true);
    expect(res.rows[0].preview.employeeId).toBeUndefined();
  });

  it('rejects duplicate and already-registered emails for new rows', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.user.findMany.mockResolvedValue([{ id: 'u-taken', email: 'taken@igd.local' }]);
    const res = await imports.dryRun(
      await payrollBuffer([
        ['A SATU', 'IGD.26-0011', 'dup@igd.local', '', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, '', 1200000, 'SMA'],
        ['A DUA', 'IGD.26-0012', 'dup@igd.local', '', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, '', 1200000, 'SMA'],
        ['A TIGA', 'IGD.26-0013', 'taken@igd.local', '', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, '', 1200000, 'SMA'],
      ]),
    );
    expect(res.rows[0].status).toBe('error');
    expect(res.rows[0].errors.join(' ')).toContain('duplikat di file');
    expect(res.rows[1].status).toBe('error');
    expect(res.rows[2].errors.join(' ')).toContain('sudah terdaftar');
  });

  it('rejects rows touching employees with an active contract (D1)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findMany.mockResolvedValue([{ employeeId: 'emp-1' }]);
    const res = await imports.dryRun(await payrollBuffer([CLEAN_ROW]));
    expect(res.valid).toBe(0);
    expect(res.rows[0].errors.join(' ')).toMatch(/aktif/);
  });

  it('requires GAJI POKOK and PENDIDIKAN TERAKHIR', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const noSalary = [...CLEAN_ROW];
    noSalary[11] = '';
    const emptyEdu = [...CLEAN_ROW];
    emptyEdu[12] = '';
    const res = await imports.dryRun(await payrollBuffer([noSalary, emptyEdu]));
    expect(res.rows[0].errors.join(' ')).toContain('GAJI POKOK');
    expect(res.rows[1].errors.join(' ')).toContain('PENDIDIKAN TERAKHIR');
  });

  it('passes off-list education through as a raw snapshot with a note', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const odd = [...CLEAN_ROW];
    odd[12] = 'PAKET C';
    const res = await imports.dryRun(await payrollBuffer([odd]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.education).toBe('PAKET C');
    expect(res.rows[0].notes.join(' ')).toContain('tidak standar');
  });

  it('imports missing TGL SELESAI (non-PKWTT) as an incomplete draft, not an error', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const noEnd = [...CLEAN_ROW];
    noEnd[9] = '';
    const res = await imports.dryRun(await payrollBuffer([noEnd]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].incomplete).toContain('tgl selesai');
    expect(res.rows[0].preview.endDate).toBeNull();
  });

  it('splits legacy combined LEVEL ("teknisi 2") without explicit GRADE', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const legacy = [...CLEAN_ROW];
    legacy[4] = 'teknisi 2';
    legacy[5] = '';
    const res = await imports.dryRun(await payrollBuffer([legacy]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.positionCode).toBe('TC');
    expect(res.rows[0].preview.gradeCode).toBe('G2');
  });

  it('heads auto-fill G1 without grade (HS single row)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const head = [...CLEAN_ROW];
    head[4] = 'HEADSTORE';
    head[5] = '';
    const res = await imports.dryRun(await payrollBuffer([head]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.positionCode).toBe('HS');
    expect(res.rows[0].preview.gradeCode).toBe('G1');
    expect(res.rows[0].preview.divisionCode).toBeUndefined();
    expect(res.rows[0].preview.departmentCode).toBe('DEPT-OPS');
    expect(res.rows[0].incomplete).not.toContain('grade');
    expect(res.rows[0].notes.join(' ')).toContain('G1');
  });

  it('resolves hyphenated heads without grade (SPV-SC, AS-SRV — not legacy splits)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.employee.findMany.mockResolvedValue([
      { id: 'emp-1', nip: 'IGD.23-0008' },
      { id: 'emp-2', nip: 'IGD.23-0009' },
    ]);
    const spv = [...CLEAN_ROW];
    spv[4] = 'SPV-SC';
    spv[5] = '';
    const as = [...CLEAN_ROW];
    as[1] = 'IGD.23-0009';
    as[4] = 'AS-SRV';
    as[5] = '';
    const res = await imports.dryRun(await payrollBuffer([spv, as]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.positionCode).toBe('SPV-SC');
    expect(res.rows[0].preview.gradeCode).toBe('G1');
    expect(res.rows[0].incomplete).not.toContain('jabatan');
    expect(res.rows[0].incomplete).not.toContain('grade');
    expect(res.rows[1].status).toBe('ok');
    expect(res.rows[1].preview.positionCode).toBe('AS-SRV');
    expect(res.rows[1].preview.gradeCode).toBe('G1');
    expect(res.rows[1].incomplete).not.toContain('jabatan');
    expect(res.rows[1].incomplete).not.toContain('grade');
  });

  it('resolves AS-SE (live prod head, rank 5) with G1 autofill', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const row = [...CLEAN_ROW];
    row[4] = 'AS-SE';
    row[5] = '';
    const res = await imports.dryRun(await payrollBuffer([row]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.positionCode).toBe('AS-SE');
    expect(res.rows[0].preview.gradeCode).toBe('G1');
    expect(res.rows[0].incomplete).not.toContain('jabatan');
    expect(res.rows[0].incomplete).not.toContain('grade');
  });

  it('validates STATUS KELUARGA strictly when present, nulls empty', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.employee.findMany.mockResolvedValue([
      { id: 'emp-1', nip: 'IGD.23-0008' },
      { id: 'emp-2', nip: 'IGD.23-0009' },
      { id: 'emp-3', nip: 'IGD.23-0010' },
    ]);
    const bad = [...CLEAN_ROW];
    bad[13] = 'K-5';
    const empty = [...CLEAN_ROW];
    empty[1] = 'IGD.23-0009';
    empty[13] = '';
    const lower = [...CLEAN_ROW];
    lower[1] = 'IGD.23-0010';
    lower[13] = 'k2';
    const res = await imports.dryRun(await payrollBuffer([bad, empty, lower]));
    expect(res.rows[0].status).toBe('error');
    expect(res.rows[0].errors.join(' ')).toContain('STATUS KELUARGA');
    expect(res.rows[1].status).toBe('ok');
    expect(res.rows[1].preview.familyStatus).toBeNull();
    expect(res.rows[2].status).toBe('ok');
    expect(res.rows[2].preview.familyStatus).toBe('K-2');
  });

  it('marks grade incomplete when the G1 master row is missing', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.grade.findMany.mockResolvedValue([{ id: 'g-2', code: 'G2' }]);
    const head = [...CLEAN_ROW];
    head[4] = 'HEADSTORE';
    head[5] = '';
    const res = await imports.dryRun(await payrollBuffer([head]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].preview.gradeCode).toBeNull();
    expect(res.rows[0].incomplete).toContain('grade');
  });

  it('rejects unknown jabatan as a row error (cannot be imported)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const unknown = [...CLEAN_ROW];
    unknown[4] = 'SUPERVISOR';
    unknown[5] = '';
    const empty = [...CLEAN_ROW];
    empty[4] = '';
    empty[5] = '';
    const res = await imports.dryRun(await payrollBuffer([unknown, empty]));
    expect(res.rows[0].status).toBe('error');
    expect(res.rows[0].errors.join(' ')).toContain('JABATAN');
    expect(res.rows[0].errors.join(' ')).toContain('SUPERVISOR');
    expect(res.rows[1].status).toBe('error');
    expect(res.rows[1].errors.join(' ')).toContain('JABATAN');
  });

  it('splits "/" names and tolerates unknown grade suffixes', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const row = [...CLEAN_ROW];
    row[0] = 'MUHAMMAD RIDWAN/MEI DEWI';
    row[4] = 'ADM/CS';
    row[5] = 'ACE';
    const res = await imports.dryRun(await payrollBuffer([row]));
    expect(res.rows[0].status).toBe('ok');
    expect(res.rows[0].name).toBe('MUHAMMAD RIDWAN');
    expect(res.rows[0].notes.join(' ')).toContain('MEI DEWI');
    expect(res.rows[0].preview.positionCode).toBe('CS');
    expect(res.rows[0].incomplete).toContain('grade');
  });

  it('rejects multiple rows for the same existing employee', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const res = await imports.dryRun(await payrollBuffer([CLEAN_ROW, CLEAN_ROW]));
    expect(res.valid).toBe(0);
    expect(res.invalid).toBe(2);
    expect(res.rows.every((r: any) => r.status === 'error')).toBe(true);
    expect(res.rows[0].errors.join(' ')).toContain('1 karyawan hanya boleh 1 draft');
    expect(res.rows[1].errors.join(' ')).toContain('1 karyawan hanya boleh 1 draft');
    expect(res.multiRowEmployees).toEqual(['IGD.23-0008']);
  });

  it('rejects multiple rows for the same new NIP', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    const res = await imports.dryRun(
      await payrollBuffer([
        ['AYU LESTARI', 'IGD.26-0001', 'ayu@igd.local', '0811', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1'],
        ['AYU LESTARI', 'IGD.26-0001', 'ayu2@igd.local', '0812', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1'],
      ]),
    );
    expect(res.valid).toBe(0);
    expect(res.rows[0].status).toBe('error');
    expect(res.rows[0].errors.join(' ')).toContain('1 karyawan hanya boleh 1 draft');
    expect(res.rows[1].status).toBe('error');
    expect(res.rows[1].errors.join(' ')).toContain('1 karyawan hanya boleh 1 draft');
    expect(res.multiRowEmployees).toEqual(['IGD.26-0001']);
  });
});

describe('ContractsImportService commit (IGDERP-298)', () => {
  function stubTx(prisma: any, contractNumber = 'CTR-202611-ABCDEF') {
    const tx: any = {
      user: { create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })) },
      employee: {
        create: jest.fn(async ({ data }: any) => ({ id: 'emp-new', ...data })),
        findUniqueOrThrow: jest.fn(async () => ({ id: 'emp-new' })),
      },
      contract: { create: jest.fn(async ({ data }: any) => ({ id: 'c-new', contractNumber, ...data })) },
      userBranch: { create: jest.fn(async (a: any) => a.data) },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
    return tx;
  }

  it('creates caps-deferred drafts for existing employees', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null); // number availability
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW]));
    expect(res.created).toHaveLength(1);
    expect(res.created[0]).toMatchObject({ rowNumber: 2, nip: 'IGD.23-0008' });
    expect(res.created[0].isNew).toBeFalsy();
    expect(res.created[0].updated).toBeFalsy();
    expect(res.created[0].tempPassword).toBeUndefined();
    expect(res.skipped).toHaveLength(0);
    const data = prisma.contract.create.mock.calls[0][0].data;
    expect(data.status).toBe('draft');
    expect(data.type).toBe('pkwt');
    expect(data.contractBranches.create).toEqual([{ branchId: 'b-1', isPrimary: true }]);
    // Family + salary + education snapshots persisted on the existing
    // employee as well (detail pages read employee.basicSalary, not the draft's).
    expect(prisma.employee.update).toHaveBeenCalledWith({
      where: { id: 'emp-1' },
      data: { familyStatus: 'K-0', basicSalary: 1400000, education: 'SMA' },
    });
    // NIP mirror: existing rows (matched by employee_code) get nip filled once,
    // guarded by nip: null so an HR-entered NIP is never overwritten.
    expect(prisma.employee.updateMany).toHaveBeenCalledWith({
      where: { id: 'emp-1', nip: null },
      data: { nip: 'IGD.23-0008' },
    });
    // Caps deferred: a 40-month PKWT draft commits without complaint.
    expect(prisma.contract.count).not.toHaveBeenCalled();
  });

  it('refreshes the existing draft in place for an existing employee', async () => {
    const { imports, contracts, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findFirst.mockImplementation(async (a: any) =>
      a.where?.employeeId === 'emp-1' && a.where?.status === 'draft'
        ? { id: 'c-draft-1', contractNumber: 'CTR-DRAFT-1', status: 'draft' }
        : null,
    );
    const refresh = jest.fn(async (id: any, dto: any) => ({
      id,
      contractNumber: 'CTR-DRAFT-1',
      ...dto,
    }));
    contracts.refreshDraftFromImport = refresh;
    const createSpy = jest.spyOn(contracts, 'create');
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW]));
    expect(prisma.contract.findFirst).toHaveBeenCalledWith({
      where: { employeeId: 'emp-1', status: 'draft' },
      orderBy: { createdAt: 'desc' },
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('c-draft-1', {
      type: 'pkwt',
      startDate: '2023-10-01',
      endDate: '2027-02-28',
      basicSalary: 1400000,
      positionId: 'pos-tc',
      gradeId: 'g-2',
      divisionId: 'div-srv',
      departmentId: 'dept-ops',
      branchIds: ['b-1'],
      primaryBranchId: 'b-1',
    });
    expect(createSpy).not.toHaveBeenCalled();
    expect(prisma.contract.create).not.toHaveBeenCalled();
    expect(res.created).toHaveLength(1);
    expect(res.created[0]).toMatchObject({
      rowNumber: 2,
      nip: 'IGD.23-0008',
      contractNumber: 'CTR-DRAFT-1',
      updated: true,
    });
    expect(prisma.employee.update).toHaveBeenCalledWith({
      where: { id: 'emp-1' },
      data: { familyStatus: 'K-0', basicSalary: 1400000, education: 'SMA' },
    });
    expect(prisma.employee.updateMany).toHaveBeenCalledWith({
      where: { id: 'emp-1', nip: null },
      data: { nip: 'IGD.23-0008' },
    });
  });

  it('passes corrected import-owned values through when refreshing a draft', async () => {
    const { imports, contracts, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findFirst.mockImplementation(async (a: any) =>
      a.where?.status === 'draft'
        ? { id: 'c-draft-1', contractNumber: 'CTR-DRAFT-1', status: 'draft' }
        : null,
    );
    const refresh = jest.fn(async (id: any, dto: any) => ({
      id,
      contractNumber: 'CTR-DRAFT-1',
      ...dto,
    }));
    contracts.refreshDraftFromImport = refresh;
    const corrected = [...CLEAN_ROW];
    corrected[5] = 1; // grade G1
    corrected[7] = 'PKWTT';
    corrected[9] = ''; // permanent — no end date
    corrected[11] = 1750000;
    corrected[13] = 'K-2';
    const res = await imports.commit(await payrollBuffer([corrected]));
    expect(res.created).toHaveLength(1);
    expect(res.created[0].updated).toBe(true);
    expect(refresh).toHaveBeenCalledWith('c-draft-1', {
      type: 'pkwtt',
      startDate: '2023-10-01',
      endDate: null,
      basicSalary: 1750000,
      positionId: 'pos-tc',
      gradeId: 'g-1',
      divisionId: 'div-srv',
      departmentId: 'dept-ops',
      branchIds: ['b-1'],
      primaryBranchId: 'b-1',
    });
    expect(prisma.employee.update).toHaveBeenCalledWith({
      where: { id: 'emp-1' },
      data: { familyStatus: 'K-2', basicSalary: 1750000, education: 'SMA' },
    });
  });

  it('creates a draft when an existing employee has no draft', async () => {
    const { imports, contracts, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findFirst.mockResolvedValue(null);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    const refresh = jest.fn();
    contracts.refreshDraftFromImport = refresh;
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW]));
    expect(prisma.contract.findFirst).toHaveBeenCalledWith({
      where: { employeeId: 'emp-1', status: 'draft' },
      orderBy: { createdAt: 'desc' },
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(prisma.contract.create).toHaveBeenCalledTimes(1);
    expect(res.created).toHaveLength(1);
    expect(res.created[0].updated).toBeFalsy();
  });

  it('skips multi-row same-employee groups at commit', async () => {
    const { imports, contracts, prisma }: any = await boot();
    stubMasters(prisma);
    const refresh = jest.fn();
    contracts.refreshDraftFromImport = refresh;
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW, CLEAN_ROW]));
    expect(res.valid).toBe(0);
    expect(res.created).toHaveLength(0);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped.every((s: any) => s.errors.join(' ').includes('1 karyawan hanya boleh 1 draft'))).toBe(
      true,
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('persists GAJI POKOK on the existing employee when family status is empty', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null); // number availability
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    const noFam = [...CLEAN_ROW];
    noFam[13] = ''; // STATUS KELUARGA empty -> preview.familyStatus null
    const res = await imports.commit(await payrollBuffer([noFam]));
    expect(res.created).toHaveLength(1);
    // Salary + education snapshots still land on the employee row (detail reads them).
    expect(prisma.employee.update).toHaveBeenCalledWith({
      where: { id: 'emp-1' },
      data: { basicSalary: 1400000, education: 'SMA' },
    });
  });

  it('keeps the row when the NIP cannot be mirrored (NIP already taken)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    // Another employee already holds this NIP -> unique clash, not a row error.
    prisma.employee.updateMany.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW]));
    expect(res.skipped).toHaveLength(0);
    expect(res.created).toHaveLength(1);
  });

  it('provisions user + employee + draft for new NIPs without any temp password', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null);
    const tx = stubTx(prisma);
    const res = await imports.commit(
      await payrollBuffer([
        ['AYU LESTARI', 'IGD.26-0001', 'ayu@igd.local', '0811', 'TEKNISI', 2, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1', 'K-2'],
      ]),
    );
    expect(res.created).toHaveLength(1);
    expect(res.created[0].isNew).toBe(true);
    expect(res.created[0].updated).toBeFalsy();
    // First-login flow: no temp password is issued — the key must be absent.
    expect('tempPassword' in res.created[0]).toBe(false);
    const userData = tx.user.create.mock.calls[0][0].data;
    expect(userData).toMatchObject({
      email: 'ayu@igd.local',
      phone: '0811',
      fullName: 'AYU LESTARI',
      passwordHash: 'hashed',
      mustChangePassword: true,
    });
    const empData = tx.employee.create.mock.calls[0][0].data;
    expect(empData).toMatchObject({
      nip: 'IGD.26-0001', // payroll NIP is the employee number
      education: 'S1',
      familyStatus: 'K-2',
    });
    expect(Number(empData.basicSalary)).toBe(1200000);
    const cData = tx.contract.create.mock.calls[0][0].data;
    expect(cData.status).toBe('draft');
    expect(cData.positionId).toBe('pos-tc');
  });

  it('provisions NIP-less new rows with nip null and no temp password', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null);
    const tx = stubTx(prisma);
    const res = await imports.commit(
      await payrollBuffer([
        ['AYU BARU', '', 'ayubaru@igd.local', '0811', 'TEKNISI', 2, '', 'TRIAL', 45200, 45290, 'BR-001', 1200000, 'S1', 'K-2'],
      ]),
    );
    expect(res.created).toHaveLength(1);
    expect(res.created[0].isNew).toBe(true);
    expect(res.created[0].nip).toBeUndefined();
    expect('tempPassword' in res.created[0]).toBe(false);
    const userData = tx.user.create.mock.calls[0][0].data;
    expect(userData).toMatchObject({ email: 'ayubaru@igd.local', mustChangePassword: true });
    expect(tx.employee.create.mock.calls[0][0].data.nip).toBeNull();
  });

  it('commits email-matched NIP-less rows as drafts (no second account)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.employee.findMany.mockResolvedValue([
      { id: 'emp-1', nip: 'IGD.23-0008', user: { email: 'lama@igd.local' } },
      { id: 'emp-nonip', nip: null, user: { email: 'baru@igd.local' } },
    ]);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-nonip' });
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    const res = await imports.commit(
      await payrollBuffer([
        ['BARU LESTARI', '', 'baru@igd.local', '0811', 'TEKNISI', 1, '', 'TRIAL', 45200, 45290, '', 1200000, 'SMA'],
      ]),
    );
    expect(res.created).toHaveLength(1);
    expect(res.created[0].isNew).toBeFalsy();
    const data = prisma.contract.create.mock.calls[0][0].data;
    expect(data.employeeId).toBe('emp-nonip');
    expect(data.status).toBe('draft');
    // No intake ran: the mirror guard only backfills when the row carries a NIP.
    expect(prisma.employee.updateMany).not.toHaveBeenCalled();
  });

  it('skips error rows and reports them', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-x', contractNumber: 'CTR-X', ...data }));
    const ghost = [...CLEAN_ROW];
    ghost[1] = 'IGD.00-0000';
    ghost[2] = ''; // no email -> intake identity missing
    const res = await imports.commit(await payrollBuffer([CLEAN_ROW, ghost]));
    expect(res.created).toHaveLength(1);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].errors.join(' ')).toMatch(/EMAIL wajib/);
  });

  it('commits only the requested rowNumbers when chunked (dev2-346)', async () => {
    const { imports, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockResolvedValue(null); // number availability
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-new',
      contractNumber: 'CTR-202611-ABCDEF',
      ...data,
    }));
    const buf = await payrollBuffer([CLEAN_ROW]);
    // CLEAN_ROW lands on Excel row 2 (row 1 = headers).
    const chunk = await imports.commit(buf, [2]);
    expect(chunk.created).toHaveLength(1);
    expect(chunk.created[0]).toMatchObject({ rowNumber: 2, nip: 'IGD.23-0008' });
    // A batch that names no valid row writes nothing (no whole-file fallback).
    const empty = await imports.commit(buf, [99]);
    expect(empty.created).toHaveLength(0);
    expect(empty.skipped).toHaveLength(0);
    expect(prisma.contract.create).toHaveBeenCalledTimes(1);
  });
});

describe('ContractsService create (IGDERP-299 D1)', () => {
  it('rejects fresh rows for employees holding an active contract', async () => {
    const { contracts, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findFirst.mockImplementation(async (a: any) =>
      a.where?.status === 'draft' ? null : { id: 'c-active', status: 'active' },
    );
    await expect(
      contracts.create({ employeeId: 'emp-1', type: 'pkwt', startDate: '2026-01-01', endDate: '2026-12-31' } as any),
    ).rejects.toThrow(/aktif/);
  });

  it('allows renewals linked via previousContractId', async () => {
    const { contracts, prisma }: any = await boot();
    stubMasters(prisma);
    prisma.contract.findUnique.mockImplementation(async (a: any) => {
      if (a.where?.id === 'c-prev') return { id: 'c-prev', employeeId: 'emp-1' };
      if (a.where?.contractNumber) return null;
      return { id: 'emp-1' };
    });
    prisma.contract.findFirst.mockImplementation(async (a: any) =>
      a.where?.status === 'draft' ? null : { id: 'c-active', status: 'active' },
    );
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-new', ...data }));
    const made = await contracts.create(
      { employeeId: 'emp-1', type: 'pkwt', startDate: '2026-01-01', endDate: '2026-06-30', previousContractId: 'c-prev' } as any,
      { deferCaps: true },
    );
    expect(made.id).toBe('c-new');
  });
});

describe('ContractsService activation gate (IGDERP-271)', () => {
  function draftExisting(over: any = {}) {
    return {
      id: 'c-draft',
      status: 'draft',
      employeeId: 'emp-1',
      type: 'pkwt',
      startDate: new Date('2023-10-01'),
      endDate: new Date('2024-09-30'),
      positionId: 'pos-tc',
      gradeId: 'g-2',
      basicSalary: 1400000,
      contractWorkingLocations: [],
      contractBranches: [{ branchId: 'b-1' }],
      ...over,
    };
  }

  it('refuses activation of incomplete drafts', async () => {
    const { contracts, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue(
      draftExisting({ positionId: null, gradeId: null, basicSalary: null, contractWorkingLocations: [], contractBranches: [] }),
    );
    await expect(contracts.update('c-draft', { status: 'active' } as any)).rejects.toThrow(
      /position.*grade.*basic salary.*penempatan/,
    );
  });

  it('activates complete drafts, links the chain and enforces caps', async () => {
    const { contracts, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue(draftExisting());
    prisma.contract.count.mockResolvedValue(0);
    prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-tc', gradeId: 'g-2' });
    const tx: any = {
      contractWorkingLocation: mockDelegate(),
      contractBranch: mockDelegate(),
      contract: {
        ...mockDelegate(),
        findFirst: jest.fn(async () => ({ id: 'c-prev', status: 'active' })),
        update: jest.fn(async (a: any) => ({ id: a.where.id, ...a.data })),
      },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
    const updated = await contracts.update('c-draft', { status: 'active' } as any);
    expect(updated.status).toBe('active');
    expect(updated.previousContractId).toBe('c-prev');
    expect(updated.changeReason).toBe('renewal');
    expect(tx.contract.update).toHaveBeenCalledWith({ where: { id: 'c-prev' }, data: { status: 'renewed' } });
  });

  it('rejects activation that breaks stage caps', async () => {
    const { contracts, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue(
      draftExisting({ endDate: new Date('2027-12-31') }), // >12mo PKWT
    );
    await expect(contracts.update('c-draft', { status: 'active' } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects ref edits on active contracts', async () => {
    const { contracts, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({ ...draftExisting(), status: 'active' });
    await expect(contracts.update('c-draft', { positionId: 'pos-x' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('buildImportTemplate', () => {
  it('pre-fills all current employees with master data, sorted by name', async () => {
    const { imports, prisma }: any = await boot();
    prisma.employee.findMany.mockResolvedValue([
      {
        nip: 'IGD.23-0008',
        hireDate: new Date('2023-10-01'),
        basicSalary: '1400000.00',
        user: { fullName: 'BINTANG PERMATA', email: 'bintang@igd.local', phone: '0811' },
        position: { code: 'TC' },
        division: { code: 'DIV-OPS-SRV' },
        branch: { code: 'BR-001' },
      },
      {
        nip: 'IGD.19-0004',
        hireDate: new Date('2019-01-01'),
        basicSalary: null,
        user: { fullName: null },
        position: null,
        division: null,
        branch: null,
      },
    ]);
    prisma.branch.findMany.mockResolvedValue([{ code: 'BR-001', name: 'IGD Jember Pusat' }]);
    prisma.position.findMany.mockResolvedValue([
      { code: 'TC', name: 'STAFF TEKNISI', rank: 6, departmentId: 'd1', divisionId: 'v1' },
    ]);
    prisma.department.findMany.mockResolvedValue([{ id: 'd1', code: 'DEPT-OPS' }]);
    prisma.division.findMany.mockResolvedValue([{ id: 'v1', code: 'DIV-OPS-SRV' }]);
    const buf = await imports.buildImportTemplate();
    const { parseContractImportBuffer } = require('../../../shared/utils/contract-import-template');
    const rows = await parseContractImportBuffer(buf);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: 'BINTANG PERMATA',
      nip: 'IGD.23-0008',
      jabatan: 'TC',
    });
    expect(rows[0].basicSalaryRaw).toBe(1400000);
    // Nameless employee falls back to NIP so the row still matches on re-upload.
    expect(rows[1].name).toBe('IGD.19-0004');
    expect(prisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );
  });
});
