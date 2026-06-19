import { MD3DarkTheme, MD3LightTheme, useTheme, type MD3Theme } from 'react-native-paper';

// SpoolSync brand palette — mirrors the web (Vuetify) theme in frontend/src/main.js,
// which is dark-first with a soft-blue primary and pastel status colors.
//
// Those pastels read well on dark surfaces but fail contrast as text/icons on a
// light background. So each accent is theme-aware: the web pastel in dark mode,
// and a stronger/darker variant in light mode. `danger` maps onto MD3 `error`.

/** Extra semantic color roles the web exposes that MD3 has no native slot for. */
export interface StatusColors {
  success: string;
  onSuccess: string;
  successContainer: string;
  onSuccessContainer: string;
  warning: string;
  onWarning: string;
  warningContainer: string;
  onWarningContainer: string;
  info: string;
  onInfo: string;
  infoContainer: string;
  onInfoContainer: string;
}

/** Paper theme widened with our extra status roles. */
export type AppTheme = MD3Theme & { colors: MD3Theme['colors'] & StatusColors };

const STATUS_LIGHT: StatusColors = {
  success: '#2E9E4F',
  onSuccess: '#FFFFFF',
  successContainer: '#D5EFD9',
  onSuccessContainer: '#0E3D1B',
  warning: '#B8860B',
  onWarning: '#FFFFFF',
  warningContainer: '#FBE7C2',
  onWarningContainer: '#4A3500',
  info: '#2E86C1',
  onInfo: '#FFFFFF',
  infoContainer: '#D4EAF6',
  onInfoContainer: '#063850',
};

const STATUS_DARK: StatusColors = {
  success: '#8DCD8D',
  onSuccess: '#0E2A0E',
  successContainer: '#243F22',
  onSuccessContainer: '#A8D9A8',
  warning: '#FFC04C',
  onWarning: '#2E2207',
  warningContainer: '#4A3911',
  onWarningContainer: '#FFDA8E',
  info: '#8CD3E8',
  onInfo: '#07262E',
  infoContainer: '#123A44',
  onInfoContainer: '#ADDEEC',
};

export const lightTheme: AppTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    // Darker blue so it reads as both a fill and as text/icons on white.
    primary: '#2F6BE0',
    onPrimary: '#FFFFFF',
    primaryContainer: '#DCE6FF',
    onPrimaryContainer: '#0A1A33',
    secondary: '#515151',
    onSecondary: '#FFFFFF',
    secondaryContainer: '#E4E4E4',
    onSecondaryContainer: '#1B1B1B',
    // Darker red (MD3-style) for legible error text/icons on light surfaces.
    error: '#C0392B',
    onError: '#FFFFFF',
    errorContainer: '#FBDED9',
    onErrorContainer: '#410E0B',
    ...STATUS_LIGHT,
  },
};

export const darkTheme: AppTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    // The web's soft blue — reads well on dark surfaces; dark text on the fill.
    primary: '#6699FF',
    onPrimary: '#0A1A33',
    primaryContainer: '#243650',
    onPrimaryContainer: '#D9E4FF',
    secondary: '#9A9A9A',
    onSecondary: '#1B1B1B',
    secondaryContainer: '#3A3A3A',
    onSecondaryContainer: '#E4E4E4',
    error: '#E48683',
    onError: '#3A0E0D',
    errorContainer: '#5C2A29',
    onErrorContainer: '#F8DAD9',
    ...STATUS_DARK,
  },
};

/** Pick the Paper theme for a given color scheme. */
export function getTheme(scheme: 'light' | 'dark' | null | undefined): AppTheme {
  return scheme === 'dark' ? darkTheme : lightTheme;
}

/** Typed `useTheme` that includes our extra status roles. */
export const useAppTheme = () => useTheme<AppTheme>();
