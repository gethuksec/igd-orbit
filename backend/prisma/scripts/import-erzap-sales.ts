import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import type {
  ErzapParseOptions,
  ErzapParseResult,
  ErzapParsedInvoice,
  ErzapParsedItem,
  ErzapParsedPayment,
} from '../../src/shared/utils/erzap-sales-parser';

type ErzapInvoice = ErzapParsedInvoice;
type ErzapInvoiceItem = ErzapParsedItem;
type ErzapPayment = ErzapParsedPayment;

interface ErzapSalesParserModule {
  parseErzapSalesWorkbook: (
    filePath: string,
    options?: ErzapParseOptions,
  ) => Promise<ErzapParseResult> | ErzapParseResult;
  DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES: readonly string[];
}

function loadErzapSalesParser(): ErzapSalesParserModule {
  const candidates = [
    '../../src/shared/utils/erzap-sales-parser',
    '../../dist/src/shared/utils/erzap-sales-parser',
  ];
  const errors: string[] = [];
  for (const candidate of candidates) {
    try {
      const loaded = require(candidate) as Partial<ErzapSalesParserModule>;
      const parseFn = loaded.parseErzapSalesWorkbook;
      if (typeof parseFn === 'function') {
        const defaultCodes = Array.isArray(
          loaded.DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES,
        )
          ? loaded.DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES
          : [];
        return {
          parseErzapSalesWorkbook: parseFn,
          DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES: defaultCodes,
        };
      }
      errors.push(`${candidate}: missing parseErzapSalesWorkbook export`);
    } catch (error) {
      errors.push(
        `${candidate}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  throw new Error(
    `Unable to load erzap-sales-parser from src or dist: ${errors.join(' | ')}`,
  );
}

interface TransferOutletTargetConfig {
  branchCode?: string;
  warehouseCode?: string;
}

type TransferOutletTargetValue = string | TransferOutletTargetConfig;

interface MappingConfig {
  outlets?: Record<string, string>;
  warehouses?: Record<string, string>;
  internalServiceCustomerCodes?: string[];
  transferOutletTargets?: Record<string, TransferOutletTargetValue>;
  salesUsers?: Record<string, string>;
  operatorUsers?: Record<string, string>;
  fallbackCashierEmail?: string;
  expeditions?: Record<string, string>;
  barcodeOverrides?: Record<string, string>;
  customerCodeOverrides?: Record<string, string>;
  customerTypes?: Record<string, string>;
  autoStripDecimalBarcodes?: boolean;
  autoCreateMissingProducts?: boolean;
  autoCreateMissingCustomers?: boolean;
  autoCreateMissingExpeditions?: boolean;
}

interface BranchRow {
  id: string;
  code: string;
  name: string;
  type: string;
  outletLevel: number;
  isActive: boolean;
  deletedAt: Date | null;
}

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  type: string;
  scope: string;
  outletId: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

interface ProductRow {
  id: string;
  barcode: string | null;
  sku: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

interface CustomerRow {
  id: string;
  customerCode: string;
  name: string;
  phone: string | null;
  alternatePhone: string | null;
  linkedBranchId: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

interface SupplierRow {
  id: string;
  supplierCode: string;
  name: string;
  linkedBranchId: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

interface UserRow {
  id: string;
  email: string;
  username: string | null;
  fullName: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

interface ExpeditionRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

interface PaymentMethodRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

interface PaymentTermRow {
  id: string;
  code: string;
  name: string;
  days: number;
  isActive: boolean;
  deletedAt: Date | null;
}

interface CustomerTypeRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

interface CategoryRow {
  id: string;
  code: string;
  name: string;
}

interface BrandRow {
  id: string;
  code: string;
  name: string;
}

interface UnitRow {
  id: string;
  code: string;
  name: string;
}

interface CustomerTierRow {
  id: string;
  code: string;
  name: string;
}

interface ProductLookupResult {
  product: ProductRow | null;
  matchedBarcode: string | null;
  viaOverride: boolean;
  viaDecimalStrip: boolean;
  decimalStrippedBarcode: string | null;
  decimalStripProduct: ProductRow | null;
}

interface FinancialMismatch {
  transactionNumber: string;
  rowNumbers: number[];
  status: string;
  total: number;
  expectedTotalFromComponents: number;
  totalDiff: number;
  subtotal: number;
  itemsSubtotal: number;
  itemsDiff: number;
  reasons: string[];
}

type ResolutionSource = 'mapping' | 'default' | 'db-name-fallback' | 'unmapped';

interface OutletResolution {
  branch: BranchRow | null;
  requestedCode: string | null;
  source: ResolutionSource;
}

interface WarehouseResolution {
  warehouse: WarehouseRow | null;
  requestedCode: string | null;
  source: ResolutionSource;
}

type UserMatchMethod =
  'mapping' | 'mapping-missing' | 'exact' | 'token' | 'ambiguous' | 'unmatched';

interface UserMatchResult {
  input: string;
  method: UserMatchMethod;
  user: UserRow | null;
  candidates: UserRow[];
}

const DEFAULT_OUTLET_MAPPING: Record<string, string> = {
  'IGD Jember - Spare Part': 'BR-001',
  'IGD Kalisat - Spare Part': 'BR-002',
  'iSaid Jember - Spare Part': 'BR-003',
};

const DEFAULT_WAREHOUSE_MAPPING: Record<string, string> = {
  'IGD Jember - Spare Part': 'WH-JBR-SPR',
  'IGD Kalisat - Spare Part': 'WH-KLS-SPR',
  'iSaid Jember - Spare Part': 'WH-ISA-SPR',
};

function printUsage(): void {
  console.log(
    [
      'Usage:',
      '  tsx prisma/scripts/import-erzap-sales.ts --file <erzap.xlsx> [options]',
      '',
      'Options:',
      '  --file <path>             Required Erzap historical sales .xlsx file',
      '  --mapping <path>          Optional JSON mapping config (erzap-mapping.example.json)',
      '  --dry-run                 Read-only preflight report (default)',
      '  --json-report <path>      Write the full JSON preflight report to this path',
      '  --commit                  Commit history-only sales import after GO preflight',
      '  --batch-id <id>           Commit batch id (default erzap-sales-YYYYMMDD-HHMMSS)',
      '  --chunk-size <n>          Commit invoice chunk size (default 100)',
      '  --rollback <batchId>      Delete imported sales rows for a batch',
      '  --rollback-masters        With --rollback, also delete empty tagged products/customers',
    ].join('\n'),
  );
}

function die(message: string, exitCode = 1): never {
  console.error(`ERROR: ${message}`);
  process.exit(exitCode);
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value !== null && value !== undefined) {
    const parsed = Number(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function fmtMoney(value: number): string {
  return `Rp ${round2(value).toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtBool(value: boolean): string {
  return value ? 'yes' : 'no';
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('62')) digits = `0${digits.slice(2)}`;
  return digits;
}

function makeExpeditionCode(rawName: string, usedCodes: Set<string>): string {
  const normalized = normalizeName(rawName) || rawName.trim().toLowerCase();
  for (let attempt = 1; ; attempt += 1) {
    const input = attempt === 1 ? normalized : `${normalized}|${attempt}`;
    const digest = crypto
      .createHash('sha256')
      .update(input)
      .digest('hex')
      .toUpperCase();
    const code = `ERZ${digest.slice(0, 7)}`;
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }
}

function readItemTextField(
  item: ErzapInvoiceItem,
  keys: string[],
): string | null {
  const record = item as unknown as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

function makeDefaultBatchId(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `erzap-sales-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(
    date.getDate(),
  )}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function sanitizeCustomerPhone(rawPhone: string | null | undefined): {
  phone: string | null;
  rawPhoneKeptInNotes: boolean;
} {
  const raw = String(rawPhone ?? '').trim();
  if (!raw) return { phone: null, rawPhoneKeptInNotes: false };
  const first = raw.split('/')[0].trim().replace(/\s+/g, ' ');
  const phone = first || null;
  return { phone, rawPhoneKeptInNotes: !phone };
}

function resolveCustomerTierCode(rawTier: string | null | undefined): string {
  const normalized = normalizeName(String(rawTier ?? ''));
  if (normalized === 'silver') return 'SILVER';
  if (normalized === 'gold') return 'GOLD';
  if (normalized === 'platinum') return 'PLATINUM';
  return 'USER';
}

function resolveProductByErzapBarcode(
  barcode: string,
  mapping: MappingConfig,
  productByBarcode: Map<string, ProductRow>,
): ProductLookupResult {
  const overrideTarget =
    lookupRecordCi(mapping.barcodeOverrides, barcode) ?? null;
  if (overrideTarget) {
    const overrideProduct = productByBarcode.get(overrideTarget) ?? null;
    return {
      product: overrideProduct,
      matchedBarcode: overrideProduct ? overrideTarget : null,
      viaOverride: true,
      viaDecimalStrip: false,
      decimalStrippedBarcode: null,
      decimalStripProduct: null,
    };
  }

  const exactProduct = productByBarcode.get(barcode) ?? null;
  if (exactProduct) {
    return {
      product: exactProduct,
      matchedBarcode: barcode,
      viaOverride: false,
      viaDecimalStrip: false,
      decimalStrippedBarcode: null,
      decimalStripProduct: null,
    };
  }

  const stripMatch = barcode.match(/^(\d+)\.\d+$/);
  const decimalStrippedBarcode = stripMatch ? stripMatch[1] : null;
  const decimalStripProduct = decimalStrippedBarcode
    ? (productByBarcode.get(decimalStrippedBarcode) ?? null)
    : null;
  if (
    mapping.autoStripDecimalBarcodes === true &&
    decimalStripProduct &&
    decimalStripProduct.isActive &&
    !decimalStripProduct.deletedAt
  ) {
    return {
      product: decimalStripProduct,
      matchedBarcode: decimalStrippedBarcode,
      viaOverride: false,
      viaDecimalStrip: true,
      decimalStrippedBarcode,
      decimalStripProduct,
    };
  }

  return {
    product: null,
    matchedBarcode: null,
    viaOverride: false,
    viaDecimalStrip: false,
    decimalStrippedBarcode,
    decimalStripProduct,
  };
}

function resolveCustomerTypeMapping(
  tipePenjualan: string,
  mapping: MappingConfig,
  byCode: Map<string, CustomerTypeRow>,
  byName: Map<string, CustomerTypeRow>,
): {
  customerType: CustomerTypeRow | null;
  source:
    'mapping' | 'exact' | 'default-direct' | 'mapping-missing' | 'missing';
  error: string | null;
} {
  const mappedTarget = lookupRecordCi(mapping.customerTypes, tipePenjualan);
  if (mappedTarget) {
    const targetKey = normalizeKey(mappedTarget);
    const found = byCode.get(targetKey) ?? byName.get(targetKey) ?? null;
    if (found) {
      return { customerType: found, source: 'mapping', error: null };
    }
    return {
      customerType: null,
      source: 'mapping-missing',
      error: `mapping.customerTypes["${tipePenjualan}"] -> "${mappedTarget}" is not an active CustomerType`,
    };
  }

  const key = normalizeKey(tipePenjualan);
  const exact = key ? (byCode.get(key) ?? byName.get(key) ?? null) : null;
  if (exact) {
    return { customerType: exact, source: 'exact', error: null };
  }

  const directDefault = byCode.get('direct') ?? byName.get('direct') ?? null;
  if (directDefault) {
    return {
      customerType: directDefault,
      source: 'default-direct',
      error: null,
    };
  }

  return {
    customerType: null,
    source: 'missing',
    error: `Cannot resolve tipePenjualan "${tipePenjualan || '(blank)'}" to an active CustomerType (default Direct not found)`,
  };
}

function findMasterByNameOrCode<T extends { code: string; name: string }>(
  rows: T[],
  value: string | null | undefined,
): T | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const key = normalizeKey(raw);
  return (
    rows.find((row) => normalizeKey(row.code) === key) ??
    rows.find((row) => normalizeKey(row.name) === key) ??
    null
  );
}

function lookupRecordCi(
  record: Record<string, string> | undefined,
  key: string,
): string | undefined {
  if (!record || typeof record !== 'object') return undefined;
  const target = normalizeKey(key);
  for (const [entryKey, entryValue] of Object.entries(record)) {
    if (
      normalizeKey(entryKey) === target &&
      typeof entryValue === 'string' &&
      entryValue.trim() !== ''
    ) {
      return entryValue.trim();
    }
  }
  return undefined;
}

function lookupUserMapping(
  record: Record<string, string> | undefined,
  key: string,
): string | undefined {
  return lookupRecordCi(record, key);
}

function formatWarning(warning: unknown): string {
  if (typeof warning === 'string') return warning;
  if (warning && typeof warning === 'object') {
    const rec = warning as Record<string, unknown>;
    const rowValue = rec.rowNumber ?? rec.row ?? rec.rowNumbers;
    const messageValue =
      rec.message ??
      rec.reason ??
      rec.detail ??
      rec.code ??
      JSON.stringify(warning);
    const rowText = Array.isArray(rowValue)
      ? rowValue.join(',')
      : rowValue !== undefined
        ? String(rowValue)
        : '';
    return rowText
      ? `row ${rowText}: ${String(messageValue)}`
      : String(messageValue);
  }
  return String(warning);
}

function readNumericStat(stats: unknown, keys: string[]): number | undefined {
  if (!stats || typeof stats !== 'object') return undefined;
  const rec = stats as Record<string, unknown>;
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function formatStatsSummary(stats: unknown): string {
  if (!stats || typeof stats !== 'object') return String(stats ?? 'n/a');
  const rec = stats as Record<string, unknown>;
  const entries = Object.entries(rec).filter(
    ([, value]) => value === null || typeof value !== 'object',
  );
  if (entries.length === 0) return JSON.stringify(stats);
  return entries.map(([key, value]) => `${key}=${String(value)}`).join(', ');
}

function loadMapping(mappingPath: string): MappingConfig {
  let raw: string;
  try {
    raw = fs.readFileSync(mappingPath, 'utf8');
  } catch (error) {
    die(
      `Unable to read mapping file ${mappingPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    die(
      `Mapping file ${mappingPath} is not valid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    die(`Mapping file ${mappingPath} must contain a JSON object.`);
  }
  return parsed as MappingConfig;
}

function resolveOutlet(
  outletName: string,
  mapping: MappingConfig,
  branches: BranchRow[],
): OutletResolution {
  const mappedCode = lookupRecordCi(mapping.outlets, outletName);
  const defaultCode = lookupRecordCi(DEFAULT_OUTLET_MAPPING, outletName);
  const requestedCode = mappedCode ?? defaultCode ?? null;
  const source: ResolutionSource = mappedCode
    ? 'mapping'
    : defaultCode
      ? 'default'
      : 'unmapped';

  if (requestedCode) {
    const branch =
      branches.find(
        (candidate) =>
          normalizeKey(candidate.code) === normalizeKey(requestedCode),
      ) ?? null;
    return { branch, requestedCode, source };
  }

  const branchByName =
    branches.find(
      (candidate) => normalizeKey(candidate.name) === normalizeKey(outletName),
    ) ?? null;
  if (branchByName) {
    return {
      branch: branchByName,
      requestedCode: branchByName.code,
      source: 'db-name-fallback',
    };
  }

  return { branch: null, requestedCode: null, source: 'unmapped' };
}

function resolveWarehouse(
  warehouseName: string,
  mapping: MappingConfig,
  warehouses: WarehouseRow[],
): WarehouseResolution {
  const mappedCode = lookupRecordCi(mapping.warehouses, warehouseName);
  const defaultCode = lookupRecordCi(DEFAULT_WAREHOUSE_MAPPING, warehouseName);
  const requestedCode = mappedCode ?? defaultCode ?? null;
  const source: ResolutionSource = mappedCode
    ? 'mapping'
    : defaultCode
      ? 'default'
      : 'unmapped';

  if (requestedCode) {
    const warehouse =
      warehouses.find(
        (candidate) =>
          normalizeKey(candidate.code) === normalizeKey(requestedCode),
      ) ?? null;
    return { warehouse, requestedCode, source };
  }

  const warehouseByName =
    warehouses.find(
      (candidate) =>
        normalizeKey(candidate.name) === normalizeKey(warehouseName),
    ) ?? null;
  if (warehouseByName) {
    return {
      warehouse: warehouseByName,
      requestedCode: warehouseByName.code,
      source: 'db-name-fallback',
    };
  }

  return { warehouse: null, requestedCode: null, source: 'unmapped' };
}

function matchUser(
  input: string,
  mappingRecord: Record<string, string> | undefined,
  users: UserRow[],
  userByEmail: Map<string, UserRow>,
): UserMatchResult {
  const mappedEmail = lookupUserMapping(mappingRecord, input);
  if (mappedEmail) {
    const mappedUser = userByEmail.get(normalizeKey(mappedEmail)) ?? null;
    if (mappedUser) {
      return {
        input,
        method: 'mapping',
        user: mappedUser,
        candidates: [mappedUser],
      };
    }
    return { input, method: 'mapping-missing', user: null, candidates: [] };
  }

  const target = normalizeName(input);
  if (!target) {
    return { input, method: 'unmatched', user: null, candidates: [] };
  }

  const exactCandidates = users.filter(
    (user) => normalizeName(user.fullName ?? '') === target,
  );
  if (exactCandidates.length === 1) {
    return {
      input,
      method: 'exact',
      user: exactCandidates[0],
      candidates: exactCandidates,
    };
  }
  if (exactCandidates.length > 1) {
    return {
      input,
      method: 'ambiguous',
      user: null,
      candidates: exactCandidates,
    };
  }

  const queryTokens = target.split(' ').filter(Boolean);
  const tokenCandidates = users.filter((user) => {
    const fullNameTokens = normalizeName(user.fullName ?? '')
      .split(' ')
      .filter(Boolean);
    if (fullNameTokens.length === 0) return false;
    return queryTokens.every((token) => fullNameTokens.includes(token));
  });

  if (tokenCandidates.length === 1) {
    return {
      input,
      method: 'token',
      user: tokenCandidates[0],
      candidates: tokenCandidates,
    };
  }
  if (tokenCandidates.length > 1) {
    return {
      input,
      method: 'ambiguous',
      user: null,
      candidates: tokenCandidates,
    };
  }

  return { input, method: 'unmatched', user: null, candidates: [] };
}

function userIsActive(user: UserRow | null): boolean {
  return Boolean(user && user.isActive && !user.deletedAt);
}

async function runRollback(
  batchId: string,
  rollbackMasters: boolean,
): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const transactions = (await (prisma.salesTransaction as any).findMany({
      where: { importBatchId: batchId },
      select: { id: true },
    })) as Array<{ id: string }>;
    const ids = transactions.map((transaction) => transaction.id);
    if (ids.length === 0) {
      console.log(
        `Rollback: no sales_transactions found with importBatchId="${batchId}". Nothing to delete.`,
      );
      return;
    }

    console.log(
      `Rollback batch "${batchId}": found ${ids.length} transaction(s). Checking safety guards...`,
    );

    const foreignReturns: Array<{
      id: string;
      returnNumber: string;
      importBatchId: string | null;
    }> = [];
    for (const chunk of chunkArray(ids, 1000)) {
      const rows = (await (prisma.salesReturn as any).findMany({
        where: { transactionId: { in: chunk } },
        select: { id: true, returnNumber: true, importBatchId: true },
      })) as Array<{
        id: string;
        returnNumber: string;
        importBatchId: string | null;
      }>;
      for (const row of rows) {
        if (row.importBatchId !== batchId) foreignReturns.push(row);
      }
    }
    if (foreignReturns.length > 0) {
      console.error(
        `ROLLBACK ABORTED: found ${foreignReturns.length} SalesReturn row(s) for this batch's transactions that are not tagged with importBatchId="${batchId}": ${foreignReturns
          .slice(0, 20)
          .map(
            (row) =>
              `${row.returnNumber ?? row.id} (batch=${row.importBatchId ?? 'null'})`,
          )
          .join(', ')}`,
      );
      process.exitCode = 1;
      return;
    }

    const arPayments: Array<{
      id: string;
      paymentNumber: string;
      invoiceId: string;
    }> = [];
    for (const chunk of chunkArray(ids, 1000)) {
      const rows = await prisma.aRPayment.findMany({
        where: { invoiceId: { in: chunk } },
        select: { id: true, paymentNumber: true, invoiceId: true },
      });
      arPayments.push(...rows);
    }
    if (arPayments.length > 0) {
      console.error(
        `ROLLBACK ABORTED: found ${arPayments.length} ARPayment row(s) linked to this batch's invoices: ${arPayments
          .slice(0, 20)
          .map((row) => `${row.paymentNumber} (invoice=${row.invoiceId})`)
          .join(', ')}`,
      );
      process.exitCode = 1;
      return;
    }

    const tag = `[erzap-import:${batchId}]`;
    const deleted = await prisma.$transaction(
      async (tx) => {
        let paymentCount = 0;
        let itemCount = 0;
        for (const chunk of chunkArray(ids, 1000)) {
          const payments = await tx.payment.deleteMany({
            where: { transactionId: { in: chunk } },
          });
          paymentCount += payments.count;
          const items = await tx.salesTransactionItem.deleteMany({
            where: { transactionId: { in: chunk } },
          });
          itemCount += items.count;
        }
        const transactionDelete = (await (
          tx.salesTransaction as any
        ).deleteMany({
          where: { importBatchId: batchId },
        })) as { count: number };

        let customersDeleted = 0;
        let productsDeleted = 0;
        let expeditionsDeleted = 0;
        if (rollbackMasters) {
          const taggedCustomers = await tx.customer.findMany({
            where: { notes: { contains: tag } },
            select: { id: true },
          });
          for (const customer of taggedCustomers) {
            const remainingTransactions = await tx.salesTransaction.count({
              where: { customerId: customer.id },
            });
            if (remainingTransactions === 0) {
              await tx.customer.delete({ where: { id: customer.id } });
              customersDeleted += 1;
            }
          }

          const taggedProducts = await tx.product.findMany({
            where: { description: { contains: tag } },
            select: { id: true },
          });
          for (const product of taggedProducts) {
            const remainingItems = await tx.salesTransactionItem.count({
              where: { productId: product.id },
            });
            if (remainingItems === 0) {
              await tx.product.delete({ where: { id: product.id } });
              productsDeleted += 1;
            }
          }

          const taggedExpeditions = await tx.expedition.findMany({
            where: { description: { contains: tag } },
            select: { id: true },
          });
          for (const expedition of taggedExpeditions) {
            const remainingTransactions = await tx.salesTransaction.count({
              where: { expeditionId: expedition.id },
            });
            if (remainingTransactions === 0) {
              await tx.expedition.delete({ where: { id: expedition.id } });
              expeditionsDeleted += 1;
            }
          }
        }

        return {
          paymentCount,
          itemCount,
          transactionCount: transactionDelete.count,
          customersDeleted,
          productsDeleted,
          expeditionsDeleted,
        };
      },
      { timeout: 60000 },
    );

    console.log(`Rollback batch "${batchId}" completed:`);
    console.log(`  payments deleted                : ${deleted.paymentCount}`);
    console.log(`  sales_transaction_items deleted : ${deleted.itemCount}`);
    console.log(
      `  sales_transactions deleted      : ${deleted.transactionCount}`,
    );
    if (rollbackMasters) {
      console.log(
        `  tagged customers deleted        : ${deleted.customersDeleted} (0 remaining transactions)`,
      );
      console.log(
        `  tagged products deleted         : ${deleted.productsDeleted} (0 remaining transaction items)`,
      );
      console.log(
        `  tagged expeditions deleted      : ${deleted.expeditionsDeleted} (0 remaining transactions)`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let filePath: string | undefined;
  let mappingPath: string | undefined;
  let jsonReportPath: string | undefined;
  let commitRequested = false;
  let rollbackBatchId: string | undefined;
  let rollbackMasters = false;
  let batchIdArg: string | undefined;
  let chunkSize = 100;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--file') {
      filePath = args[index + 1];
      if (!filePath) die('--file requires a path.');
      index += 1;
    } else if (arg === '--mapping') {
      mappingPath = args[index + 1];
      if (!mappingPath) die('--mapping requires a path.');
      index += 1;
    } else if (arg === '--dry-run') {
      // Dry-run is the default mode; flag accepted explicitly.
    } else if (arg === '--json-report') {
      jsonReportPath = args[index + 1];
      if (!jsonReportPath) die('--json-report requires a path.');
      index += 1;
    } else if (arg === '--commit') {
      commitRequested = true;
    } else if (arg === '--batch-id') {
      batchIdArg = args[index + 1]?.trim();
      if (!batchIdArg) die('--batch-id requires a non-empty value.');
      index += 1;
    } else if (arg === '--chunk-size') {
      const value = args[index + 1];
      if (!value) die('--chunk-size requires a positive integer.');
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        die('--chunk-size must be a positive integer.');
      }
      chunkSize = parsed;
      index += 1;
    } else if (arg === '--rollback') {
      rollbackBatchId = args[index + 1]?.trim();
      if (!rollbackBatchId) die('--rollback requires a batch id.');
      index += 1;
    } else if (arg === '--rollback-masters') {
      rollbackMasters = true;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      die(`Unknown argument: ${arg}`);
    }
  }

  if (commitRequested && rollbackBatchId) {
    die('--commit and --rollback cannot be used together.');
  }
  if (rollbackMasters && !rollbackBatchId) {
    die('--rollback-masters requires --rollback <batchId>.');
  }
  if (rollbackBatchId) {
    await runRollback(rollbackBatchId, rollbackMasters);
    return;
  }

  if (!filePath) {
    printUsage();
    die('--file <path> is required.');
  }
  if (!fs.existsSync(filePath)) {
    die(`Workbook file not found: ${filePath}`);
  }

  const mapping: MappingConfig = mappingPath ? loadMapping(mappingPath) : {};
  const batchId = commitRequested
    ? (batchIdArg ?? makeDefaultBatchId())
    : (batchIdArg ?? null);
  const parserModule = loadErzapSalesParser();
  const internalServiceCustomerCodes =
    mapping.internalServiceCustomerCodes !== undefined
      ? Array.isArray(mapping.internalServiceCustomerCodes)
        ? mapping.internalServiceCustomerCodes
            .map((code) => String(code).trim())
            .filter(Boolean)
        : []
      : Array.from(parserModule.DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES).map(
          (code) => String(code).trim(),
        );

  const parseResult = await parserModule.parseErzapSalesWorkbook(filePath, {
    internalServiceCustomerCodes,
  });
  const invoices = (
    Array.isArray(parseResult.invoices) ? parseResult.invoices : []
  ) as ErzapInvoice[];
  const parseWarnings = (
    Array.isArray(parseResult.warnings) ? parseResult.warnings : []
  ) as unknown[];
  const parseStats = parseResult.stats;

  const prisma = new PrismaClient();
  try {
    // ------------------------------------------------------------
    // Read-only bulk data loading
    // ------------------------------------------------------------
    const [
      salesTransactionCount,
      salesReturnCount,
      productStockCount,
      stockLotCount,
      stockMovementCount,
      journalEntryCount,
      customerDepositCount,
      activeProductCount,
      totalProductCount,
      activeCustomerCount,
      totalCustomerCount,
    ] = await Promise.all([
      prisma.salesTransaction.count(),
      prisma.salesReturn.count(),
      prisma.productStock.count(),
      prisma.stockLot.count(),
      prisma.stockMovement.count(),
      prisma.journalEntry.count(),
      prisma.customerDeposit.count(),
      prisma.product.count({ where: { isActive: true, deletedAt: null } }),
      prisma.product.count(),
      prisma.customer.count({ where: { isActive: true, deletedAt: null } }),
      prisma.customer.count(),
    ]);

    const [
      branches,
      warehouses,
      products,
      customers,
      users,
      expeditions,
      paymentMethods,
      paymentTerms,
      suppliers,
      customerTypes,
      categories,
      brands,
      units,
      customerTiers,
    ] = (await Promise.all([
      prisma.branch.findMany({
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          outletLevel: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.warehouse.findMany({
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          scope: true,
          outletId: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.product.findMany({
        select: {
          id: true,
          barcode: true,
          sku: true,
          name: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.customer.findMany({
        select: {
          id: true,
          customerCode: true,
          name: true,
          phone: true,
          alternatePhone: true,
          linkedBranchId: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.user.findMany({
        select: {
          id: true,
          email: true,
          username: true,
          fullName: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.expedition.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.paymentMethod.findMany({
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.paymentTerm.findMany({
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          days: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.supplier.findMany({
        where: { linkedBranchId: { not: null } },
        select: {
          id: true,
          supplierCode: true,
          name: true,
          linkedBranchId: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.customerType.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          deletedAt: true,
        },
      }),
      prisma.category.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.brand.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.unit.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.customerTier.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { level: 'asc' },
        select: { id: true, code: true, name: true },
      }),
    ])) as [
      BranchRow[],
      WarehouseRow[],
      ProductRow[],
      CustomerRow[],
      UserRow[],
      ExpeditionRow[],
      PaymentMethodRow[],
      PaymentTermRow[],
      SupplierRow[],
      CustomerTypeRow[],
      CategoryRow[],
      BrandRow[],
      UnitRow[],
      CustomerTierRow[],
    ];

    const branchById = new Map(branches.map((branch) => [branch.id, branch]));
    const branchByCode = new Map(
      branches.map((branch) => [normalizeKey(branch.code), branch]),
    );
    const warehouseByCode = new Map(
      warehouses.map((warehouse) => [normalizeKey(warehouse.code), warehouse]),
    );
    const productByBarcode = new Map<string, ProductRow>();
    for (const product of products) {
      if (product.barcode !== null && product.barcode !== '') {
        productByBarcode.set(product.barcode, product);
      }
    }

    const customerByCode = new Map<string, CustomerRow>();
    const customerByPhone = new Map<string, CustomerRow[]>();
    for (const customer of customers) {
      customerByCode.set(normalizeKey(customer.customerCode), customer);
      for (const phoneValue of [customer.phone, customer.alternatePhone]) {
        if (!phoneValue) continue;
        const normalized = normalizePhone(phoneValue);
        if (normalized.length < 6) continue;
        const existing = customerByPhone.get(normalized);
        if (existing) {
          existing.push(customer);
        } else {
          customerByPhone.set(normalized, [customer]);
        }
      }
    }

    const userByEmail = new Map<string, UserRow>();
    for (const user of users) {
      userByEmail.set(normalizeKey(user.email), user);
    }

    const paymentMethodByCode = new Map<string, PaymentMethodRow>();
    const paymentMethodByName = new Map<string, PaymentMethodRow>();
    for (const method of paymentMethods) {
      paymentMethodByCode.set(normalizeKey(method.code), method);
      paymentMethodByName.set(normalizeKey(method.name), method);
    }

    const paymentTermByCode = new Map<string, PaymentTermRow>();
    const paymentTermByName = new Map<string, PaymentTermRow>();
    for (const term of paymentTerms) {
      paymentTermByCode.set(normalizeKey(term.code), term);
      paymentTermByName.set(normalizeKey(term.name), term);
    }

    const expeditionByCode = new Map<string, ExpeditionRow>();
    const expeditionByName = new Map<string, ExpeditionRow>();
    for (const expedition of expeditions) {
      expeditionByCode.set(normalizeKey(expedition.code), expedition);
      expeditionByName.set(normalizeKey(expedition.name), expedition);
    }

    const supplierByLinkedBranchId = new Map<string, SupplierRow>();
    for (const supplier of suppliers) {
      if (supplier.linkedBranchId) {
        supplierByLinkedBranchId.set(supplier.linkedBranchId, supplier);
      }
    }

    const customerTypeByCode = new Map<string, CustomerTypeRow>();
    const customerTypeByName = new Map<string, CustomerTypeRow>();
    for (const customerType of customerTypes) {
      customerTypeByCode.set(normalizeKey(customerType.code), customerType);
      customerTypeByName.set(normalizeKey(customerType.name), customerType);
    }

    const customerTierByCode = new Map<string, CustomerTierRow>();
    for (const tier of customerTiers) {
      customerTierByCode.set(normalizeKey(tier.code), tier);
    }

    // ------------------------------------------------------------
    // Workbook aggregation
    // ------------------------------------------------------------
    const statusCounts: Record<string, number> = {
      completed: 0,
      void: 0,
      retur_total: 0,
      retur_partial: 0,
    };
    let totalFaktur = 0;
    let totalHpp = 0;
    let totalLaba = 0;
    let totalRetur = 0;
    let voidRetainedPayments = 0;
    let voidInvoicesWithPayments = 0;
    let transferOutletCount = 0;
    let externalServiceCount = 0;
    let walkInCount = 0;
    let splitPaymentCount = 0;
    let blankBarcodeItemRows = 0;
    let blankSalesNameInvoices = 0;
    let blankOperatorNameInvoices = 0;
    let blankExpeditionInvoices = 0;
    let blankTransactionNumbers = 0;
    const reconciliationMismatches: FinancialMismatch[] = [];
    const nonContiguousInvoices: Array<{
      transactionNumber: string;
      rowNumbers: number[];
    }> = [];
    const rowNumberSet = new Set<number>();
    const transactionNumberCounts = new Map<string, number>();

    const outletUsage = new Map<
      string,
      { name: string; invoiceCount: number }
    >();
    const warehouseUsage = new Map<
      string,
      { name: string; invoiceCount: number }
    >();
    const barcodeUsage = new Map<
      string,
      {
        barcode: string;
        rowCount: number;
        transactionNumbers: Set<string>;
        sampleProductName: string;
        sampleCategory: string | null;
        sampleBrand: string | null;
        sampleUnit: string | null;
        costSumNonZero: number;
        costNonZeroCount: number;
        maxUnitPrice: number;
      }
    >();
    const customerUsage = new Map<
      string,
      {
        customerCode: string;
        invoiceCount: number;
        totalFaktur: number;
        sampleName: string;
        samplePhone: string;
        sampleAddress: string;
        sampleTierRaw: string;
      }
    >();
    const customerTypeUsage = new Map<
      string,
      { tipePenjualan: string; invoiceCount: number }
    >();
    const salesUsage = new Map<
      string,
      { name: string; invoiceCount: number }
    >();
    const operatorUsage = new Map<
      string,
      { name: string; invoiceCount: number }
    >();
    const expeditionUsage = new Map<
      string,
      { name: string; invoiceCount: number }
    >();
    const termUsage = new Map<
      string,
      { termin: string; invoiceCount: number; totalFaktur: number }
    >();
    const paymentMethodUsage = new Map<
      string,
      {
        method: string;
        legCount: number;
        amount: number;
        rawMethods: Set<string>;
        kasBanks: Set<string>;
      }
    >();
    const rawMethodUsage = new Map<
      string,
      { rawMethod: string; legCount: number }
    >();
    const invoiceOutletPairs: Array<{
      transactionNumber: string;
      outletName: string;
      warehouseName: string;
    }> = [];

    for (const invoice of invoices) {
      const status = String(invoice.status ?? 'unknown');
      statusCounts[status] = (statusCounts[status] ?? 0) + 1;

      const tipePenjualan = String(invoice.tipePenjualan ?? '').trim();
      const tipeKey = normalizeKey(tipePenjualan);
      const existingCustomerType = customerTypeUsage.get(tipeKey);
      if (existingCustomerType) existingCustomerType.invoiceCount += 1;
      else {
        customerTypeUsage.set(tipeKey, {
          tipePenjualan,
          invoiceCount: 1,
        });
      }

      const invoiceTotal = toNumber(invoice.total);
      const invoiceSubtotal = toNumber(invoice.subtotal);
      totalFaktur += invoiceTotal;
      totalHpp += toNumber(invoice.totalHpp);
      totalLaba += toNumber(invoice.totalLaba);
      totalRetur += toNumber(invoice.totalRetur);

      if (invoice.isTransferOutlet === true) {
        transferOutletCount += 1;
      } else {
        externalServiceCount += 1;
      }

      const customerCode = String(invoice.customerCode ?? '').trim();
      if (!customerCode) walkInCount += 1;

      const invoicePayments: ErzapPayment[] = Array.isArray(invoice.payments)
        ? invoice.payments
        : [];
      if (invoicePayments.length > 1) splitPaymentCount += 1;

      if (status === 'void') {
        if (invoicePayments.length > 0) voidInvoicesWithPayments += 1;
        for (const payment of invoicePayments) {
          voidRetainedPayments += toNumber(payment.amount);
        }
      }

      const transactionNumber = String(invoice.transactionNumber ?? '').trim();
      if (!transactionNumber) {
        blankTransactionNumbers += 1;
      } else {
        transactionNumberCounts.set(
          transactionNumber,
          (transactionNumberCounts.get(transactionNumber) ?? 0) + 1,
        );
      }

      const rowNumbers = Array.isArray(invoice.rowNumbers)
        ? invoice.rowNumbers
            .map((value) => toNumber(value))
            .filter((value) => Number.isFinite(value))
        : [];
      for (const rowNumber of rowNumbers) rowNumberSet.add(rowNumber);
      const sortedRows = Array.from(new Set(rowNumbers)).sort((a, b) => a - b);
      let contiguous = true;
      for (let i = 1; i < sortedRows.length; i += 1) {
        if (sortedRows[i] !== sortedRows[i - 1] + 1) {
          contiguous = false;
          break;
        }
      }
      if (!contiguous && sortedRows.length > 0) {
        nonContiguousInvoices.push({
          transactionNumber,
          rowNumbers: sortedRows,
        });
      }

      const outletName = String(invoice.outletName ?? '').trim();
      if (outletName) {
        const key = normalizeKey(outletName);
        const existing = outletUsage.get(key);
        if (existing) existing.invoiceCount += 1;
        else outletUsage.set(key, { name: outletName, invoiceCount: 1 });
      }
      const warehouseName = String(invoice.warehouseName ?? '').trim();
      if (warehouseName) {
        const key = normalizeKey(warehouseName);
        const existing = warehouseUsage.get(key);
        if (existing) existing.invoiceCount += 1;
        else warehouseUsage.set(key, { name: warehouseName, invoiceCount: 1 });
      }
      if (outletName || warehouseName) {
        invoiceOutletPairs.push({
          transactionNumber,
          outletName,
          warehouseName,
        });
      }

      const items: ErzapInvoiceItem[] = Array.isArray(invoice.items)
        ? invoice.items
        : [];
      let itemsSubtotal = 0;
      for (const item of items) {
        itemsSubtotal += toNumber(item.subtotal);
        const barcode = String(item.barcode ?? '').trim();
        if (!barcode) {
          blankBarcodeItemRows += 1;
          continue;
        }
        const itemCategory = readItemTextField(item, [
          'category',
          'kategori',
          'categoryName',
          'itemCategory',
          'kategoriBarang',
        ]);
        const itemBrand = readItemTextField(item, [
          'brand',
          'merek',
          'merk',
          'brandName',
          'itemBrand',
        ]);
        const itemUnit = readItemTextField(item, [
          'unit',
          'satuan',
          'unitName',
          'uom',
          'itemUnit',
        ]);
        const unitCost = toNumber(item.unitCost);
        const unitPrice = toNumber(item.unitPrice);
        const existing = barcodeUsage.get(barcode);
        if (existing) {
          existing.rowCount += 1;
          existing.transactionNumbers.add(transactionNumber);
          if (!existing.sampleProductName && item.productName) {
            existing.sampleProductName = String(item.productName);
          }
          if (!existing.sampleCategory && itemCategory) {
            existing.sampleCategory = itemCategory;
          }
          if (!existing.sampleBrand && itemBrand) {
            existing.sampleBrand = itemBrand;
          }
          if (!existing.sampleUnit && itemUnit) {
            existing.sampleUnit = itemUnit;
          }
          if (unitCost > 0) {
            existing.costSumNonZero += unitCost;
            existing.costNonZeroCount += 1;
          }
          if (unitPrice > existing.maxUnitPrice) {
            existing.maxUnitPrice = unitPrice;
          }
        } else {
          barcodeUsage.set(barcode, {
            barcode,
            rowCount: 1,
            transactionNumbers: new Set(
              transactionNumber ? [transactionNumber] : [],
            ),
            sampleProductName: String(item.productName ?? ''),
            sampleCategory: itemCategory,
            sampleBrand: itemBrand,
            sampleUnit: itemUnit,
            costSumNonZero: unitCost > 0 ? unitCost : 0,
            costNonZeroCount: unitCost > 0 ? 1 : 0,
            maxUnitPrice: unitPrice > 0 ? unitPrice : 0,
          });
        }
      }
      itemsSubtotal = round2(itemsSubtotal);

      const expectedTotal = round2(
        invoiceSubtotal +
          toNumber(invoice.shippingCost) -
          toNumber(invoice.discountAmount) +
          toNumber(invoice.taxAmount) +
          toNumber(invoice.roundingAmount),
      );
      const totalDiff = round2(invoiceTotal - expectedTotal);
      const itemsDiff = round2(invoiceSubtotal - itemsSubtotal);
      const reasons: string[] = [];
      if (Math.abs(totalDiff) > 0.01) {
        reasons.push(
          `header total ${fmtMoney(invoiceTotal)} != components ${fmtMoney(
            expectedTotal,
          )}`,
        );
      }
      if (Math.abs(itemsDiff) > 0.01) {
        reasons.push(
          `subtotal ${fmtMoney(invoiceSubtotal)} != item subtotal ${fmtMoney(
            itemsSubtotal,
          )}`,
        );
      }
      if (status !== 'void' && reasons.length > 0) {
        reconciliationMismatches.push({
          transactionNumber,
          rowNumbers: sortedRows,
          status,
          total: invoiceTotal,
          expectedTotalFromComponents: expectedTotal,
          totalDiff,
          subtotal: invoiceSubtotal,
          itemsSubtotal,
          itemsDiff,
          reasons,
        });
      }

      const customerAddress =
        (invoice as { customerAddress?: string | null }).customerAddress ??
        null;
      const customerTierRaw = String(invoice.customerTierRaw ?? '').trim();
      if (customerCode) {
        const customerKey = normalizeKey(customerCode);
        const existingCustomer = customerUsage.get(customerKey);
        if (existingCustomer) {
          existingCustomer.invoiceCount += 1;
          existingCustomer.totalFaktur += invoiceTotal;
          if (!existingCustomer.sampleName && invoice.customerName) {
            existingCustomer.sampleName = String(invoice.customerName);
          }
          if (!existingCustomer.samplePhone && invoice.customerPhone) {
            existingCustomer.samplePhone = String(invoice.customerPhone);
          }
          if (!existingCustomer.sampleAddress && customerAddress) {
            existingCustomer.sampleAddress = String(customerAddress).trim();
          }
          if (!existingCustomer.sampleTierRaw && customerTierRaw) {
            existingCustomer.sampleTierRaw = customerTierRaw;
          }
        } else {
          customerUsage.set(customerKey, {
            customerCode,
            invoiceCount: 1,
            totalFaktur: invoiceTotal,
            sampleName: String(invoice.customerName ?? ''),
            samplePhone: String(invoice.customerPhone ?? ''),
            sampleAddress: customerAddress
              ? String(customerAddress).trim()
              : '',
            sampleTierRaw: customerTierRaw,
          });
        }
      }

      const salesName = String(invoice.salesName ?? '').trim();
      if (salesName) {
        const key = normalizeKey(salesName);
        const existing = salesUsage.get(key);
        if (existing) existing.invoiceCount += 1;
        else salesUsage.set(key, { name: salesName, invoiceCount: 1 });
      } else {
        blankSalesNameInvoices += 1;
      }

      const operatorName = String(invoice.operatorName ?? '').trim();
      if (operatorName) {
        const key = normalizeKey(operatorName);
        const existing = operatorUsage.get(key);
        if (existing) existing.invoiceCount += 1;
        else operatorUsage.set(key, { name: operatorName, invoiceCount: 1 });
      } else {
        blankOperatorNameInvoices += 1;
      }

      const expeditionName = String(invoice.expeditionName ?? '').trim();
      if (expeditionName) {
        const key = normalizeKey(expeditionName);
        const existing = expeditionUsage.get(key);
        if (existing) existing.invoiceCount += 1;
        else
          expeditionUsage.set(key, { name: expeditionName, invoiceCount: 1 });
      } else {
        blankExpeditionInvoices += 1;
      }

      const termin = String(invoice.termin ?? '').trim();
      const termKey = normalizeKey(termin);
      const existingTerm = termUsage.get(termKey);
      if (existingTerm) {
        existingTerm.invoiceCount += 1;
        existingTerm.totalFaktur += invoiceTotal;
      } else {
        termUsage.set(termKey, {
          termin: termin || '(blank)',
          invoiceCount: 1,
          totalFaktur: invoiceTotal,
        });
      }

      for (const payment of invoicePayments) {
        const method = String(payment.paymentMethod ?? '').trim();
        const methodKey = normalizeKey(method);
        const amount = toNumber(payment.amount);
        if (methodKey) {
          const existingMethod = paymentMethodUsage.get(methodKey);
          const rawMethod = String(payment.rawMethod ?? '').trim();
          const kasBank = String(payment.kasBank ?? '').trim();
          if (existingMethod) {
            existingMethod.legCount += 1;
            existingMethod.amount += amount;
            if (rawMethod) existingMethod.rawMethods.add(rawMethod);
            if (kasBank) existingMethod.kasBanks.add(kasBank);
          } else {
            const rawMethods = new Set<string>();
            const kasBanks = new Set<string>();
            if (rawMethod) rawMethods.add(rawMethod);
            if (kasBank) kasBanks.add(kasBank);
            paymentMethodUsage.set(methodKey, {
              method,
              legCount: 1,
              amount,
              rawMethods,
              kasBanks,
            });
          }
        }
        const rawMethod = String(payment.rawMethod ?? '').trim();
        if (rawMethod) {
          const rawKey = normalizeKey(rawMethod);
          const existingRaw = rawMethodUsage.get(rawKey);
          if (existingRaw) existingRaw.legCount += 1;
          else rawMethodUsage.set(rawKey, { rawMethod, legCount: 1 });
        }
      }
    }

    // ------------------------------------------------------------
    // Section c analysis: branch & warehouse mapping
    // ------------------------------------------------------------
    const outletResolutions = new Map<
      string,
      {
        name: string;
        invoiceCount: number;
        resolution: OutletResolution;
        ok: boolean;
        reason: string;
      }
    >();
    for (const [key, usage] of outletUsage) {
      const resolution = resolveOutlet(usage.name, mapping, branches);
      const branch = resolution.branch;
      let ok = Boolean(branch && branch.isActive && !branch.deletedAt);
      let reason = 'OK';
      if (!resolution.requestedCode) {
        reason =
          'No mapping/default and no case-insensitive DB branch-name match';
      } else if (!branch) {
        reason = `Mapped branch code ${resolution.requestedCode} not found in DB`;
      } else if (branch.deletedAt) {
        reason = 'Branch is soft-deleted';
      } else if (!branch.isActive) {
        reason = 'Branch is inactive';
      } else if (branch.type !== 'SALES') {
        reason = `Branch type is ${branch.type} (expected SALES)`;
        ok = false;
      }
      outletResolutions.set(key, {
        name: usage.name,
        invoiceCount: usage.invoiceCount,
        resolution,
        ok,
        reason,
      });
    }

    const warehouseResolutions = new Map<
      string,
      {
        name: string;
        invoiceCount: number;
        resolution: WarehouseResolution;
        ok: boolean;
        reason: string;
      }
    >();
    for (const [key, usage] of warehouseUsage) {
      const resolution = resolveWarehouse(usage.name, mapping, warehouses);
      const warehouse = resolution.warehouse;
      let ok = Boolean(warehouse && warehouse.isActive && !warehouse.deletedAt);
      let reason = 'OK';
      if (!resolution.requestedCode) {
        reason =
          'No mapping/default and no case-insensitive DB warehouse-name match';
      } else if (!warehouse) {
        reason = `Mapped warehouse code ${resolution.requestedCode} not found in DB`;
      } else if (warehouse.deletedAt) {
        reason = 'Warehouse is soft-deleted';
      } else if (!warehouse.isActive) {
        reason = 'Warehouse is inactive';
      } else if (warehouse.type !== 'GOOD') {
        reason = `Warehouse type is ${warehouse.type} (expected GOOD)`;
        ok = false;
      }
      warehouseResolutions.set(key, {
        name: usage.name,
        invoiceCount: usage.invoiceCount,
        resolution,
        ok,
        reason,
      });
    }

    const outletWarehouseMismatches: Array<{
      transactionNumber: string;
      outletName: string;
      warehouseName: string;
      outletBranchCode: string;
      warehouseOutletCode: string | null;
    }> = [];
    const mismatchSeen = new Set<string>();
    for (const pair of invoiceOutletPairs) {
      const outletRes = outletResolutions.get(normalizeKey(pair.outletName));
      const warehouseRes = warehouseResolutions.get(
        normalizeKey(pair.warehouseName),
      );
      const branch = outletRes?.resolution.branch ?? null;
      const warehouse = warehouseRes?.resolution.warehouse ?? null;
      if (!branch || !warehouse) continue;
      if (warehouse.outletId !== branch.id) {
        const key = `${normalizeKey(pair.outletName)}|${normalizeKey(
          pair.warehouseName,
        )}`;
        if (!mismatchSeen.has(key)) {
          mismatchSeen.add(key);
          const warehouseOutlet = warehouse.outletId
            ? (branchById.get(warehouse.outletId) ?? null)
            : null;
          outletWarehouseMismatches.push({
            transactionNumber: pair.transactionNumber,
            outletName: pair.outletName,
            warehouseName: pair.warehouseName,
            outletBranchCode: branch.code,
            warehouseOutletCode: warehouseOutlet ? warehouseOutlet.code : null,
          });
        }
      }
    }

    const sellerBranches = new Map<
      string,
      {
        branch: BranchRow;
        outletNames: Set<string>;
      }
    >();
    for (const entry of outletResolutions.values()) {
      const branch = entry.resolution.branch;
      if (!branch) continue;
      const existing = sellerBranches.get(branch.id);
      if (existing) existing.outletNames.add(entry.name);
      else
        sellerBranches.set(branch.id, {
          branch,
          outletNames: new Set([entry.name]),
        });
    }

    const sellerBranchReadiness = Array.from(sellerBranches.values()).map(
      (entry) => {
        const { branch } = entry;
        const supplier = supplierByLinkedBranchId.get(branch.id) ?? null;
        const activeSupplier = Boolean(
          supplier && supplier.isActive && !supplier.deletedAt,
        );
        const eligibleSeller =
          branch.isActive &&
          !branch.deletedAt &&
          branch.type !== 'NON_SALES' &&
          Number(branch.outletLevel) === 1;
        return {
          branchId: branch.id,
          branchCode: branch.code,
          branchName: branch.name,
          branchActive: branch.isActive && !branch.deletedAt,
          branchType: branch.type,
          outletLevel: Number(branch.outletLevel),
          eligibleSeller,
          internalSupplier: supplier
            ? {
                id: supplier.id,
                supplierCode: supplier.supplierCode,
                name: supplier.name,
                linkedBranchId: supplier.linkedBranchId,
                isActive: supplier.isActive,
                deletedAt: supplier.deletedAt,
                active: activeSupplier,
              }
            : null,
          hasActiveInternalSupplier: activeSupplier,
        };
      },
    );

    // ------------------------------------------------------------
    // Section d analysis: POS transfer outlet readiness
    // ------------------------------------------------------------
    const transferOutletReadiness = internalServiceCustomerCodes.map((code) => {
      const customer = customerByCode.get(normalizeKey(code)) ?? null;
      const linkedBranchId = customer?.linkedBranchId ?? null;
      const linkedBranch = linkedBranchId
        ? (branchById.get(linkedBranchId) ?? null)
        : null;
      const targetWarehouses = linkedBranchId
        ? warehouses.filter(
            (warehouse) =>
              warehouse.outletId === linkedBranchId &&
              warehouse.type === 'GOOD' &&
              warehouse.scope === 'OUTLET' &&
              warehouse.isActive &&
              !warehouse.deletedAt,
          )
        : [];

      const targetConfig =
        mapping.transferOutletTargets &&
        typeof mapping.transferOutletTargets === 'object'
          ? (mapping.transferOutletTargets[code] ??
            Object.entries(mapping.transferOutletTargets).find(
              ([key]) => normalizeKey(key) === normalizeKey(code),
            )?.[1])
          : undefined;
      let configuredTarget: {
        branchCode?: string;
        warehouseCode?: string;
        branchMatchesLinked: boolean;
        warehouseExists: boolean;
        warehouseIsTargetGoodOutlet: boolean;
        warehouse: WarehouseRow | null;
      } | null = null;
      if (targetConfig !== undefined) {
        const configObject: TransferOutletTargetConfig =
          typeof targetConfig === 'string'
            ? { warehouseCode: targetConfig }
            : targetConfig;
        const configuredBranch = configObject.branchCode
          ? (branchByCode.get(normalizeKey(configObject.branchCode)) ?? null)
          : null;
        const configuredWarehouse = configObject.warehouseCode
          ? (warehouseByCode.get(normalizeKey(configObject.warehouseCode)) ??
            null)
          : null;
        const warehouseMatches = Boolean(
          configuredWarehouse &&
          configuredWarehouse.isActive &&
          !configuredWarehouse.deletedAt &&
          configuredWarehouse.type === 'GOOD' &&
          configuredWarehouse.scope === 'OUTLET' &&
          linkedBranchId &&
          configuredWarehouse.outletId === linkedBranchId,
        );
        configuredTarget = {
          branchCode: configObject.branchCode,
          warehouseCode: configObject.warehouseCode,
          branchMatchesLinked: configuredBranch
            ? linkedBranchId === configuredBranch.id
            : !configObject.branchCode,
          warehouseExists: Boolean(configuredWarehouse),
          warehouseIsTargetGoodOutlet: warehouseMatches,
          warehouse: configuredWarehouse,
        };
      }

      const blockers: string[] = [];
      if (!customer) blockers.push('Internal service Customer code not found');
      else if (!customer.isActive || customer.deletedAt) {
        blockers.push('Internal service Customer is inactive/soft-deleted');
      }
      if (!linkedBranchId) {
        blockers.push('Customer.linkedBranchId is null');
      } else if (!linkedBranch) {
        blockers.push('linkedBranchId does not resolve to a Branch');
      } else {
        if (!linkedBranch.isActive || linkedBranch.deletedAt) {
          blockers.push('Linked target branch is inactive/soft-deleted');
        }
        if (linkedBranch.type === 'NON_SALES') {
          blockers.push('Linked target branch is NON_SALES');
        }
      }
      if (targetWarehouses.length === 0) {
        blockers.push(
          'No active GOOD/OUTLET warehouse found for target branch',
        );
      }
      if (configuredTarget) {
        if (!configuredTarget.branchMatchesLinked) {
          blockers.push(
            'Configured target branchCode does not match Customer.linkedBranchId',
          );
        }
        if (
          configuredTarget.warehouseCode &&
          !configuredTarget.warehouseIsTargetGoodOutlet
        ) {
          blockers.push(
            'Configured target warehouseCode is missing/inactive/not GOOD OUTLET of target branch',
          );
        }
      }
      for (const seller of sellerBranchReadiness) {
        if (!seller.hasActiveInternalSupplier) {
          blockers.push(
            `Seller branch ${seller.branchCode} has no active internal Supplier linkedBranchId`,
          );
        }
        if (!seller.eligibleSeller) {
          blockers.push(
            `Seller branch ${seller.branchCode} is not an active Level 1 SALES outlet`,
          );
        }
      }
      return {
        internalServiceCustomerCode: code,
        customerExists: Boolean(customer),
        customer: customer
          ? {
              id: customer.id,
              customerCode: customer.customerCode,
              name: customer.name,
              phone: customer.phone,
              isActive: customer.isActive,
              deletedAt: customer.deletedAt,
              linkedBranchId: customer.linkedBranchId,
            }
          : null,
        linkedBranchId,
        linkedBranch: linkedBranch
          ? {
              id: linkedBranch.id,
              code: linkedBranch.code,
              name: linkedBranch.name,
              type: linkedBranch.type,
              outletLevel: Number(linkedBranch.outletLevel),
              isActive: linkedBranch.isActive,
              deletedAt: linkedBranch.deletedAt,
            }
          : null,
        targetGoodOutletWarehouses: targetWarehouses.map((warehouse) => ({
          id: warehouse.id,
          code: warehouse.code,
          name: warehouse.name,
          type: warehouse.type,
          scope: warehouse.scope,
          outletId: warehouse.outletId,
          isActive: warehouse.isActive,
        })),
        configuredTarget,
        sellerBranches: sellerBranchReadiness,
        ok: blockers.length === 0,
        blockers,
      };
    });

    // ------------------------------------------------------------
    // Section e analysis: products (barcodes)
    // ------------------------------------------------------------
    const productMatchedActive: Array<{
      barcode: string;
      matchedBarcode: string;
      productId: string;
      sku: string;
      name: string;
      rowCount: number;
      invoiceCount: number;
      viaOverride: boolean;
    }> = [];
    const productMatchedViaDecimalStrip: Array<{
      barcode: string;
      matchedBarcode: string;
      productId: string;
      sku: string;
      name: string;
      rowCount: number;
      invoiceCount: number;
    }> = [];
    const productMatchedInactive: Array<{
      barcode: string;
      matchedBarcode: string;
      productId: string;
      sku: string;
      name: string;
      rowCount: number;
      invoiceCount: number;
      viaOverride: boolean;
      isActive: boolean;
      deletedAt: Date | null;
    }> = [];
    const productUnmatched: Array<{
      barcode: string;
      rowCount: number;
      invoiceCount: number;
      sampleProductName: string;
      sampleCategory: string | null;
      sampleBrand: string | null;
      sampleUnit: string | null;
      averageCost: number;
      sellingPrice: number;
      overrideTarget: string | null;
      decimalStrippedBarcode: string | null;
      decimalStripMatchesDb: boolean;
      decimalStripMatchedProduct: {
        id: string;
        sku: string;
        name: string;
        isActive: boolean;
        deletedAt: Date | null;
      } | null;
    }> = [];

    for (const usage of barcodeUsage.values()) {
      const overrideTarget =
        lookupRecordCi(mapping.barcodeOverrides, usage.barcode) ?? null;
      const lookup = resolveProductByErzapBarcode(
        usage.barcode,
        mapping,
        productByBarcode,
      );
      const product = lookup.product;
      const viaOverride = lookup.viaOverride;
      if (product) {
        if (lookup.viaDecimalStrip) {
          productMatchedViaDecimalStrip.push({
            barcode: usage.barcode,
            matchedBarcode: lookup.matchedBarcode ?? usage.barcode,
            productId: product.id,
            sku: product.sku,
            name: product.name,
            rowCount: usage.rowCount,
            invoiceCount: usage.transactionNumbers.size,
          });
        } else if (product.isActive && !product.deletedAt) {
          productMatchedActive.push({
            barcode: usage.barcode,
            matchedBarcode: lookup.matchedBarcode ?? usage.barcode,
            productId: product.id,
            sku: product.sku,
            name: product.name,
            rowCount: usage.rowCount,
            invoiceCount: usage.transactionNumbers.size,
            viaOverride,
          });
        } else {
          productMatchedInactive.push({
            barcode: usage.barcode,
            matchedBarcode: lookup.matchedBarcode ?? usage.barcode,
            productId: product.id,
            sku: product.sku,
            name: product.name,
            rowCount: usage.rowCount,
            invoiceCount: usage.transactionNumbers.size,
            viaOverride,
            isActive: product.isActive,
            deletedAt: product.deletedAt,
          });
        }
      } else {
        const decimalStripProduct = lookup.decimalStripProduct;
        const averageCost =
          usage.costNonZeroCount > 0
            ? round2(usage.costSumNonZero / usage.costNonZeroCount)
            : 0;
        productUnmatched.push({
          barcode: usage.barcode,
          rowCount: usage.rowCount,
          invoiceCount: usage.transactionNumbers.size,
          sampleProductName: usage.sampleProductName,
          sampleCategory: usage.sampleCategory,
          sampleBrand: usage.sampleBrand,
          sampleUnit: usage.sampleUnit,
          averageCost,
          sellingPrice: round2(usage.maxUnitPrice),
          overrideTarget,
          decimalStrippedBarcode: lookup.decimalStrippedBarcode,
          decimalStripMatchesDb: Boolean(decimalStripProduct),
          decimalStripMatchedProduct: decimalStripProduct
            ? {
                id: decimalStripProduct.id,
                sku: decimalStripProduct.sku,
                name: decimalStripProduct.name,
                isActive: decimalStripProduct.isActive,
                deletedAt: decimalStripProduct.deletedAt,
              }
            : null,
        });
      }
    }

    productUnmatched.sort((a, b) => b.rowCount - a.rowCount);
    const productAutoCreateInternal = productUnmatched.map((entry) => {
      const matchedCategory = findMasterByNameOrCode(
        categories,
        entry.sampleCategory,
      );
      const matchedBrand = findMasterByNameOrCode(brands, entry.sampleBrand);
      const matchedUnit = findMasterByNameOrCode(units, entry.sampleUnit);
      return {
        barcode: entry.overrideTarget ?? entry.barcode,
        sourceBarcode: entry.barcode,
        name: entry.sampleProductName || entry.barcode,
        category: matchedCategory?.name ?? entry.sampleCategory,
        brand: matchedBrand?.name ?? entry.sampleBrand,
        unit: matchedUnit?.name ?? entry.sampleUnit,
        costPrice: entry.averageCost,
        sellingPrice: entry.sellingPrice,
        rowCount: entry.rowCount,
      };
    });
    const productsToAutoCreate = productAutoCreateInternal.map((entry) => ({
      barcode: entry.barcode,
      name: entry.name,
      category: entry.category,
      brand: entry.brand,
      unit: entry.unit,
      costPrice: entry.costPrice,
      sellingPrice: entry.sellingPrice,
      rowCount: entry.rowCount,
    }));

    // ------------------------------------------------------------
    // Section f analysis: customers
    // ------------------------------------------------------------
    const customerMatchedActive: Array<{
      customerCode: string;
      matchedCustomerCode: string;
      customerId: string;
      name: string;
      invoiceCount: number;
      totalFaktur: number;
      viaOverride: boolean;
    }> = [];
    const customerMatchedInactive: Array<{
      customerCode: string;
      matchedCustomerCode: string;
      customerId: string;
      name: string;
      invoiceCount: number;
      totalFaktur: number;
      viaOverride: boolean;
      isActive: boolean;
      deletedAt: Date | null;
    }> = [];
    const customerUnmatched: Array<{
      customerCode: string;
      invoiceCount: number;
      totalFaktur: number;
      sampleName: string;
      samplePhone: string;
      sampleAddress: string;
      sampleTierRaw: string;
      overrideTarget: string | null;
      phoneMatch: {
        customerId: string;
        customerCode: string;
        name: string;
        phone: string | null;
        alternatePhone: string | null;
        isActive: boolean;
        deletedAt: Date | null;
      } | null;
    }> = [];

    for (const usage of customerUsage.values()) {
      const overrideTarget =
        lookupRecordCi(mapping.customerCodeOverrides, usage.customerCode) ??
        null;
      const lookupCode = overrideTarget ?? usage.customerCode;
      const customer = customerByCode.get(normalizeKey(lookupCode)) ?? null;
      const viaOverride = Boolean(overrideTarget);
      if (customer) {
        if (customer.isActive && !customer.deletedAt) {
          customerMatchedActive.push({
            customerCode: usage.customerCode,
            matchedCustomerCode: customer.customerCode,
            customerId: customer.id,
            name: customer.name,
            invoiceCount: usage.invoiceCount,
            totalFaktur: round2(usage.totalFaktur),
            viaOverride,
          });
        } else {
          customerMatchedInactive.push({
            customerCode: usage.customerCode,
            matchedCustomerCode: customer.customerCode,
            customerId: customer.id,
            name: customer.name,
            invoiceCount: usage.invoiceCount,
            totalFaktur: round2(usage.totalFaktur),
            viaOverride,
            isActive: customer.isActive,
            deletedAt: customer.deletedAt,
          });
        }
      } else {
        const normalizedPhone = normalizePhone(usage.samplePhone);
        let phoneMatchCustomer: CustomerRow | null = null;
        if (normalizedPhone.length >= 6) {
          const candidates = customerByPhone.get(normalizedPhone) ?? [];
          phoneMatchCustomer =
            candidates.find(
              (candidate) => candidate.isActive && !candidate.deletedAt,
            ) ??
            candidates[0] ??
            null;
        }
        customerUnmatched.push({
          customerCode: usage.customerCode,
          invoiceCount: usage.invoiceCount,
          totalFaktur: round2(usage.totalFaktur),
          sampleName: usage.sampleName,
          samplePhone: usage.samplePhone,
          sampleAddress: usage.sampleAddress,
          sampleTierRaw: usage.sampleTierRaw,
          overrideTarget,
          phoneMatch: phoneMatchCustomer
            ? {
                customerId: phoneMatchCustomer.id,
                customerCode: phoneMatchCustomer.customerCode,
                name: phoneMatchCustomer.name,
                phone: phoneMatchCustomer.phone,
                alternatePhone: phoneMatchCustomer.alternatePhone,
                isActive: phoneMatchCustomer.isActive,
                deletedAt: phoneMatchCustomer.deletedAt,
              }
            : null,
        });
      }
    }
    customerUnmatched.sort((a, b) => b.invoiceCount - a.invoiceCount);
    const customerAutoCreateMap = new Map<
      string,
      {
        customerCode: string;
        sourceCustomerCode: string;
        name: string;
        rawPhone: string;
        phone: string | null;
        rawPhoneKeptInNotes: boolean;
        address: string | null;
        tierCode: string;
        tierId: string | null;
        invoiceCount: number;
        totalFaktur: number;
      }
    >();
    for (const entry of customerUnmatched) {
      const createCode = (entry.overrideTarget ?? entry.customerCode).trim();
      const key = normalizeKey(createCode);
      if (!key) continue;
      const tierCode = resolveCustomerTierCode(entry.sampleTierRaw);
      const sanitized = sanitizeCustomerPhone(entry.samplePhone);
      const existing = customerAutoCreateMap.get(key);
      if (existing) {
        existing.invoiceCount += entry.invoiceCount;
        existing.totalFaktur = round2(existing.totalFaktur + entry.totalFaktur);
        if (!existing.name && entry.sampleName)
          existing.name = entry.sampleName;
        if (!existing.phone && sanitized.phone) {
          existing.phone = sanitized.phone;
          existing.rawPhoneKeptInNotes = false;
        }
        if (!existing.address && entry.sampleAddress) {
          existing.address = entry.sampleAddress;
        }
      } else {
        customerAutoCreateMap.set(key, {
          customerCode: createCode,
          sourceCustomerCode: entry.customerCode,
          name: entry.sampleName || entry.customerCode,
          rawPhone: entry.samplePhone,
          phone: sanitized.phone,
          rawPhoneKeptInNotes: sanitized.rawPhoneKeptInNotes,
          address: entry.sampleAddress || null,
          tierCode,
          tierId: customerTierByCode.get(normalizeKey(tierCode))?.id ?? null,
          invoiceCount: entry.invoiceCount,
          totalFaktur: entry.totalFaktur,
        });
      }
    }
    const customerAutoCreateInternal = Array.from(
      customerAutoCreateMap.values(),
    );
    const tierDistribution: Record<string, number> = {};
    for (const entry of customerAutoCreateInternal) {
      tierDistribution[entry.tierCode] =
        (tierDistribution[entry.tierCode] ?? 0) + 1;
    }
    const customersToAutoCreate = {
      count: customerAutoCreateInternal.length,
      tierDistribution,
      sample: customerAutoCreateInternal.slice(0, 10).map((entry) => ({
        customerCode: entry.customerCode,
        sourceCustomerCode: entry.sourceCustomerCode,
        name: entry.name,
        phone: entry.phone,
        address: entry.address,
        tierCode: entry.tierCode,
        invoiceCount: entry.invoiceCount,
        totalFaktur: round2(entry.totalFaktur),
      })),
    };

    const customerTypeResolutions = new Map<
      string,
      {
        tipePenjualan: string;
        invoiceCount: number;
        customerType: CustomerTypeRow | null;
        source:
          | 'mapping'
          | 'exact'
          | 'default-direct'
          | 'mapping-missing'
          | 'missing';
        error: string | null;
      }
    >();
    for (const [key, usage] of customerTypeUsage) {
      const resolved = resolveCustomerTypeMapping(
        usage.tipePenjualan,
        mapping,
        customerTypeByCode,
        customerTypeByName,
      );
      customerTypeResolutions.set(key, {
        tipePenjualan: usage.tipePenjualan || '(blank)',
        invoiceCount: usage.invoiceCount,
        customerType: resolved.customerType,
        source: resolved.source,
        error: resolved.error,
      });
    }

    // ------------------------------------------------------------
    // Section g analysis: users, expeditions, payment methods/terms
    // ------------------------------------------------------------
    const salesUserMatches = Array.from(salesUsage.values())
      .map((usage) => ({
        ...usage,
        ...matchUser(usage.name, mapping.salesUsers, users, userByEmail),
      }))
      .sort((a, b) => b.invoiceCount - a.invoiceCount);

    const operatorUserMatches = Array.from(operatorUsage.values())
      .map((usage) => ({
        ...usage,
        ...matchUser(usage.name, mapping.operatorUsers, users, userByEmail),
      }))
      .sort((a, b) => b.invoiceCount - a.invoiceCount);

    const fallbackCashierEmail = mapping.fallbackCashierEmail?.trim() ?? '';
    const fallbackCashierUser = fallbackCashierEmail
      ? (userByEmail.get(normalizeKey(fallbackCashierEmail)) ?? null)
      : null;
    const fallbackCashierStatus = {
      email: fallbackCashierEmail || null,
      exists: Boolean(fallbackCashierUser),
      active: userIsActive(fallbackCashierUser),
      user: fallbackCashierUser
        ? {
            id: fallbackCashierUser.id,
            email: fallbackCashierUser.email,
            fullName: fallbackCashierUser.fullName,
            isActive: fallbackCashierUser.isActive,
            deletedAt: fallbackCashierUser.deletedAt,
          }
        : null,
    };

    const expeditionMatches = Array.from(expeditionUsage.values())
      .map((usage) => {
        const mappedTarget = lookupRecordCi(mapping.expeditions, usage.name);
        let method = 'unmatched';
        let expedition: ExpeditionRow | null = null;
        if (mappedTarget) {
          expedition =
            expeditionByCode.get(normalizeKey(mappedTarget)) ??
            expeditionByName.get(normalizeKey(mappedTarget)) ??
            null;
          method = expedition ? 'mapping' : 'mapping-missing';
        } else {
          expedition =
            expeditionByCode.get(normalizeKey(usage.name)) ??
            expeditionByName.get(normalizeKey(usage.name)) ??
            null;
          method = expedition ? 'exact' : 'unmatched';
        }
        return {
          ...usage,
          method,
          expedition: expedition
            ? {
                id: expedition.id,
                code: expedition.code,
                name: expedition.name,
                isActive: expedition.isActive,
                deletedAt: expedition.deletedAt,
                active: expedition.isActive && !expedition.deletedAt,
              }
            : null,
        };
      })
      .sort((a, b) => b.invoiceCount - a.invoiceCount);

    const usedExpeditionCodes = new Set(
      expeditions.map((expedition) => expedition.code.toUpperCase()),
    );
    const expeditionsToAutoCreate = expeditionMatches
      .filter(
        (entry) =>
          entry.method === 'unmatched' || entry.method === 'mapping-missing',
      )
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => ({
        name: entry.name,
        code: makeExpeditionCode(entry.name, usedExpeditionCodes),
        invoiceCount: entry.invoiceCount,
      }))
      .sort(
        (a, b) =>
          b.invoiceCount - a.invoiceCount || a.name.localeCompare(b.name),
      );

    const paymentMethodMatches = Array.from(paymentMethodUsage.values())
      .map((usage) => {
        const method =
          paymentMethodByCode.get(normalizeKey(usage.method)) ??
          paymentMethodByName.get(normalizeKey(usage.method)) ??
          null;
        return {
          sourcePaymentMethod: usage.method,
          legCount: usage.legCount,
          amount: round2(usage.amount),
          rawMethods: Array.from(usage.rawMethods).sort(),
          kasBanks: Array.from(usage.kasBanks).sort(),
          matched: Boolean(method),
          paymentMethod: method
            ? {
                id: method.id,
                code: method.code,
                name: method.name,
                isActive: method.isActive,
                deletedAt: method.deletedAt,
                active: method.isActive && !method.deletedAt,
              }
            : null,
        };
      })
      .sort((a, b) => b.legCount - a.legCount);

    const rawMethodMatches = Array.from(rawMethodUsage.values())
      .map((usage) => {
        const method =
          paymentMethodByCode.get(normalizeKey(usage.rawMethod)) ??
          paymentMethodByName.get(normalizeKey(usage.rawMethod)) ??
          null;
        return {
          rawMethod: usage.rawMethod,
          legCount: usage.legCount,
          matchesPaymentMethodCodeOrName: Boolean(method),
          paymentMethodCode: method?.code ?? null,
        };
      })
      .sort((a, b) => b.legCount - a.legCount);

    const paymentTermMatches = Array.from(termUsage.values())
      .map((usage) => {
        const trimmed = usage.termin.trim();
        const isBlank = trimmed === '' || trimmed === '(blank)';
        const term = isBlank
          ? null
          : (paymentTermByCode.get(normalizeKey(trimmed)) ??
            paymentTermByName.get(normalizeKey(trimmed)) ??
            null);
        return {
          sourceTermin: usage.termin,
          isBlank,
          invoiceCount: usage.invoiceCount,
          totalFaktur: round2(usage.totalFaktur),
          matched: Boolean(term),
          paymentTerm: term
            ? {
                id: term.id,
                code: term.code,
                name: term.name,
                days: term.days,
                isActive: term.isActive,
                deletedAt: term.deletedAt,
                active: term.isActive && !term.deletedAt,
              }
            : null,
        };
      })
      .sort((a, b) => b.invoiceCount - a.invoiceCount);

    const workbookDuplicateTransactionNumbers = Array.from(
      transactionNumberCounts.entries(),
    )
      .filter(([, count]) => count > 1)
      .map(([transactionNumber, count]) => ({ transactionNumber, count }));

    const uniqueTransactionNumbers = Array.from(transactionNumberCounts.keys());
    const existingTransactionCollisions: Array<{
      transactionNumber: string;
      id: string;
      status: string;
      invoiceDate: Date | null;
      total: unknown;
    }> = [];
    const collisionQueryChunkSize = 1000;
    for (
      let index = 0;
      index < uniqueTransactionNumbers.length;
      index += collisionQueryChunkSize
    ) {
      const chunk = uniqueTransactionNumbers.slice(
        index,
        index + collisionQueryChunkSize,
      );
      if (chunk.length === 0) continue;
      const found = await prisma.salesTransaction.findMany({
        where: { transactionNumber: { in: chunk } },
        select: {
          id: true,
          transactionNumber: true,
          status: true,
          invoiceDate: true,
          total: true,
        },
      });
      for (const row of found) {
        existingTransactionCollisions.push({
          transactionNumber: row.transactionNumber,
          id: row.id,
          status: row.status,
          invoiceDate: row.invoiceDate,
          total: row.total,
        });
      }
    }
    existingTransactionCollisions.sort((a, b) =>
      a.transactionNumber.localeCompare(b.transactionNumber),
    );
    const collisionsAlreadyInBatch: typeof existingTransactionCollisions = [];
    const collisionsBlocking = existingTransactionCollisions;

    // ------------------------------------------------------------
    // Financial summary
    // ------------------------------------------------------------
    const parsedTotalRows =
      readNumericStat(parseStats, [
        'totalRows',
        'totalRowCount',
        'rowCount',
        'totalDataRows',
        'dataRowCount',
        'dataRows',
        'rowsTotal',
        'rowsParsed',
        'rows',
      ]) ?? rowNumberSet.size;

    const financialSummary = {
      totalRows: parsedTotalRows,
      referencedInvoiceRows: rowNumberSet.size,
      totalInvoices: invoices.length,
      invoicesByStatus: statusCounts,
      transferOutletCount,
      externalServiceCount,
      walkInCount,
      splitPaymentCount,
      nonContiguousInvoiceCount: nonContiguousInvoices.length,
      nonContiguousInvoices,
      totalFaktur: round2(totalFaktur),
      totalHpp: round2(totalHpp),
      totalLaba: round2(totalLaba),
      totalRetur: round2(totalRetur),
      voidRetainedPayments: round2(voidRetainedPayments),
      voidInvoicesWithPayments,
      reconciliationMismatchCount: reconciliationMismatches.length,
      reconciliationMismatches,
      parserWarningCount: parseWarnings.length,
      parserWarnings: parseWarnings,
      parserStats: parseStats,
      parserStatsSummary: formatStatsSummary(parseStats),
      blankTransactionNumbers,
    };

    // ------------------------------------------------------------
    // Checklist GO / NO-GO
    // ------------------------------------------------------------
    const blockers: string[] = [];
    const warnings: string[] = [];
    const autoCreateProducts = mapping.autoCreateMissingProducts === true;
    const autoCreateCustomers = mapping.autoCreateMissingCustomers === true;
    const autoCreateExpeditions = mapping.autoCreateMissingExpeditions === true;

    const invalidOutlets = Array.from(outletResolutions.values()).filter(
      (entry) => !entry.ok,
    );
    const invalidWarehouses = Array.from(warehouseResolutions.values()).filter(
      (entry) => !entry.ok,
    );
    const transferFailures = transferOutletReadiness.filter(
      (entry) => !entry.ok,
    );
    const inactiveProductCount = productMatchedInactive.length;
    const unmatchedProductCount = productUnmatched.length;
    const inactiveCustomerCount = customerMatchedInactive.length;
    const unmatchedCustomerCount = customerUnmatched.length;
    const unmatchedSales = salesUserMatches.filter(
      (entry) =>
        entry.method === 'unmatched' ||
        entry.method === 'mapping-missing' ||
        entry.method === 'ambiguous',
    );
    const inactiveSales = salesUserMatches.filter(
      (entry) => entry.user && !userIsActive(entry.user),
    );
    const unmatchedOperators = operatorUserMatches.filter(
      (entry) =>
        entry.method === 'unmatched' ||
        entry.method === 'mapping-missing' ||
        entry.method === 'ambiguous',
    );
    const inactiveOperators = operatorUserMatches.filter(
      (entry) => entry.user && !userIsActive(entry.user),
    );
    const unmatchedExpeditions = expeditionMatches.filter(
      (entry) =>
        entry.method === 'unmatched' || entry.method === 'mapping-missing',
    );
    const inactiveExpeditions = expeditionMatches.filter(
      (entry) => entry.expedition && !entry.expedition.active,
    );
    const unmatchedPaymentMethods = paymentMethodMatches.filter(
      (entry) => !entry.matched,
    );
    const inactivePaymentMethods = paymentMethodMatches.filter(
      (entry) => entry.paymentMethod && !entry.paymentMethod.active,
    );
    const unmatchedPaymentTerms = paymentTermMatches.filter(
      (entry) => !entry.isBlank && !entry.matched,
    );
    const inactivePaymentTerms = paymentTermMatches.filter(
      (entry) => entry.paymentTerm && !entry.paymentTerm.active,
    );
    const unresolvedCustomerTypes = Array.from(
      customerTypeResolutions.values(),
    ).filter((entry) => !entry.customerType);
    const defaultedCustomerTypes = Array.from(
      customerTypeResolutions.values(),
    ).filter((entry) => entry.source === 'default-direct');

    if (invalidOutlets.length > 0) {
      blockers.push(
        `Invalid/unmapped Erzap outlets (${invalidOutlets.length}): ${invalidOutlets
          .map((entry) => entry.name)
          .join(', ')}`,
      );
    }
    if (invalidWarehouses.length > 0) {
      blockers.push(
        `Invalid/unmapped Erzap warehouses (${invalidWarehouses.length}): ${invalidWarehouses
          .map((entry) => entry.name)
          .join(', ')}`,
      );
    }
    if (outletWarehouseMismatches.length > 0) {
      blockers.push(
        `Warehouse/outlet ownership mismatches (${outletWarehouseMismatches.length} outlet-warehouse pair(s))`,
      );
    }
    if (transferFailures.length > 0) {
      blockers.push(
        `POS Transfer Outlet readiness failures (${transferFailures.length}): ${transferFailures
          .map(
            (entry) =>
              `${entry.internalServiceCustomerCode} [${entry.blockers.join('; ')}]`,
          )
          .join(' | ')}`,
      );
    }
    if (inactiveProductCount > 0) {
      blockers.push(
        `Matched inactive/soft-deleted products: ${inactiveProductCount} distinct barcode(s)`,
      );
    }
    if (unmatchedProductCount > 0 && !autoCreateProducts) {
      blockers.push(
        `Unmatched product barcodes: ${unmatchedProductCount} distinct barcode(s)`,
      );
    }
    if (
      autoCreateProducts &&
      productsToAutoCreate.length > 0 &&
      categories.length === 0
    ) {
      blockers.push(
        'autoCreateMissingProducts requires at least one active Category (Product.categoryId is required)',
      );
    }
    if (inactiveCustomerCount > 0) {
      blockers.push(
        `Matched inactive/soft-deleted customers: ${inactiveCustomerCount} distinct customer code(s)`,
      );
    }
    if (unmatchedCustomerCount > 0 && !autoCreateCustomers) {
      blockers.push(
        `Unmatched customer codes: ${unmatchedCustomerCount} distinct code(s) (walk-in blank codes excluded)`,
      );
    }
    if (unresolvedCustomerTypes.length > 0) {
      blockers.push(
        `Unresolved CustomerType for tipePenjualan (${unresolvedCustomerTypes.length}): ${unresolvedCustomerTypes
          .map(
            (entry) =>
              `${entry.tipePenjualan} [${entry.error ?? 'no active match'}]`,
          )
          .join(' | ')}`,
      );
    }
    if (blankBarcodeItemRows > 0) {
      blockers.push(
        `Item rows with blank barcode cannot resolve a Product: ${blankBarcodeItemRows}`,
      );
    }
    if (unmatchedSales.length > 0) {
      blockers.push(
        `Unmatched salespersons: ${unmatchedSales.length} (${unmatchedSales
          .map((entry) => entry.name)
          .join(', ')})`,
      );
    }
    if (inactiveSales.length > 0) {
      blockers.push(
        `Inactive salesperson users: ${inactiveSales
          .map((entry) => entry.name)
          .join(', ')}`,
      );
    }
    if (unmatchedOperators.length > 0) {
      const message = `Unmatched operators: ${unmatchedOperators.length} (${unmatchedOperators
        .map((entry) => entry.name)
        .join(', ')})`;
      if (fallbackCashierStatus.active) {
        warnings.push(`${message} — covered by active fallbackCashierEmail`);
      } else {
        blockers.push(
          `${message} — and fallbackCashierEmail is missing/inactive/not configured`,
        );
      }
    }
    if (inactiveOperators.length > 0) {
      blockers.push(
        `Inactive operator users: ${inactiveOperators.map((entry) => entry.name).join(', ')}`,
      );
    }
    if (!fallbackCashierStatus.active) {
      if (fallbackCashierStatus.email) {
        blockers.push(
          `fallbackCashierEmail "${fallbackCashierStatus.email}" not found or inactive`,
        );
      } else if (
        unmatchedOperators.length > 0 ||
        blankOperatorNameInvoices > 0
      ) {
        blockers.push(
          'fallbackCashierEmail is not configured for unmatched/blank operators',
        );
      } else {
        warnings.push(
          'fallbackCashierEmail is not configured (optional if all operators match)',
        );
      }
    }
    if (unmatchedExpeditions.length > 0 && !autoCreateExpeditions) {
      blockers.push(
        `Unmatched expeditions: ${unmatchedExpeditions.length} (${unmatchedExpeditions
          .map((entry) => entry.name)
          .join(', ')})`,
      );
    }
    if (inactiveExpeditions.length > 0) {
      blockers.push(
        `Inactive expeditions: ${inactiveExpeditions
          .map((entry) => entry.name)
          .join(', ')}`,
      );
    }
    if (unmatchedPaymentMethods.length > 0) {
      blockers.push(
        `Unmatched payment_methods: ${unmatchedPaymentMethods.length} (${unmatchedPaymentMethods
          .map((entry) => entry.sourcePaymentMethod)
          .join(', ')})`,
      );
    }
    if (inactivePaymentMethods.length > 0) {
      blockers.push(
        `Inactive payment_methods: ${inactivePaymentMethods
          .map((entry) => entry.sourcePaymentMethod)
          .join(', ')}`,
      );
    }
    if (unmatchedPaymentTerms.length > 0) {
      blockers.push(
        `Unmatched payment_terms: ${unmatchedPaymentTerms.length} (${unmatchedPaymentTerms
          .map((entry) => entry.sourceTermin)
          .join(', ')})`,
      );
    }
    if (inactivePaymentTerms.length > 0) {
      blockers.push(
        `Inactive payment_terms: ${inactivePaymentTerms
          .map((entry) => entry.sourceTermin)
          .join(', ')}`,
      );
    }
    if (blankTransactionNumbers > 0) {
      blockers.push(
        `Invoices with blank transactionNumber: ${blankTransactionNumbers}`,
      );
    }
    if (workbookDuplicateTransactionNumbers.length > 0) {
      blockers.push(
        `Duplicate transactionNumber inside workbook: ${workbookDuplicateTransactionNumbers.length}`,
      );
    }
    if (collisionsBlocking.length > 0) {
      blockers.push(
        `Duplicate transactionNumber collisions with sales_transactions: ${collisionsBlocking.length}`,
      );
    }
    if (collisionsAlreadyInBatch.length > 0) {
      warnings.push(
        `TransactionNumbers already imported in batch ${batchId}: ${collisionsAlreadyInBatch.length} (will be skipped)`,
      );
    }
    if (reconciliationMismatches.length > 0) {
      blockers.push(
        `Financial reconciliation mismatches: ${reconciliationMismatches.length} invoice(s)`,
      );
    }

    if (parseWarnings.length > 0) {
      warnings.push(`Parser warnings: ${parseWarnings.length}`);
    }
    if (autoCreateProducts && productsToAutoCreate.length > 0) {
      warnings.push(
        `Unmatched product barcodes will be auto-created: ${productsToAutoCreate.length} (productsToAutoCreate)`,
      );
    }
    if (autoCreateCustomers && customersToAutoCreate.count > 0) {
      warnings.push(
        `Unmatched customer codes will be auto-created: ${
          customersToAutoCreate.count
        } (tiers: ${JSON.stringify(customersToAutoCreate.tierDistribution)})`,
      );
    }
    if (autoCreateExpeditions && expeditionsToAutoCreate.length > 0) {
      warnings.push(
        `Unmatched expeditions will be auto-created: ${
          expeditionsToAutoCreate.length
        } (${expeditionsToAutoCreate
          .map((entry) => `${entry.name}->${entry.code}`)
          .join(', ')}) (expeditionsToAutoCreate)`,
      );
    }
    if (defaultedCustomerTypes.length > 0) {
      warnings.push(
        `Tipe Penjualan defaulted to active Direct: ${defaultedCustomerTypes
          .map((entry) => entry.tipePenjualan)
          .join(', ')}`,
      );
    }
    if (nonContiguousInvoices.length > 0) {
      warnings.push(
        `Non-contiguous invoice row groups: ${nonContiguousInvoices.length}`,
      );
    }
    if (blankSalesNameInvoices > 0) {
      warnings.push(`Invoices with blank salesName: ${blankSalesNameInvoices}`);
    }
    if (blankOperatorNameInvoices > 0) {
      warnings.push(
        `Invoices with blank operatorName: ${blankOperatorNameInvoices}`,
      );
    }
    if (voidInvoicesWithPayments > 0) {
      warnings.push(
        `Void invoices retaining payments: ${voidInvoicesWithPayments} invoice(s), total ${fmtMoney(
          voidRetainedPayments,
        )}`,
      );
    }
    if (walkInCount > 0) {
      warnings.push(`Walk-in invoices (blank customerCode): ${walkInCount}`);
    }
    if (splitPaymentCount > 0) {
      warnings.push(`Split-payment invoices: ${splitPaymentCount}`);
    }

    const nonEmptyDbTables = [
      { table: 'sales_transactions', count: salesTransactionCount },
      { table: 'sales_returns', count: salesReturnCount },
      { table: 'product_stocks', count: productStockCount },
      { table: 'stock_lots', count: stockLotCount },
      { table: 'stock_movements', count: stockMovementCount },
      { table: 'journal_entries', count: journalEntryCount },
      { table: 'customer_deposits', count: customerDepositCount },
    ].filter((entry) => entry.count > 0);
    if (nonEmptyDbTables.length > 0) {
      warnings.push(
        `Target DB tables are not empty: ${nonEmptyDbTables
          .map((entry) => `${entry.table}=${entry.count}`)
          .join(', ')}`,
      );
    }

    const go = blockers.length === 0;

    // ------------------------------------------------------------
    // Console output
    // ------------------------------------------------------------
    console.log('============================================================');
    console.log('ERZAP HISTORICAL SALES IMPORT — DRY-RUN PREFLIGHT REPORT');
    console.log('============================================================');
    console.log(`Mode: ${commitRequested ? 'commit' : 'dry-run (read-only)'}`);
    console.log(`Batch ID: ${batchId ?? '(generated on commit)'}`);
    console.log(`Workbook: ${filePath}`);
    console.log(`Mapping: ${mappingPath ?? '(built-in defaults only)'}`);
    console.log(`Generated: ${new Date().toISOString()}`);

    console.log('\n[a] CURRENT DB CLEANLINESS SNAPSHOT');
    console.log(`  sales_transactions : ${salesTransactionCount}`);
    console.log(`  sales_returns      : ${salesReturnCount}`);
    console.log(
      `  product_stocks     : ${productStockCount} (prisma.productStock / table product_stock)`,
    );
    console.log(`  stock_lots         : ${stockLotCount}`);
    console.log(`  stock_movements    : ${stockMovementCount}`);
    console.log(`  journal_entries    : ${journalEntryCount}`);
    console.log(`  customer_deposits  : ${customerDepositCount}`);
    console.log(
      `  active products    : ${activeProductCount} (total ${totalProductCount})`,
    );
    console.log(
      `  active customers   : ${activeCustomerCount} (total ${totalCustomerCount})`,
    );

    console.log('\n[b] WORKBOOK PARSE & FINANCIAL RECONCILIATION SUMMARY');
    console.log(`  Total rows             : ${financialSummary.totalRows}`);
    console.log(
      `  Referenced invoice rows: ${financialSummary.referencedInvoiceRows}`,
    );
    console.log(`  Total invoices         : ${invoices.length}`);
    console.log(
      `  Invoices by status     : completed=${statusCounts.completed ?? 0}, void=${
        statusCounts.void ?? 0
      }, retur_total=${statusCounts.retur_total ?? 0}, retur_partial=${
        statusCounts.retur_partial ?? 0
      }`,
    );
    console.log(
      `  Transfer Outlet        : ${transferOutletCount} | External/Non-transfer: ${externalServiceCount}`,
    );
    console.log(`  Walk-in invoices       : ${walkInCount}`);
    console.log(`  Split-payment invoices : ${splitPaymentCount}`);
    console.log(`  Non-contiguous invoices: ${nonContiguousInvoices.length}`);
    console.log(`  Sum Total Faktur       : ${fmtMoney(totalFaktur)}`);
    console.log(`  Sum Total HPP          : ${fmtMoney(totalHpp)}`);
    console.log(`  Sum Laba               : ${fmtMoney(totalLaba)}`);
    console.log(`  Sum Total Retur        : ${fmtMoney(totalRetur)}`);
    console.log(
      `  Void retained payments : ${fmtMoney(voidRetainedPayments)} (${voidInvoicesWithPayments} void invoice(s))`,
    );
    console.log(
      `  Reconciliation mismatch: ${reconciliationMismatches.length}`,
    );
    console.log(`  Parser warnings        : ${parseWarnings.length}`);
    console.log(
      `  Parser stats           : ${financialSummary.parserStatsSummary}`,
    );
    if (parseWarnings.length > 0) {
      console.log('  First parser warnings:');
      for (const warning of parseWarnings.slice(0, 10)) {
        console.log(`    - ${formatWarning(warning)}`);
      }
    }
    if (reconciliationMismatches.length > 0) {
      console.log('  First reconciliation mismatches:');
      for (const mismatch of reconciliationMismatches.slice(0, 10)) {
        console.log(
          `    - ${mismatch.transactionNumber || '(blank)'} rows=[${mismatch.rowNumbers.join(
            ',',
          )}]: ${mismatch.reasons.join('; ')}`,
        );
      }
    }

    console.log('\n[c] BRANCHES & WAREHOUSES MAPPING');
    console.log('  DB branches:');
    for (const branch of branches) {
      console.log(
        `    - ${branch.code} | ${branch.name} | type=${branch.type} | outletLevel=${
          branch.outletLevel
        } | active=${fmtBool(branch.isActive)} | deleted=${fmtBool(Boolean(branch.deletedAt))}`,
      );
    }
    console.log('  DB warehouses:');
    for (const warehouse of warehouses) {
      const outlet = warehouse.outletId
        ? (branchById.get(warehouse.outletId) ?? null)
        : null;
      console.log(
        `    - ${warehouse.code} | ${warehouse.name} | type=${warehouse.type} | scope=${
          warehouse.scope
        } | outletId=${warehouse.outletId ?? 'null'}${
          outlet ? `(${outlet.code})` : ''
        } | active=${fmtBool(warehouse.isActive)} | deleted=${fmtBool(
          Boolean(warehouse.deletedAt),
        )}`,
      );
    }
    console.log('  Erzap outlets:');
    if (outletResolutions.size === 0) console.log('    (none in workbook)');
    for (const entry of Array.from(outletResolutions.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const branch = entry.resolution.branch;
      console.log(
        `    - "${entry.name}" (${entry.invoiceCount} invoice) -> ${
          entry.resolution.requestedCode ?? 'UNMAPPED'
        }${branch ? ` | ${branch.code} ${branch.name}` : ''} | source=${
          entry.resolution.source
        } | ${entry.ok ? 'OK' : `PROBLEM: ${entry.reason}`}`,
      );
    }
    console.log('  Erzap warehouses:');
    if (warehouseResolutions.size === 0) console.log('    (none in workbook)');
    for (const entry of Array.from(warehouseResolutions.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const warehouse = entry.resolution.warehouse;
      const outlet = warehouse?.outletId
        ? (branchById.get(warehouse.outletId) ?? null)
        : null;
      console.log(
        `    - "${entry.name}" (${entry.invoiceCount} invoice) -> ${
          entry.resolution.requestedCode ?? 'UNMAPPED'
        }${warehouse ? ` | ${warehouse.code} ${warehouse.name}` : ''} | source=${
          entry.resolution.source
        } | ${entry.ok ? 'OK' : `PROBLEM: ${entry.reason}`}${
          outlet ? ` | outlet=${outlet.code}` : ''
        }`,
      );
    }
    if (outletWarehouseMismatches.length > 0) {
      console.log('  Outlet/Warehouse ownership mismatches:');
      for (const mismatch of outletWarehouseMismatches.slice(0, 20)) {
        console.log(
          `    - outlet "${mismatch.outletName}" (${mismatch.outletBranchCode}) vs warehouse "${
            mismatch.warehouseName
          }" (owner=${mismatch.warehouseOutletCode ?? 'null'})`,
        );
      }
    }

    console.log('\n[d] POS TRANSFER OUTLET READINESS');
    if (internalServiceCustomerCodes.length === 0) {
      console.log(
        '  Transfer Outlet: DISABLED (mapping.internalServiceCustomerCodes is explicitly []).',
      );
      console.log(
        '  No Transfer Outlet readiness blockers are evaluated; all Service rows are mapped via customerTypes.',
      );
    } else {
      console.log(
        '  Seller branch readiness (active internal Supplier linked to seller branch):',
      );
      if (sellerBranchReadiness.length === 0)
        console.log('    (no mapped seller branches)');
      for (const seller of sellerBranchReadiness) {
        console.log(
          `    - ${seller.branchCode} ${seller.branchName} | active=${fmtBool(
            seller.branchActive,
          )} | type=${seller.branchType} | outletLevel=${
            seller.outletLevel
          } | eligibleSeller=${fmtBool(seller.eligibleSeller)} | internalSupplier=${
            seller.internalSupplier
              ? `${seller.internalSupplier.supplierCode} (${seller.internalSupplier.name}, active=${fmtBool(
                  seller.internalSupplier.active,
                )})`
              : 'NONE'
          } | hasActiveInternalSupplier=${fmtBool(seller.hasActiveInternalSupplier)}`,
        );
      }
      for (const entry of transferOutletReadiness) {
        console.log(
          `  Internal service customer: ${entry.internalServiceCustomerCode}`,
        );
        console.log(
          `    - Customer exists: ${fmtBool(entry.customerExists)}${
            entry.customer
              ? ` | ${entry.customer.customerCode} ${entry.customer.name} | active=${fmtBool(
                  entry.customer.isActive,
                )} | linkedBranchId=${entry.customer.linkedBranchId ?? 'null'}`
              : ''
          }`,
        );
        console.log(
          `    - linkedBranchId: ${entry.linkedBranchId ?? 'null'}${
            entry.linkedBranch
              ? ` | ${entry.linkedBranch.code} ${entry.linkedBranch.name} | type=${
                  entry.linkedBranch.type
                } | active=${fmtBool(entry.linkedBranch.isActive)}`
              : ''
          }`,
        );
        console.log(
          `    - Seller branches active internal Supplier: ${
            entry.sellerBranches.length === 0
              ? '(no mapped seller branches)'
              : entry.sellerBranches
                  .map(
                    (seller) =>
                      `${seller.branchCode}=${seller.hasActiveInternalSupplier ? 'OK' : 'MISSING'}`,
                  )
                  .join(', ')
          }`,
        );
        console.log(
          `    - Target GOOD/OUTLET warehouses: ${
            entry.targetGoodOutletWarehouses.length === 0
              ? 'NONE'
              : entry.targetGoodOutletWarehouses
                  .map((warehouse) => `${warehouse.code} ${warehouse.name}`)
                  .join('; ')
          }`,
        );
        if (entry.configuredTarget) {
          console.log(
            `    - Configured target: branchCode=${
              entry.configuredTarget.branchCode ?? '(not set)'
            } | warehouseCode=${entry.configuredTarget.warehouseCode ?? '(not set)'} | branchMatchesLinked=${fmtBool(
              entry.configuredTarget.branchMatchesLinked,
            )} | warehouseValid=${fmtBool(
              entry.configuredTarget.warehouseIsTargetGoodOutlet,
            )}`,
          );
        }
        console.log(
          `    - Status: ${entry.ok ? 'OK' : `BLOCKER: ${entry.blockers.join('; ')}`}`,
        );
      }
    }

    console.log('\n[e] PRODUCTS (BARCODES) MATCH REPORT');
    console.log(
      `  Distinct barcodes in workbook: ${barcodeUsage.size} | total item rows: ${
        Array.from(barcodeUsage.values()).reduce(
          (sum, usage) => sum + usage.rowCount,
          0,
        ) + blankBarcodeItemRows
      } | blank-barcode item rows: ${blankBarcodeItemRows}`,
    );
    console.log(
      `  Matched active products       : ${productMatchedActive.length} distinct (${productMatchedActive.reduce(
        (sum, entry) => sum + entry.rowCount,
        0,
      )} item rows) [via override: ${
        productMatchedActive.filter((entry) => entry.viaOverride).length
      }]`,
    );
    console.log(
      `  Matched inactive/soft-deleted : ${productMatchedInactive.length} distinct (${productMatchedInactive.reduce(
        (sum, entry) => sum + entry.rowCount,
        0,
      )} item rows) [via override: ${
        productMatchedInactive.filter((entry) => entry.viaOverride).length
      }]`,
    );
    console.log(
      `  Matched via decimal strip     : ${productMatchedViaDecimalStrip.length} distinct (${productMatchedViaDecimalStrip.reduce(
        (sum, entry) => sum + entry.rowCount,
        0,
      )} item rows)`,
    );
    console.log(`  Unmatched distinct barcodes   : ${productUnmatched.length}`);
    if (productMatchedInactive.length > 0) {
      console.log('  Inactive/soft-deleted matched barcodes:');
      for (const entry of productMatchedInactive.slice(0, 100)) {
        console.log(
          `    - ${entry.barcode}${entry.viaOverride ? ` -> ${entry.matchedBarcode}` : ''} | ${
            entry.sku
          } ${entry.name} | rows=${entry.rowCount} | isActive=${fmtBool(
            entry.isActive,
          )} | deleted=${fmtBool(Boolean(entry.deletedAt))}`,
        );
      }
    }
    if (autoCreateProducts && productsToAutoCreate.length > 0) {
      console.log(
        `  Products to auto-create (WARN, ${productsToAutoCreate.length} distinct, up to 100):`,
      );
      for (const entry of productsToAutoCreate.slice(0, 100)) {
        console.log(
          `    - ${entry.barcode} | name="${entry.name}" | category=${
            entry.category ?? '(fallback)'
          } | brand=${entry.brand ?? '-'} | unit=${
            entry.unit ?? '(PCS fallback)'
          } | costPrice=${fmtMoney(entry.costPrice)} | sellingPrice=${fmtMoney(
            entry.sellingPrice,
          )} | rows=${entry.rowCount}`,
        );
      }
    }
    if (productUnmatched.length > 0 && !autoCreateProducts) {
      console.log('  Unmatched barcodes (up to 100):');
      for (const entry of productUnmatched.slice(0, 100)) {
        const stripFlag = entry.decimalStripMatchesDb
          ? ` | DECIMAL-STRIP MATCH: ${entry.decimalStrippedBarcode} matches ${
              entry.decimalStripMatchedProduct?.sku ?? ''
            } ${entry.decimalStripMatchedProduct?.name ?? ''} (active=${fmtBool(
              Boolean(
                entry.decimalStripMatchedProduct?.isActive &&
                !entry.decimalStripMatchedProduct?.deletedAt,
              ),
            )})`
          : entry.decimalStrippedBarcode
            ? ` | stripped=${entry.decimalStrippedBarcode} (no DB match)`
            : '';
        const overrideFlag = entry.overrideTarget
          ? ` | overrideTarget=${entry.overrideTarget} (missing)`
          : '';
        console.log(
          `    - ${entry.barcode} | rows=${entry.rowCount} | invoices=${entry.invoiceCount} | sample="${entry.sampleProductName}"${overrideFlag}${stripFlag}`,
        );
      }
    }

    console.log('\n[f] CUSTOMERS MATCH REPORT');
    console.log(
      `  Distinct customer codes in workbook: ${customerUsage.size} | walk-in invoices (blank code): ${walkInCount}`,
    );
    console.log(
      `  Matched active customers            : ${customerMatchedActive.length} distinct [via override: ${
        customerMatchedActive.filter((entry) => entry.viaOverride).length
      }]`,
    );
    console.log(
      `  Matched inactive/soft-deleted       : ${customerMatchedInactive.length} distinct`,
    );
    console.log(
      `  Unmatched distinct customer codes   : ${customerUnmatched.length}`,
    );
    if (customerMatchedInactive.length > 0) {
      console.log('  Inactive/soft-deleted matched customers:');
      for (const entry of customerMatchedInactive.slice(0, 100)) {
        console.log(
          `    - ${entry.customerCode}${
            entry.viaOverride ? ` -> ${entry.matchedCustomerCode}` : ''
          } | ${entry.name} | invoices=${entry.invoiceCount} | total=${fmtMoney(
            entry.totalFaktur,
          )} | active=${fmtBool(entry.isActive)} | deleted=${fmtBool(
            Boolean(entry.deletedAt),
          )}`,
        );
      }
    }
    if (autoCreateCustomers && customersToAutoCreate.count > 0) {
      console.log(
        `  Customers to auto-create (WARN): count=${customersToAutoCreate.count} | tierDistribution=${JSON.stringify(
          customersToAutoCreate.tierDistribution,
        )}`,
      );
      console.log('  Sample 10 customers to auto-create:');
      for (const entry of customersToAutoCreate.sample) {
        console.log(
          `    - ${entry.customerCode} | name="${entry.name}" | phone=${
            entry.phone ?? 'null'
          } | tier=${entry.tierCode} | address="${
            entry.address ?? ''
          }" | invoices=${entry.invoiceCount}`,
        );
      }
    }
    if (customerUnmatched.length > 0 && !autoCreateCustomers) {
      console.log('  Unmatched customer codes (up to 100):');
      for (const entry of customerUnmatched.slice(0, 100)) {
        const phoneFlag = entry.phoneMatch
          ? ` | PHONE MATCHES DB: ${entry.phoneMatch.customerCode} ${entry.phoneMatch.name} (active=${fmtBool(
              entry.phoneMatch.isActive && !entry.phoneMatch.deletedAt,
            )})`
          : '';
        const overrideFlag = entry.overrideTarget
          ? ` | overrideTarget=${entry.overrideTarget} (missing)`
          : '';
        console.log(
          `    - ${entry.customerCode} | invoices=${entry.invoiceCount} | total=${fmtMoney(
            entry.totalFaktur,
          )} | name="${entry.sampleName}" | phone="${entry.samplePhone}"${overrideFlag}${phoneFlag}`,
        );
      }
    }

    console.log(
      '\n[g] SALESPERSONS, OPERATORS, EXPEDITIONS, PAYMENTS & DUPLICATES',
    );
    console.log('  Salespersons vs DB users:');
    if (salesUserMatches.length === 0) console.log('    (none in workbook)');
    for (const entry of salesUserMatches) {
      const matchedUser = entry.user
        ? `${entry.user.email} (${entry.user.fullName ?? ''}, active=${fmtBool(
            userIsActive(entry.user),
          )})`
        : 'UNMATCHED';
      console.log(
        `    - "${entry.name}" (${entry.invoiceCount} invoice) | method=${
          entry.method
        } | ${matchedUser}${
          entry.candidates.length > 1
            ? ` | candidates=${entry.candidates
                .map((candidate) => candidate.email)
                .join(', ')}`
            : ''
        }`,
      );
    }
    if (blankSalesNameInvoices > 0) {
      console.log(
        `    - (blank salesName invoices): ${blankSalesNameInvoices}`,
      );
    }
    console.log('  Operators vs DB users:');
    if (operatorUserMatches.length === 0) console.log('    (none in workbook)');
    for (const entry of operatorUserMatches) {
      const matchedUser = entry.user
        ? `${entry.user.email} (${entry.user.fullName ?? ''}, active=${fmtBool(
            userIsActive(entry.user),
          )})`
        : 'UNMATCHED';
      console.log(
        `    - "${entry.name}" (${entry.invoiceCount} invoice) | method=${
          entry.method
        } | ${matchedUser}${
          entry.candidates.length > 1
            ? ` | candidates=${entry.candidates
                .map((candidate) => candidate.email)
                .join(', ')}`
            : ''
        }`,
      );
    }
    if (blankOperatorNameInvoices > 0) {
      console.log(
        `    - (blank operatorName invoices): ${blankOperatorNameInvoices}`,
      );
    }
    console.log(
      `  Fallback cashier: ${
        fallbackCashierStatus.email ?? '(not configured)'
      } | exists=${fmtBool(fallbackCashierStatus.exists)} | active=${fmtBool(
        fallbackCashierStatus.active,
      )}${
        fallbackCashierStatus.user
          ? ` | ${fallbackCashierStatus.user.email} (${fallbackCashierStatus.user.fullName ?? ''})`
          : ''
      }`,
    );
    console.log('  Expeditions vs DB expeditions:');
    if (expeditionMatches.length === 0) console.log('    (none in workbook)');
    for (const entry of expeditionMatches) {
      console.log(
        `    - "${entry.name}" (${entry.invoiceCount} invoice) | method=${
          entry.method
        } | ${
          entry.expedition
            ? `${entry.expedition.code} ${entry.expedition.name} (active=${fmtBool(
                entry.expedition.active,
              )})`
            : 'UNMATCHED'
        }`,
      );
    }
    if (blankExpeditionInvoices > 0) {
      console.log(
        `    - (blank expeditionName invoices): ${blankExpeditionInvoices}`,
      );
    }
    if (autoCreateExpeditions && expeditionsToAutoCreate.length > 0) {
      console.log(
        `  Expeditions to auto-create (WARN, ${expeditionsToAutoCreate.length}):`,
      );
      for (const entry of expeditionsToAutoCreate) {
        console.log(
          `    - "${entry.name}" -> ${entry.code} (${entry.invoiceCount} invoice)`,
        );
      }
    }
    console.log('  Payment methods vs payment_methods:');
    if (paymentMethodMatches.length === 0)
      console.log('    (none in workbook)');
    for (const entry of paymentMethodMatches) {
      console.log(
        `    - ${entry.sourcePaymentMethod} | legs=${entry.legCount} | amount=${fmtMoney(
          entry.amount,
        )} | rawMethods=${entry.rawMethods.join(',') || '-'} | ${
          entry.paymentMethod
            ? `${entry.paymentMethod.code} ${entry.paymentMethod.name} (active=${fmtBool(
                entry.paymentMethod.active,
              )})`
            : 'UNMATCHED'
        }`,
      );
    }
    console.log('  Raw payment methods (informational):');
    if (rawMethodMatches.length === 0) console.log('    (none in workbook)');
    for (const entry of rawMethodMatches) {
      console.log(
        `    - "${entry.rawMethod}" | legs=${entry.legCount} | matches payment_methods=${
          entry.matchesPaymentMethodCodeOrName
            ? `yes (${entry.paymentMethodCode})`
            : 'no'
        }`,
      );
    }
    console.log('  Payment terms vs payment_terms:');
    if (paymentTermMatches.length === 0) console.log('    (none in workbook)');
    for (const entry of paymentTermMatches) {
      console.log(
        `    - "${entry.sourceTermin}" | invoices=${entry.invoiceCount} | total=${fmtMoney(
          entry.totalFaktur,
        )} | ${
          entry.isBlank
            ? 'BLANK (treated as no explicit term)'
            : entry.paymentTerm
              ? `${entry.paymentTerm.code} ${entry.paymentTerm.name} days=${
                  entry.paymentTerm.days
                } (active=${fmtBool(entry.paymentTerm.active)})`
              : 'UNMATCHED'
        }`,
      );
    }
    console.log('  CustomerTypes (tipePenjualan) vs active customer_types:');
    if (customerTypeResolutions.size === 0)
      console.log('    (none in workbook)');
    for (const entry of Array.from(customerTypeResolutions.values()).sort(
      (a, b) => b.invoiceCount - a.invoiceCount,
    )) {
      console.log(
        `    - "${entry.tipePenjualan}" | invoices=${entry.invoiceCount} | source=${
          entry.source
        } | ${
          entry.customerType
            ? `${entry.customerType.code} ${entry.customerType.name}`
            : `UNRESOLVED: ${entry.error ?? 'no active match'}`
        }`,
      );
    }
    console.log(
      `  Duplicate transactionNumber collisions in sales_transactions: ${existingTransactionCollisions.length} (blocking=${collisionsBlocking.length}, already-in-batch=${collisionsAlreadyInBatch.length}) | workbook duplicates: ${workbookDuplicateTransactionNumbers.length} | blank transactionNumber: ${blankTransactionNumbers}`,
    );
    for (const collision of collisionsBlocking.slice(0, 100)) {
      console.log(
        `    - DB collision: ${collision.transactionNumber} (${collision.id}, status=${collision.status}, total=${fmtMoney(
          toNumber(collision.total),
        )})`,
      );
    }
    for (const duplicate of workbookDuplicateTransactionNumbers.slice(0, 100)) {
      console.log(
        `    - Workbook duplicate: ${duplicate.transactionNumber} x ${duplicate.count}`,
      );
    }

    console.log('\n[h] GO / NO-GO PREFLIGHT CHECKLIST');
    console.log(
      `  Result: ${go ? 'GO' : 'NO-GO'} (${blockers.length} blockers)`,
    );
    console.log(`  Blockers (${blockers.length}):`);
    if (blockers.length === 0) console.log('    - none');
    for (const blocker of blockers) console.log(`    - [BLOCKER] ${blocker}`);
    console.log(`  Warnings (${warnings.length}):`);
    if (warnings.length === 0) console.log('    - none');
    for (const warning of warnings) console.log(`    - [WARN] ${warning}`);

    // ------------------------------------------------------------
    // JSON report
    // ------------------------------------------------------------
    const jsonReport = {
      generatedAt: new Date().toISOString(),
      mode: commitRequested ? 'commit' : 'dry-run',
      batchId,
      file: filePath,
      mappingFile: mappingPath ?? null,
      mappingConfig: mapping,
      internalServiceCustomerCodes,
      dbCleanlinessSnapshot: {
        sales_transactions: salesTransactionCount,
        sales_returns: salesReturnCount,
        product_stocks: productStockCount,
        product_stock_prisma_model: 'productStock',
        stock_lots: stockLotCount,
        stock_movements: stockMovementCount,
        journal_entries: journalEntryCount,
        customer_deposits: customerDepositCount,
        active_products: activeProductCount,
        total_products: totalProductCount,
        active_customers: activeCustomerCount,
        total_customers: totalCustomerCount,
      },
      financialSummary,
      branchWarehouseMapping: {
        branches: branches.map((branch) => ({
          ...branch,
          active: branch.isActive && !branch.deletedAt,
        })),
        warehouses: warehouses.map((warehouse) => ({
          ...warehouse,
          outletCode: warehouse.outletId
            ? (branchById.get(warehouse.outletId)?.code ?? null)
            : null,
          active: warehouse.isActive && !warehouse.deletedAt,
        })),
        erzapOutlets: Array.from(outletResolutions.values()).map((entry) => ({
          outletName: entry.name,
          invoiceCount: entry.invoiceCount,
          requestedBranchCode: entry.resolution.requestedCode,
          source: entry.resolution.source,
          branch: entry.resolution.branch,
          ok: entry.ok,
          reason: entry.reason,
        })),
        erzapWarehouses: Array.from(warehouseResolutions.values()).map(
          (entry) => ({
            warehouseName: entry.name,
            invoiceCount: entry.invoiceCount,
            requestedWarehouseCode: entry.resolution.requestedCode,
            source: entry.resolution.source,
            warehouse: entry.resolution.warehouse,
            outletCode: entry.resolution.warehouse?.outletId
              ? (branchById.get(entry.resolution.warehouse.outletId)?.code ??
                null)
              : null,
            ok: entry.ok,
            reason: entry.reason,
          }),
        ),
        outletWarehouseMismatches,
      },
      transferOutletReadiness: {
        enabled: internalServiceCustomerCodes.length > 0,
        note:
          internalServiceCustomerCodes.length === 0
            ? 'DISABLED (internalServiceCustomerCodes explicitly []) — all Service rows mapped via customerTypes'
            : 'enabled',
        sellerBranchReadiness,
        internalServiceCustomers: transferOutletReadiness,
      },
      productsMatch: {
        distinctBarcodes: barcodeUsage.size,
        blankBarcodeItemRows,
        matchedActive: productMatchedActive,
        matchedViaDecimalStrip: productMatchedViaDecimalStrip,
        matchedViaDecimalStripCount: productMatchedViaDecimalStrip.length,
        matchedInactive: productMatchedInactive,
        productsToAutoCreate,
        unmatched: productUnmatched,
      },
      customersMatch: {
        walkInInvoiceCount: walkInCount,
        matchedActive: customerMatchedActive,
        matchedInactive: customerMatchedInactive,
        customersToAutoCreate,
        unmatched: customerUnmatched,
      },
      expeditionsToAutoCreate,
      usersAndMasters: {
        salespersons: salesUserMatches,
        operators: operatorUserMatches,
        fallbackCashier: fallbackCashierStatus,
        expeditions: expeditionMatches,
        expeditionsToAutoCreate,
        paymentMethods: paymentMethodMatches,
        rawPaymentMethods: rawMethodMatches,
        paymentTerms: paymentTermMatches,
        customerTypes: Array.from(customerTypeResolutions.values()),
        duplicateTransactionNumbers: {
          existingDbCollisions: existingTransactionCollisions,
          blockingCollisions: collisionsBlocking,
          alreadyInBatchCollisions: collisionsAlreadyInBatch,
          workbookDuplicates: workbookDuplicateTransactionNumbers,
          blankTransactionNumberInvoices: blankTransactionNumbers,
        },
      },
      checklist: {
        go,
        blockers,
        warnings,
      },
    };

    if (jsonReportPath) {
      try {
        const resolvedPath = path.resolve(jsonReportPath);
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
        fs.writeFileSync(
          resolvedPath,
          `${JSON.stringify(jsonReport, null, 2)}\n`,
          'utf8',
        );
        console.log(`\nJSON report written to: ${resolvedPath}`);
      } catch (error) {
        die(
          `Failed to write JSON report to ${jsonReportPath}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    if (commitRequested) {
      if (!go) {
        console.error(
          `\nCOMMIT ABORTED: preflight is NO-GO with ${blockers.length} blocker(s). No rows were written.`,
        );
        process.exitCode = 1;
        return;
      }
      if (!batchId) {
        throw new Error('Internal error: commit batchId is missing.');
      }
      const commitBatchId = batchId;
      const importTag = `[erzap-import:${commitBatchId}]`;

      console.log(
        '\n[commit] Preflight GO confirmed. Starting Tier 1 history-only commit...',
      );
      console.log(
        '[commit] Zero-write guard: product_stocks, stock_lots, stock_movements, journal_entries, customer_deposits, customer balances are never touched.',
      );
      console.log(`[commit] Batch ID: ${commitBatchId}`);
      console.log(`[commit] Chunk size: ${chunkSize}`);

      const salesUserIdByNormalizedName = new Map<string, string>();
      for (const entry of salesUserMatches) {
        if (entry.user && userIsActive(entry.user)) {
          salesUserIdByNormalizedName.set(
            normalizeKey(entry.name),
            entry.user.id,
          );
        }
      }
      const operatorUserByNormalizedName = new Map<string, UserRow>();
      for (const entry of operatorUserMatches) {
        if (entry.user && userIsActive(entry.user)) {
          operatorUserByNormalizedName.set(
            normalizeKey(entry.name),
            entry.user,
          );
        }
      }
      const expeditionIdByName = new Map<string, string>();
      for (const entry of expeditionMatches) {
        if (entry.expedition && entry.expedition.active) {
          expeditionIdByName.set(normalizeKey(entry.name), entry.expedition.id);
        }
      }
      const paymentTermIdByTermin = new Map<string, string>();
      for (const entry of paymentTermMatches) {
        if (!entry.isBlank && entry.paymentTerm) {
          paymentTermIdByTermin.set(
            normalizeKey(entry.sourceTermin),
            entry.paymentTerm.id,
          );
        }
      }
      const defaultTunaiTerm =
        paymentTerms.find(
          (term) =>
            normalizeKey(term.code) === 'tunai' &&
            term.isActive &&
            !term.deletedAt,
        ) ?? null;
      const paymentMethodCodeBySource = new Map<string, string>();
      for (const entry of paymentMethodMatches) {
        if (entry.paymentMethod) {
          paymentMethodCodeBySource.set(
            normalizeKey(entry.sourcePaymentMethod),
            entry.paymentMethod.code,
          );
        }
      }
      const customerTypeIdByTipe = new Map<string, string>();
      for (const [key, entry] of customerTypeResolutions) {
        if (entry.customerType) {
          customerTypeIdByTipe.set(key, entry.customerType.id);
        }
      }

      // Step 1: Auto-create missing products
      const usedSkus = new Set(
        products.map((product) => normalizeKey(product.sku)),
      );
      const fallbackCategory =
        categories.find((category) =>
          ['umum', 'lainnya', 'uncategorized', 'sparepart'].includes(
            normalizeName(category.name),
          ),
        ) ??
        categories[0] ??
        null;
      const fallbackUnit =
        units.find((unit) => normalizeKey(unit.code) === 'pcs0000001') ??
        units.find(
          (unit) =>
            normalizeKey(unit.name) === 'pcs' ||
            normalizeKey(unit.code) === 'pcs',
        ) ??
        null;
      const userTier = customerTierByCode.get('user') ?? null;

      let createdProductsCount = 0;
      if (autoCreateProducts && productAutoCreateInternal.length > 0) {
        console.log(
          `\n[commit] Step 1: auto-creating missing products (${productAutoCreateInternal.length})...`,
        );
        for (
          let index = 0;
          index < productAutoCreateInternal.length;
          index += 1
        ) {
          const candidate = productAutoCreateInternal[index];
          const existingProduct =
            productByBarcode.get(candidate.barcode) ?? null;
          if (existingProduct) {
            console.log(
              `  skip product ${candidate.barcode}: already exists (${existingProduct.sku})`,
            );
            continue;
          }
          const category =
            findMasterByNameOrCode(categories, candidate.category) ??
            fallbackCategory;
          if (!category) {
            throw new Error(
              `Cannot auto-create product ${candidate.barcode}: no active Category available (Product.categoryId is required)`,
            );
          }
          const brand = findMasterByNameOrCode(brands, candidate.brand);
          const unit =
            findMasterByNameOrCode(units, candidate.unit) ?? fallbackUnit;
          const baseSku = `ERZAP-${candidate.barcode}`;
          let sku = baseSku;
          let suffix = 2;
          while (usedSkus.has(normalizeKey(sku))) {
            sku = `${baseSku}-${suffix}`;
            suffix += 1;
          }
          usedSkus.add(normalizeKey(sku));
          let createdProduct: {
            id: string;
            barcode: string | null;
            sku: string;
            name: string;
            isActive: boolean;
            deletedAt: Date | null;
          };
          let wasCreated = false;
          try {
            createdProduct = await prisma.product.create({
              data: {
                barcode: candidate.barcode,
                sku,
                name: candidate.name,
                categoryId: category.id,
                brandId: brand?.id ?? null,
                unitId: unit?.id ?? null,
                costPrice: round2(candidate.costPrice),
                isActive: true,
                description: importTag,
              },
              select: {
                id: true,
                barcode: true,
                sku: true,
                name: true,
                isActive: true,
                deletedAt: true,
              },
            });
            wasCreated = true;
          } catch (error) {
            const existingAfterError = await prisma.product.findFirst({
              where: { barcode: candidate.barcode },
              select: {
                id: true,
                barcode: true,
                sku: true,
                name: true,
                isActive: true,
                deletedAt: true,
              },
            });
            if (!existingAfterError) throw error;
            createdProduct = existingAfterError;
          }
          if (wasCreated && userTier && candidate.sellingPrice > 0) {
            await prisma.productTierPrice.create({
              data: {
                productId: createdProduct.id,
                tierId: userTier.id,
                price: round2(candidate.sellingPrice),
              },
            });
          }
          const productRow: ProductRow = {
            id: createdProduct.id,
            barcode: createdProduct.barcode,
            sku: createdProduct.sku,
            name: createdProduct.name,
            isActive: createdProduct.isActive,
            deletedAt: createdProduct.deletedAt,
          };
          productByBarcode.set(candidate.barcode, productRow);
          if (wasCreated) createdProductsCount += 1;
          if (
            (index + 1) % 25 === 0 ||
            index + 1 === productAutoCreateInternal.length
          ) {
            console.log(
              `  products processed ${index + 1}/${productAutoCreateInternal.length} (created ${createdProductsCount})`,
            );
          }
        }
        console.log(
          `[commit] Step 1 complete: products auto-created = ${createdProductsCount}`,
        );
      }

      // Step 2: Auto-create missing customers
      let createdCustomersCount = 0;
      if (autoCreateCustomers && customerAutoCreateInternal.length > 0) {
        const pendingCustomers = customerAutoCreateInternal.filter(
          (entry) => !customerByCode.has(normalizeKey(entry.customerCode)),
        );
        const customerChunks = chunkArray(pendingCustomers, 200);
        console.log(
          `\n[commit] Step 2: auto-creating missing customers (${pendingCustomers.length} pending, ${customerChunks.length} chunk(s) of <=200)...`,
        );
        for (
          let chunkIndex = 0;
          chunkIndex < customerChunks.length;
          chunkIndex += 1
        ) {
          const chunk = customerChunks[chunkIndex];
          const result = await prisma.customer.createMany({
            data: chunk.map((entry) => ({
              customerCode: entry.customerCode,
              name: entry.name,
              phone: entry.phone,
              address: entry.address,
              tierId: entry.tierId,
              notes:
                entry.rawPhoneKeptInNotes && entry.rawPhone
                  ? `${importTag} | rawPhone: ${entry.rawPhone}`
                  : importTag,
              isActive: true,
            })),
            skipDuplicates: true,
          });
          createdCustomersCount += result.count;
          const fetchedRows = await prisma.customer.findMany({
            where: {
              customerCode: {
                in: chunk.map((entry) => entry.customerCode),
              },
            },
            select: {
              id: true,
              customerCode: true,
              name: true,
              phone: true,
              alternatePhone: true,
              linkedBranchId: true,
              isActive: true,
              deletedAt: true,
            },
          });
          for (const row of fetchedRows) {
            const customerRow: CustomerRow = {
              id: row.id,
              customerCode: row.customerCode,
              name: row.name,
              phone: row.phone,
              alternatePhone: row.alternatePhone,
              linkedBranchId: row.linkedBranchId,
              isActive: row.isActive,
              deletedAt: row.deletedAt,
            };
            customerByCode.set(normalizeKey(row.customerCode), customerRow);
          }
          console.log(
            `  customers chunk ${chunkIndex + 1}/${customerChunks.length}: created ${result.count} (total ${createdCustomersCount})`,
          );
        }
        console.log(
          `[commit] Step 2 complete: customers auto-created = ${createdCustomersCount}`,
        );
      }

      // Step 2b: Auto-create missing expeditions
      let createdExpeditionsCount = 0;
      if (autoCreateExpeditions && expeditionsToAutoCreate.length > 0) {
        console.log(
          `\n[commit] Step 2b: auto-creating missing expeditions (${expeditionsToAutoCreate.length})...`,
        );
        for (const candidate of expeditionsToAutoCreate) {
          const existingByCode =
            expeditionByCode.get(normalizeKey(candidate.code)) ?? null;
          const existingByName =
            expeditionByName.get(normalizeKey(candidate.name)) ?? null;
          let createdExpedition: ExpeditionRow | null =
            existingByCode ?? existingByName ?? null;
          let wasCreated = false;
          if (!createdExpedition) {
            try {
              const created = await prisma.expedition.create({
                data: {
                  code: candidate.code,
                  name: candidate.name,
                  description: importTag,
                  isActive: true,
                },
                select: {
                  id: true,
                  code: true,
                  name: true,
                  isActive: true,
                  deletedAt: true,
                },
              });
              createdExpedition = created;
              wasCreated = true;
            } catch (error) {
              const existingAfterError = await prisma.expedition.findFirst({
                where: {
                  OR: [{ code: candidate.code }, { name: candidate.name }],
                },
                select: {
                  id: true,
                  code: true,
                  name: true,
                  isActive: true,
                  deletedAt: true,
                },
              });
              if (!existingAfterError) throw error;
              createdExpedition = existingAfterError;
            }
          }
          expeditionByCode.set(
            normalizeKey(createdExpedition.code),
            createdExpedition,
          );
          expeditionByName.set(
            normalizeKey(createdExpedition.name),
            createdExpedition,
          );
          expeditionIdByName.set(
            normalizeKey(candidate.name),
            createdExpedition.id,
          );
          expeditionIdByName.set(
            normalizeKey(createdExpedition.name),
            createdExpedition.id,
          );
          if (wasCreated) createdExpeditionsCount += 1;
          console.log(
            `  expedition ${wasCreated ? 'created' : 'existing'}: "${candidate.name}" -> ${createdExpedition.code}`,
          );
        }
        console.log(
          `[commit] Step 2b complete: expeditions auto-created = ${createdExpeditionsCount}`,
        );
      }

      // Step 3: Commit invoices in chunks
      const statusMap = {
        completed: { status: 'completed', paymentStatus: 'paid' },
        void: { status: 'void', paymentStatus: 'refunded' },
        retur_total: { status: 'retur', paymentStatus: 'paid' },
        retur_partial: { status: 'completed', paymentStatus: 'paid' },
      } as const;

      const buildTransactionCreateData = (
        invoice: ErzapInvoice,
      ): Record<string, unknown> => {
        const transactionNumber = String(
          invoice.transactionNumber ?? '',
        ).trim();
        if (!transactionNumber) {
          throw new Error('Invoice has blank transactionNumber');
        }
        const branch =
          outletResolutions.get(
            normalizeKey(String(invoice.outletName ?? '').trim()),
          )?.resolution.branch ?? null;
        if (!branch) {
          throw new Error(
            `Unresolved branch for invoice ${transactionNumber} outlet "${invoice.outletName}"`,
          );
        }
        const warehouse =
          warehouseResolutions.get(
            normalizeKey(String(invoice.warehouseName ?? '').trim()),
          )?.resolution.warehouse ?? null;
        if (!warehouse) {
          throw new Error(
            `Unresolved warehouse for invoice ${transactionNumber} warehouse "${invoice.warehouseName}"`,
          );
        }
        const tipeKey = normalizeKey(
          String(invoice.tipePenjualan ?? '').trim(),
        );
        const customerTypeId = customerTypeIdByTipe.get(tipeKey) ?? null;
        if (!customerTypeId) {
          throw new Error(
            `Unresolved CustomerType for invoice ${transactionNumber} tipePenjualan "${invoice.tipePenjualan ?? ''}"`,
          );
        }
        const rawCustomerCode = String(invoice.customerCode ?? '').trim();
        let customerId: string | null = null;
        if (rawCustomerCode) {
          const override = lookupRecordCi(
            mapping.customerCodeOverrides,
            rawCustomerCode,
          );
          const lookupCode = override ?? rawCustomerCode;
          const customer = customerByCode.get(normalizeKey(lookupCode)) ?? null;
          if (!customer) {
            throw new Error(
              `Unresolved customer code "${rawCustomerCode}" for invoice ${transactionNumber}`,
            );
          }
          customerId = customer.id;
        }
        const salesName = String(invoice.salesName ?? '').trim();
        const salesPersonId = salesName
          ? (salesUserIdByNormalizedName.get(normalizeKey(salesName)) ?? null)
          : null;
        if (salesName && !salesPersonId) {
          throw new Error(
            `Unresolved salesperson "${salesName}" for invoice ${transactionNumber}`,
          );
        }
        const operatorName = String(invoice.operatorName ?? '').trim();
        const operatorUser = operatorName
          ? (operatorUserByNormalizedName.get(normalizeKey(operatorName)) ??
            null)
          : null;
        const cashierUser = operatorUser ?? fallbackCashierUser;
        if (!cashierUser || !userIsActive(cashierUser)) {
          throw new Error(
            `Unresolved cashier/operator "${operatorName}" and no active fallback cashier for invoice ${transactionNumber}`,
          );
        }
        const cashierId = cashierUser.id;
        const expeditionName = String(invoice.expeditionName ?? '').trim();
        const expeditionId = expeditionName
          ? (expeditionIdByName.get(normalizeKey(expeditionName)) ?? null)
          : null;
        if (expeditionName && !expeditionId) {
          throw new Error(
            `Unresolved expedition "${expeditionName}" for invoice ${transactionNumber}`,
          );
        }
        const termin = String(invoice.termin ?? '').trim();
        const paymentTermId = termin
          ? (paymentTermIdByTermin.get(normalizeKey(termin)) ?? null)
          : (defaultTunaiTerm?.id ?? null);
        if (termin && !paymentTermId) {
          throw new Error(
            `Unresolved payment term "${termin}" for invoice ${transactionNumber}`,
          );
        }
        const mappedStatus = statusMap[invoice.status] ?? statusMap.completed;
        const voidFields =
          invoice.status === 'void'
            ? {
                voidedAt: invoice.voidedAt ?? null,
                voidedBy: cashierId,
                voidReason: 'Erzap Dibatalkan (imported)',
              }
            : {};
        const items = (Array.isArray(invoice.items) ? invoice.items : []).map(
          (item) => {
            const barcode = String(item.barcode ?? '').trim();
            if (!barcode) {
              throw new Error(
                `Blank item barcode on invoice ${transactionNumber}`,
              );
            }
            const productLookup = resolveProductByErzapBarcode(
              barcode,
              mapping,
              productByBarcode,
            );
            const product = productLookup.product;
            if (!product) {
              throw new Error(
                `Unresolved product barcode "${barcode}" on invoice ${transactionNumber}`,
              );
            }
            return {
              productId: product.id,
              productName: String(item.productName ?? product.name),
              productSku: product.sku,
              quantity: toNumber(item.quantity),
              unitPrice: toNumber(item.unitPrice),
              discountAmount: toNumber(item.discountAmount),
              subtotal: toNumber(item.subtotal),
              unitCost: toNumber(item.unitCost),
              notes: item.itemNotes ?? null,
              createdAt: invoice.createdAt,
            };
          },
        );
        const payments = (
          Array.isArray(invoice.payments) ? invoice.payments : []
        ).map((payment) => {
          const sourceMethod = String(payment.paymentMethod ?? '').trim();
          const paymentMethod =
            paymentMethodCodeBySource.get(normalizeKey(sourceMethod)) ??
            sourceMethod;
          return {
            paymentMethod,
            amount: toNumber(payment.amount),
            status:
              payment.status ??
              (invoice.status === 'void' ? 'refunded' : 'completed'),
            paidAt: invoice.createdAt,
            createdAt: invoice.createdAt,
            paymentDetails: {
              leg: payment.leg,
              kasBank: payment.kasBank ?? null,
              erzapMethod: payment.rawMethod ?? null,
              tendered: toNumber(payment.tendered),
              change: toNumber(payment.change),
            },
          };
        });
        const internalNotes = [
          importTag,
          `operator: ${invoice.operatorName ?? ''}`,
          `keterangan: ${invoice.keterangan ?? ''}`,
          `tipePenjualan: ${invoice.tipePenjualan ?? ''}`,
          `statusRaw: ${invoice.statusRaw ?? ''}`,
          `totalRetur: ${round2(toNumber(invoice.totalRetur))}`,
        ].join('\n');
        const isShipped = Boolean(expeditionId);
        const shippingBearer = isShipped
          ? toNumber(invoice.shippingCost) > 0
            ? 'BUYER'
            : 'NONE'
          : null;

        return {
          transactionNumber,
          transactionType: 'pos',
          branchId: branch.id,
          warehouseId: warehouse.id,
          customerId,
          customerTypeId,
          paymentTermId,
          cashierId,
          salesPersonId,
          status: mappedStatus.status,
          paymentStatus: mappedStatus.paymentStatus,
          subtotal: toNumber(invoice.subtotal),
          discountAmount: toNumber(invoice.discountAmount),
          taxPercentage: 0,
          taxAmount: toNumber(invoice.taxAmount),
          shippingCost: toNumber(invoice.shippingCost),
          total: toNumber(invoice.total),
          invoiceDate: invoice.invoiceDate,
          createdAt: invoice.createdAt,
          isShipped,
          expeditionId,
          shippingBearer,
          trackingNumber: invoice.trackingNumber ?? null,
          isTransferOutlet: Boolean(invoice.isTransferOutlet),
          importBatchId: commitBatchId,
          receiptNotes: invoice.headerNotes ?? null,
          internalNotes,
          ...voidFields,
          items: { create: items },
          payments: { create: payments },
        };
      };

      const totalChunks = Math.ceil(invoices.length / chunkSize);
      let createdTransactionsCount = 0;
      let skippedTransactionsCount = 0;
      console.log(
        `\n[commit] Step 3: committing ${invoices.length} invoice(s) in ${totalChunks} chunk(s)...`,
      );
      for (
        let chunkIndex = 0;
        chunkIndex < invoices.length;
        chunkIndex += chunkSize
      ) {
        const chunk = invoices.slice(chunkIndex, chunkIndex + chunkSize);
        const chunkNumbers = chunk
          .map((invoice) => String(invoice.transactionNumber ?? '').trim())
          .filter(Boolean);
        const existingRows =
          chunkNumbers.length > 0
            ? await prisma.salesTransaction.findMany({
                where: { transactionNumber: { in: chunkNumbers } },
                select: { transactionNumber: true },
              })
            : [];
        const existingSet = new Set(
          existingRows.map((row) => row.transactionNumber),
        );
        const toCreate: ErzapInvoice[] = [];
        let chunkSkipped = 0;
        for (const invoice of chunk) {
          const number = String(invoice.transactionNumber ?? '').trim();
          if (!number || existingSet.has(number)) {
            chunkSkipped += 1;
            skippedTransactionsCount += 1;
          } else {
            toCreate.push(invoice);
            existingSet.add(number);
          }
        }
        if (toCreate.length > 0) {
          await prisma.$transaction(
            async (tx) => {
              for (const invoice of toCreate) {
                const data: Record<string, unknown> =
                  buildTransactionCreateData(invoice);
                await (tx.salesTransaction as any).create({ data });
              }
            },
            { timeout: 60000 },
          );
          createdTransactionsCount += toCreate.length;
        }
        console.log(
          `[commit] Step 3 chunk ${Math.floor(chunkIndex / chunkSize) + 1}/${totalChunks}: created ${toCreate.length}, skipped ${chunkSkipped} (cumulative created ${createdTransactionsCount}, skipped ${skippedTransactionsCount})`,
        );
      }
      console.log(
        `[commit] Step 3 complete: transactions created = ${createdTransactionsCount}, skipped duplicates = ${skippedTransactionsCount}`,
      );

      // Step 4: Post-commit reconciliation check
      const committedRows = (await (prisma.salesTransaction as any).findMany({
        where: { importBatchId: commitBatchId },
        select: {
          status: true,
          total: true,
          items: { select: { quantity: true, unitCost: true } },
          payments: { select: { amount: true } },
        },
      })) as Array<{
        status: string;
        total: unknown;
        items: Array<{ quantity: unknown; unitCost: unknown }>;
        payments: Array<{ amount: unknown }>;
      }>;
      const dbByStatus: Record<string, number> = {
        completed: 0,
        void: 0,
        retur: 0,
      };
      let dbTotal = 0;
      let dbItemHpp = 0;
      let dbPaymentCount = 0;
      let dbPaymentSum = 0;
      for (const row of committedRows) {
        dbByStatus[row.status] = (dbByStatus[row.status] ?? 0) + 1;
        dbTotal += toNumber(row.total);
        for (const item of row.items) {
          dbItemHpp += toNumber(item.quantity) * toNumber(item.unitCost);
        }
        for (const payment of row.payments) {
          dbPaymentCount += 1;
          dbPaymentSum += toNumber(payment.amount);
        }
      }
      const expectedByStatus: Record<string, number> = {
        completed:
          (statusCounts.completed ?? 0) + (statusCounts.retur_partial ?? 0),
        void: statusCounts.void ?? 0,
        retur: statusCounts.retur_total ?? 0,
      };
      let expectedItemHpp = 0;
      let expectedPaymentCount = 0;
      let expectedPaymentSum = 0;
      for (const invoice of invoices) {
        for (const item of Array.isArray(invoice.items) ? invoice.items : []) {
          expectedItemHpp += toNumber(item.quantity) * toNumber(item.unitCost);
        }
        for (const payment of Array.isArray(invoice.payments)
          ? invoice.payments
          : []) {
          expectedPaymentCount += 1;
          expectedPaymentSum += toNumber(payment.amount);
        }
      }
      const reconciliationMismatchesList: string[] = [];
      if (committedRows.length !== invoices.length) {
        reconciliationMismatchesList.push(
          `transaction count DB ${committedRows.length} != workbook ${invoices.length}`,
        );
      }
      for (const statusKey of ['completed', 'void', 'retur']) {
        if (
          (dbByStatus[statusKey] ?? 0) !== (expectedByStatus[statusKey] ?? 0)
        ) {
          reconciliationMismatchesList.push(
            `status ${statusKey}: DB ${dbByStatus[statusKey] ?? 0} != expected ${expectedByStatus[statusKey] ?? 0}`,
          );
        }
      }
      if (Math.abs(round2(dbTotal) - round2(totalFaktur)) > 0.01) {
        reconciliationMismatchesList.push(
          `SUM(total) DB ${fmtMoney(dbTotal)} != expected ${fmtMoney(totalFaktur)}`,
        );
      }
      if (Math.abs(round2(dbItemHpp) - round2(expectedItemHpp)) > 0.01) {
        reconciliationMismatchesList.push(
          `SUM(item.quantity*unitCost) DB ${fmtMoney(dbItemHpp)} != expected ${fmtMoney(expectedItemHpp)}`,
        );
      }
      if (dbPaymentCount !== expectedPaymentCount) {
        reconciliationMismatchesList.push(
          `payment legs DB ${dbPaymentCount} != expected ${expectedPaymentCount}`,
        );
      }
      if (Math.abs(round2(dbPaymentSum) - round2(expectedPaymentSum)) > 0.01) {
        reconciliationMismatchesList.push(
          `SUM(payment.amount) DB ${fmtMoney(dbPaymentSum)} != expected ${fmtMoney(expectedPaymentSum)}`,
        );
      }

      console.log('\n[commit] Step 4: Post-commit reconciliation');
      console.log(
        `  Sales transactions : DB ${committedRows.length} | workbook ${invoices.length}`,
      );
      console.log(
        `  Status counts      : DB completed=${dbByStatus.completed ?? 0}, void=${
          dbByStatus.void ?? 0
        }, retur=${dbByStatus.retur ?? 0} | expected completed=${
          expectedByStatus.completed ?? 0
        }, void=${expectedByStatus.void ?? 0}, retur=${
          expectedByStatus.retur ?? 0
        }`,
      );
      console.log(
        `  SUM(total)         : DB ${fmtMoney(dbTotal)} | workbook ${fmtMoney(totalFaktur)}`,
      );
      console.log(
        `  SUM(item qty*cost) : DB ${fmtMoney(dbItemHpp)} | workbook ${fmtMoney(expectedItemHpp)}`,
      );
      console.log(
        `  Payment legs / sum : DB ${dbPaymentCount} / ${fmtMoney(
          dbPaymentSum,
        )} | workbook ${expectedPaymentCount} / ${fmtMoney(expectedPaymentSum)}`,
      );
      if (reconciliationMismatchesList.length > 0) {
        console.error('  Reconciliation: MISMATCH');
        for (const mismatch of reconciliationMismatchesList) {
          console.error(`    - ${mismatch}`);
        }
        process.exitCode = 1;
      } else {
        console.log('  Reconciliation: OK (all checks matched)');
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
  process.exit(1);
});
