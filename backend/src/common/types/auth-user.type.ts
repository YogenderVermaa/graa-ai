export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  language: string;
  primaryLanguage: string | null;
  otpVerified: boolean;
}

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  language: string;
  primaryLanguage: string | null;
  otpVerified: boolean;
}
