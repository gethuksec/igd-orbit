import { IsEmail, IsNotEmpty } from 'class-validator';

/**
 * First-login status DTO (email-first login step 1).
 * Only the email is needed to check whether the account
 * still has to set its own password.
 */
export class FirstLoginStatusDto {
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @IsNotEmpty({ message: 'Email is required' })
  email!: string;
}
