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
import { serviceRegistry } from '@/src/services/serviceRegistry';
import { AuthScreen } from '@/src/features/auth/AuthScreen';
import { FinderWorkspace } from '@/src/features/finder/FinderWorkspace';
import { WindowControls } from '@/components/common/WindowControls';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const session = useAuthSession();
  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => serviceRegistry.subscribeConfig(() => forceUpdate()), []);

  const requiresLogin = authService.isLoginRequired();

  React.useEffect(() => {
    authService.syncRegistry();
    if (!requiresLogin || !session) return;
    authService.verify().catch((error: { status?: number }) => {
      if (error?.status === 401) authService.logout();
    });
  }, [session, requiresLogin]);

  return (
    <TooltipProvider>
      <WindowControls />
      {!requiresLogin || session ? (
        <FinderWorkspace theme={theme} onToggleTheme={toggleTheme} />
      ) : (
        <AuthScreen theme={theme} onToggleTheme={toggleTheme} />
      )}
      <Toaster theme={theme} position="bottom-right" />
    </TooltipProvider>
  );
}
