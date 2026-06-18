import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

// SpoolSync brand seed — a filament-y teal/cyan.
const BRAND = {
  primary: '#0E7C86',
  primaryDark: '#4FD1C5',
  secondary: '#F2A03D',
};

export const lightTheme: MD3Theme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: BRAND.primary,
    secondary: BRAND.secondary,
  },
};

export const darkTheme: MD3Theme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: BRAND.primaryDark,
    secondary: BRAND.secondary,
  },
};

/** Pick the Paper theme for a given color scheme. */
export function getTheme(scheme: 'light' | 'dark' | null | undefined): MD3Theme {
  return scheme === 'dark' ? darkTheme : lightTheme;
}
