/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { useTheme } from '@/src/hooks/useTheme';
import { useAuthSession } from '@/src/hooks/useAuthSession';
import { authService } from '@/src/services/authService';
import { AuthScreen } from '@/src/features/auth/AuthScreen';
import { FinderWorkspace } from '@/src/features/finder/FinderWorkspace';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const session = useAuthSession();

  React.useEffect(() => {
    if (!session) return;
    authService.syncRegistry();
    authService.verify().catch((error: { status?: number }) => {
      if (error?.status === 401) authService.logout();
    });
  }, [session]);

  return (
    <TooltipProvider>
      {session ? (
        <FinderWorkspace theme={theme} onToggleTheme={toggleTheme} />
      ) : (
        <AuthScreen theme={theme} onToggleTheme={toggleTheme} />
      )}
      <Toaster theme={theme} position="bottom-right" />
    </TooltipProvider>
  );
}
