import {useColorScheme} from 'react-native';

export interface Theme {
  dark: boolean;
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  onPrimary: string;
  danger: string;
  onDanger: string;
  success: string;
  warning: string;
  info: string;
  /** Call screen (always dark, it sits on top of video). */
  overlay: string;
  onOverlay: string;
}

export const lightTheme: Theme = {
  dark: false,
  background: '#F4F6FA',
  surface: '#FFFFFF',
  surfaceAlt: '#E8ECF4',
  text: '#10151F',
  textMuted: '#4A5568',
  border: '#CBD2E0',
  primary: '#1D4ED8',
  onPrimary: '#FFFFFF',
  danger: '#B91C1C',
  onDanger: '#FFFFFF',
  success: '#15803D',
  warning: '#B45309',
  info: '#1D4ED8',
  overlay: 'rgba(16,21,31,0.72)',
  onOverlay: '#FFFFFF',
};

export const darkTheme: Theme = {
  dark: true,
  background: '#0B0F17',
  surface: '#151B27',
  surfaceAlt: '#1F2737',
  text: '#F1F5F9',
  textMuted: '#A3AEC2',
  border: '#2B3548',
  primary: '#6B93FF',
  onPrimary: '#0B0F17',
  danger: '#EF4444',
  onDanger: '#FFFFFF',
  success: '#4ADE80',
  warning: '#FBBF24',
  info: '#6B93FF',
  overlay: 'rgba(0,0,0,0.65)',
  onOverlay: '#FFFFFF',
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? darkTheme : lightTheme;
}

export const spacing = {xs: 4, sm: 8, md: 16, lg: 24, xl: 32};
export const radius = {sm: 8, md: 12, lg: 20, pill: 999};
