import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { FilesController } from './files.controller';
import { PrismaService } from '../../shared/services/prisma.service';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';

describe('FilesController (IGDERP-254, http)', () => {
  let app: INestApplication<App>;
  let prisma: {
    purchaseAttachment: { findUnique: jest.Mock };
    servicePhoto: { findUnique: jest.Mock };
    attendance: { findUnique: jest.Mock };
    expense: { findUnique: jest.Mock };
    journalEntry: { findUnique: jest.Mock };
    branch: { findUnique: jest.Mock };
  };
  let storage: { read: jest.Mock };
  let tokens: { verify: jest.Mock };

  beforeEach(async () => {
    prisma = {
      purchaseAttachment: { findUnique: jest.fn().mockResolvedValue(null) },
      servicePhoto: { findUnique: jest.fn().mockResolvedValue(null) },
      attendance: { findUnique: jest.fn().mockResolvedValue(null) },
      expense: { findUnique: jest.fn().mockResolvedValue(null) },
      journalEntry: { findUnique: jest.fn().mockResolvedValue(null) },
      branch: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    storage = { read: jest.fn().mockReturnValue(Buffer.from('%PDF-1.4 bytes')) };
    tokens = { verify: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FilesController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: FileTokenService, useValue: tokens },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('streams purchase bytes with content-type on a valid token', async () => {
    prisma.purchaseAttachment.findUnique.mockResolvedValue({
      id: 'att-1',
      filePath: '/uploads/purchase-docs/x.pdf',
      fileName: 'invoice.pdf',
      mimeType: 'application/pdf',
    });
    const res = await request(app.getHttpServer()).get('/files/purchase/att-1?token=good');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(tokens.verify).toHaveBeenCalledWith('purchase', 'att-1', 'good');
  });

  it('rejects tampered tokens without touching storage', async () => {
    tokens.verify.mockImplementation(() => {
      throw new (require('@nestjs/common').ForbiddenException)('Invalid file token');
    });
    const res = await request(app.getHttpServer()).get('/files/purchase/att-1?token=bad');
    expect(res.status).toBe(403);
    expect(storage.read).not.toHaveBeenCalled();
  });

  it('404s unknown ids and unknown kinds', async () => {
    const res = await request(app.getHttpServer()).get('/files/purchase/missing?token=t');
    expect(res.status).toBe(404);
    const res2 = await request(app.getHttpServer()).get('/files/nope/x?token=t');
    expect(res2.status).toBe(404);
  });

  it('streams the clock-in selfie for attendance/:id:in on a valid token', async () => {
    prisma.attendance.findUnique.mockResolvedValue({
      id: 'att-9',
      clockInPhotoUrl: '/uploads/attendance-selfies/selfie-u9-1.jpg',
      clockOutPhotoUrl: null,
    });
    const res = await request(app.getHttpServer()).get('/files/attendance/att-9:in?token=good');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/jpeg');
    expect(tokens.verify).toHaveBeenCalledWith('attendance', 'att-9:in', 'good');
    expect(prisma.attendance.findUnique).toHaveBeenCalledWith({ where: { id: 'att-9' } });
    expect(storage.read).toHaveBeenCalledWith('/uploads/attendance-selfies/selfie-u9-1.jpg');
  });

  it('streams the clock-out selfie for attendance/:id:out', async () => {
    prisma.attendance.findUnique.mockResolvedValue({
      id: 'att-9',
      clockInPhotoUrl: '/uploads/attendance-selfies/selfie-u9-1.jpg',
      clockOutPhotoUrl: '/uploads/attendance-selfies/selfie-u9-2.png',
    });
    const res = await request(app.getHttpServer()).get('/files/attendance/att-9:out?token=good');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(storage.read).toHaveBeenCalledWith('/uploads/attendance-selfies/selfie-u9-2.png');
  });

  it('404s attendance without a side, with a bad side, or with no photo on that side', async () => {
    prisma.attendance.findUnique.mockResolvedValue({
      id: 'att-9',
      clockInPhotoUrl: '/uploads/attendance-selfies/selfie-u9-1.jpg',
      clockOutPhotoUrl: null,
    });
    // No side at all — the signed id must bind :in|:out.
    expect((await request(app.getHttpServer()).get('/files/attendance/att-9?token=t')).status).toBe(404);
    expect((await request(app.getHttpServer()).get('/files/attendance/att-9:late?token=t')).status).toBe(404);
    // Side present but no photo stored for it.
    expect((await request(app.getHttpServer()).get('/files/attendance/att-9:out?token=t')).status).toBe(404);
    // Unknown attendance row.
    prisma.attendance.findUnique.mockResolvedValue(null);
    expect((await request(app.getHttpServer()).get('/files/attendance/nope:in?token=t')).status).toBe(404);
  });

  it('streams expense receipt bytes with stored mime type and file name', async () => {
    prisma.expense.findUnique.mockResolvedValue({
      id: 'exp-1',
      receiptPath: '/uploads/expense-receipts/receipt-1.pdf',
      receiptMimeType: 'application/pdf',
      receiptFileName: 'nota.pdf',
    });
    const res = await request(app.getHttpServer()).get('/files/expense/exp-1?token=good');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toContain('nota.pdf');
    expect(tokens.verify).toHaveBeenCalledWith('expense', 'exp-1', 'good');
    expect(prisma.expense.findUnique).toHaveBeenCalledWith({ where: { id: 'exp-1' } });
    expect(storage.read).toHaveBeenCalledWith('/uploads/expense-receipts/receipt-1.pdf');
  });

  it('404s an expense receipt when the row or receipt path is missing', async () => {
    expect((await request(app.getHttpServer()).get('/files/expense/missing?token=t')).status).toBe(404);
    prisma.expense.findUnique.mockResolvedValue({ id: 'exp-1', receiptPath: null });
    expect((await request(app.getHttpServer()).get('/files/expense/exp-1?token=t')).status).toBe(404);
  });

  it('streams cash transfer document bytes with stored mime type and file name', async () => {
    prisma.journalEntry.findUnique.mockResolvedValue({
      id: 'je-1',
      attachmentPath: '/uploads/cash-transfer-docs/je-1.pdf',
      attachmentMimeType: 'application/pdf',
      attachmentFileName: 'bukti-transfer.pdf',
    });
    const res = await request(app.getHttpServer()).get('/files/cash-transfer/je-1?token=good');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toContain('bukti-transfer.pdf');
    expect(tokens.verify).toHaveBeenCalledWith('cash-transfer', 'je-1', 'good');
    expect(prisma.journalEntry.findUnique).toHaveBeenCalledWith({ where: { id: 'je-1' } });
    expect(storage.read).toHaveBeenCalledWith('/uploads/cash-transfer-docs/je-1.pdf');
  });

  it('404s a cash transfer document when the row or attachment path is missing', async () => {
    expect((await request(app.getHttpServer()).get('/files/cash-transfer/missing?token=t')).status).toBe(404);
    prisma.journalEntry.findUnique.mockResolvedValue({ id: 'je-1', attachmentPath: null });
    expect((await request(app.getHttpServer()).get('/files/cash-transfer/je-1?token=t')).status).toBe(404);
  });

  it('streams branch logo bytes with png content-type on a valid token', async () => {
    prisma.branch.findUnique.mockResolvedValue({
      id: 'b-1',
      printLogoPath: '/uploads/branch-logos/b-1-logo.png',
    });
    const res = await request(app.getHttpServer()).get(
      '/files/branch-logo/b-1?token=good',
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(tokens.verify).toHaveBeenCalledWith('branch-logo', 'b-1', 'good');
    expect(prisma.branch.findUnique).toHaveBeenCalledWith({
      where: { id: 'b-1' },
    });
    expect(storage.read).toHaveBeenCalledWith(
      '/uploads/branch-logos/b-1-logo.png',
    );
  });

  it('404s a branch logo when the branch or print logo path is missing', async () => {
    expect(
      (await request(app.getHttpServer()).get('/files/branch-logo/missing?token=t'))
        .status,
    ).toBe(404);
    prisma.branch.findUnique.mockResolvedValue({ id: 'b-1', printLogoPath: null });
    expect(
      (await request(app.getHttpServer()).get('/files/branch-logo/b-1?token=t'))
        .status,
    ).toBe(404);
  });

  it('404s when the row exists but the bytes are gone from disk', async () => {
    prisma.attendance.findUnique.mockResolvedValue({
      id: 'att-9',
      clockInPhotoUrl: '/uploads/attendance-selfies/selfie-u9-1.jpg',
      clockOutPhotoUrl: null,
    });
    storage.read.mockImplementation(() => {
      throw new Error('ENOENT');
    });
    const res = await request(app.getHttpServer()).get('/files/attendance/att-9:in?token=good');
    expect(res.status).toBe(404);
  });
});
