import { resolveUserRole } from '../../common/constants/admin.util';

export class ProfileView {
  static detail(
    user: {
      name: string;
      email: string;
      image: string | null;
      learningStyle: string | null;
      language: string;
      primaryLanguage: string | null;
      aiProvider: string | null;
      aiKeyHint: string | null;
      aiKeySkipped: boolean;
      aiApiKeyEnc: string | null;
      role: string;
      createdAt: Date;
      _count: { goals: number };
    },
    completedDays: number,
  ) {
    const { aiApiKeyEnc, ...safeUser } = user;
    return {
      ...safeUser,
      hasAiKey: Boolean(aiApiKeyEnc),
      role: resolveUserRole(user.role, user.email),
      completedDays,
    };
  }

  static aiKeyStatus(meta: {
    aiProvider: string | null;
    aiKeyHint: string | null;
    aiKeySkipped: boolean;
    aiApiKeyEnc?: string | null;
  }) {
    return {
      hasKey: Boolean(meta.aiApiKeyEnc || meta.aiKeyHint),
      provider: meta.aiProvider,
      maskedKey: meta.aiKeyHint,
      skipped: Boolean(meta.aiKeySkipped),
    };
  }
}
