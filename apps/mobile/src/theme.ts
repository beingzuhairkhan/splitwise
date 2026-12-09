export const colors = {
  primary: '#0F766E',
  primaryDark: '#115E59',
  primaryTint: '#E6F4F1',
  secondary: '#F59E0B',
  secondaryTint: '#FFFBEB',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  text: '#0F172A',
  muted: '#64748B',
  success: '#16A34A',
  error: '#DC2626',
  border: '#E2E8F0',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { card: 20, button: 14, input: 12, chip: 24 } as const;
export const typography = {
  family: 'Inter, system-ui, sans-serif',
  heading: 28,
  subheading: 16,
  body: 15,
  caption: 12,
} as const;
