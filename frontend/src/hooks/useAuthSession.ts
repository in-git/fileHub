import * as React from 'react';
import { authService, type AuthSession } from '@/src/services/authService';

export function useAuthSession(): AuthSession | null {
  const [session, setSession] = React.useState<AuthSession | null>(() => authService.getSession());

  React.useEffect(() => {
    return authService.subscribe(() => setSession(authService.getSession()));
  }, []);

  return session;
}
