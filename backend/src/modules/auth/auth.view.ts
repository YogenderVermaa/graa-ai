import type { AuthUser } from '../../common/types/auth-user.type';

export class AuthView {
  static user(user: AuthUser) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      language: user.language,
      primaryLanguage: user.primaryLanguage,
      otpVerified: user.otpVerified,
    };
  }

  static registered(user: { id: string; email: string; name: string }) {
    return { id: user.id, email: user.email, name: user.name };
  }

  static authTokenResponse(accessToken: string, user: AuthUser) {
    return {
      accessToken,
      tokenType: 'Bearer',
      user: AuthView.user(user),
    };
  }

  static otpSent(email: string, expiresAt: Date, attemptsRemaining: number) {
    return {
      sent: true,
      email,
      expiresAt: expiresAt.toISOString(),
      attemptsRemaining,
    };
  }

  static otpVerified(accessToken: string, user: AuthUser, proof: string | null) {
    return {
      verified: true,
      proof,
      accessToken,
      user: AuthView.user(user),
    };
  }
}
