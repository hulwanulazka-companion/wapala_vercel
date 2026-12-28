export function recoveryDestination(user: { email: string; recoveryEmail: string | null }) {
  return user.recoveryEmail ?? user.email;
}
