export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const raw = process.env.ADMIN_EMAILS || '';
  if (!raw.trim()) return false;
  const normalized = email.toLowerCase().trim();
  return raw
    .split(',')
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean)
    .includes(normalized);
}

export function resolveUserRole(role?: string | null, email?: string | null): 'USER' | 'ADMIN' {
  if (role === 'ADMIN' || isAdminEmail(email)) return 'ADMIN';
  return 'USER';
}
