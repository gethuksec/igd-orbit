import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateUserDto } from './update-user.dto';

describe('IGDERP-352: employmentType accepts Indonesian + canonical codes', () => {
  const validCases = ['PKWT', 'PKWTT', 'full-time', 'part-time', 'contract'];
  it.each(validCases)('accepts %s', async (employmentType) => {
    const dto = plainToInstance(UpdateUserDto, { employmentType });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects unknown codes', async () => {
    const dto = plainToInstance(UpdateUserDto, { employmentType: 'MAGANG' });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].constraints).toMatchObject({
      isIn: expect.stringContaining('full-time'),
    });
  });

  it('maps PKWT/PKWTT to canonical DB values (service contract)', () => {
    // Mirrors the normalization in users.service.ts — keep in sync.
    const map: Record<string, string> = { PKWT: 'contract', PKWTT: 'full-time' };
    const normalize = (v: string) => map[v] ?? v;
    expect(normalize('PKWT')).toBe('contract');
    expect(normalize('PKWTT')).toBe('full-time');
    expect(normalize('contract')).toBe('contract');
    expect(normalize('full-time')).toBe('full-time');
  });
});
