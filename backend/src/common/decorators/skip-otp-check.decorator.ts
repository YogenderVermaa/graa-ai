import { SetMetadata } from '@nestjs/common';

export const SKIP_OTP_CHECK_KEY = 'skipOtpCheck';
export const SkipOtpCheck = () => SetMetadata(SKIP_OTP_CHECK_KEY, true);
