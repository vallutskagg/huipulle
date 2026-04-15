import { useAppTheme } from '@/components/app-theme-provider';

export function useColorScheme() {
  const { resolved } = useAppTheme();
  return resolved;
}
