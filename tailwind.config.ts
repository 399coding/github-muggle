import type { Config } from 'tailwindcss';

export default {
  content: [
    './popup.html',
    './hub.html',
    './src/**/*.{ts,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          '"Noto Sans JP"',
          '"Noto Sans KR"',
          'sans-serif',
        ],
      },
      colors: {
        muggle: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
        },
      },
      boxShadow: {
        card: '0 8px 30px rgba(15, 23, 42, 0.08)',
        glow: '0 8px 25px rgba(99, 102, 241, 0.28)',
      },
    },
  },
  plugins: [],
} satisfies Config;
