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
      role: string;
      createdAt: Date;
      _count: { goals: number };
    },
    completedDays: number,
  ) {
    return {
      ...user,
      role: resolveUserRole(user.role, user.email),
      completedDays,
    };
  }
}
