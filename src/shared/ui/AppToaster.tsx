import { Toaster } from 'sonner';
import { useTheme } from '../theme/ThemeContext';

export function AppToaster() {
  const { resolvedTheme } = useTheme();

  return (
    <Toaster
      theme={resolvedTheme}
      position="bottom-right"
      richColors
      closeButton
      visibleToasts={4}
      toastOptions={{
        style: {
          fontFamily: 'var(--font-sans)',
          borderRadius: '4px',
        },
      }}
    />
  );
}
