import { PartialType } from '@nestjs/mapped-types';
import { CreatePaymentMethodDto } from './create-payment-method.dto';

/**
 * Update Payment Method DTO (IGDERP-388)
 * All fields from CreatePaymentMethodDto are optional.
 * System rows (cash) reject every update in the service.
 */
export class UpdatePaymentMethodDto extends PartialType(
  CreatePaymentMethodDto,
) {}
