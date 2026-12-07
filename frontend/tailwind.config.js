/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          50: '#fef2f2',
          100: '#fee2e2',
          200: '#fecaca',
          300: '#fca5a5',
          400: '#f87171',
          500: '#ef4444',
          600: '#dc2626', // Flag red - PRIMARY
          700: '#b91c1c',
          800: '#991b1b',
          900: '#7f1d1d',
          950: '#450a0a',
          DEFAULT: '#dc2626',
          foreground: '#ffffff',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // Indonesian Red (Merah)
        'indonesia-red': {
          50: '#fef2f2',
          100: '#fee2e2',
          200: '#fecaca',
          300: '#fca5a5',
          400: '#f87171',
          500: '#ef4444',
          600: '#dc2626', // Flag red - PRIMARY
          700: '#b91c1c',
          800: '#991b1b',
          900: '#7f1d1d',
          950: '#450a0a',
        },
        // Pure White
        'indonesia-white': {
          DEFAULT: '#FFFFFF',
          soft: '#FAFAFA',
        },
        // Supporting colors (Garuda inspired)
        'garuda-gold': {
          500: '#FFD700',
          600: '#FFC700',
          700: '#FFB700',
        },
        // Neutral colors
        'neutral-gray': {
          50: '#f9fafb',
          100: '#f3f4f6',
          200: '#e5e7eb',
          300: '#d1d5db',
          400: '#9ca3af',
          500: '#6b7280',
          600: '#4b5563',
          700: '#374151',
          800: '#1f2937',
          900: '#111827',
        },
        // Status colors (Indonesian inspired)
        success: {
          500: '#10b981',
          600: '#059669',
        },
        warning: {
          500: '#f59e0b',
          600: '#d97706',
        },
        danger: {
          500: '#ef4444',
          600: '#dc2626',
        },
        info: {
          500: '#3b82f6',
          600: '#2563eb',
        },
        // IGDERP-373: Stitch Enterprise Red ESS tokens (employee PWA /m only).
        // Scoped `ess-*` utilities so desktop surfaces never shift.
        ess: {
          primary: '#A40509',
          onPrimary: '#FFFFFF',
          container: '#C82820',
          canvas: '#F9F6F6',
          card: '#FFFFFF',
          ink: '#271815',
          sub: '#5B403C',
          line: '#E4D5D3',
          success: '#15803D',
          successBg: '#DCFCE7',
          warning: '#B45309',
          warningBg: '#FEF3C7',
          error: '#BA1A1A',
          errorBg: '#FFDAD6',
        },
      },
      fontFamily: {
        // IGDERP-373: Stitch ESS typefaces (loaded in index.html, used in /m only).
        'ess-display': ['"Afacad Flux"', 'system-ui', 'sans-serif'],
        'ess-body': ['"Instrument Sans"', 'system-ui', 'sans-serif'],
        'ess-mono': ['"Source Code Pro"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

