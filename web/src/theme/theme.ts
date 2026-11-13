import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core';

/** The approved green, #1F5A3D, at shade 6 (filled), with #184A31 for hover. */
const brand: MantineColorsTuple = [
  '#eef2ea',
  '#e3eadf',
  '#c9dac7',
  '#9db89f',
  '#6f9076',
  '#3f7559',
  '#1f5a3d',
  '#184a31',
  '#143d29',
  '#0e2c1d',
];

export const theme = createTheme({
  primaryColor: 'brand',
  primaryShade: 6,
  // Screens built before the redesign ask for "teal" for success and confirm: give them the brand green.
  colors: { brand, teal: brand },
  fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  headings: { fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", fontWeight: '800' },
  defaultRadius: 'md',
  radius: { xs: '6px', sm: '9px', md: '12px', lg: '14px', xl: '20px' },
  black: '#1e2320',
  // Mantine's own ring is already a 2px primary outline with a 2px offset, as in the design.
  focusRing: 'auto',
  components: {
    Button: { defaultProps: { radius: 'md' }, styles: { label: { fontWeight: 700 } } },
    Paper: { defaultProps: { radius: 'lg' } },
    Modal: { defaultProps: { radius: 22, overlayProps: { backgroundOpacity: 0.38, color: '#1e2320' } } },
    Drawer: { defaultProps: { overlayProps: { backgroundOpacity: 0.32, color: '#1e2320' } } },
    Notification: { defaultProps: { radius: 'lg' } },
  },
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-body': '#f8f6f0',
    '--mantine-color-text': '#1e2320',
    '--mantine-color-dimmed': '#4d554f',
    '--mantine-color-default-border': '#e8e4da',
    '--mantine-color-default-hover': '#f3f1ea',
  },
  dark: {},
});
