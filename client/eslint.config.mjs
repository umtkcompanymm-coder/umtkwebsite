// ============================================================
//  R12 — ESLint (flat config) — client ဘက် (React + JSX)
// ------------------------------------------------------------
//  ဘာကြောင့် — client ကုဒ် ၃၀၀+ ဖိုင် (JSX) ကို စက် စစ်ဆေးမှု မ ရှိခဲ့သဖြင့်
//  မသုံးတော့သော import · မရှိသော variable · duplicate key များ ကျန်နေခဲ့သည်။
//  ဤ config ကို ထည့်ပြီး ပထမဆုံး run တွင် **တကယ့် bug ၄ ခု** မိသည် —
//  `MapDrawer` (module scope တွင် `editingRef` ကို ခေါ် ⇒ ReferenceError) ·
//  `BrandTab` (`toast` မ import) · `LangContext` (duplicate key) နှင့်
//  `react-hooks/exhaustive-deps` disable များ (plugin မ တပ်ထား)။
//
//  ⚠️ **baseline မူဝါဒ** — ရှိပြီးသား ကုဒ်တွင် သတိပေးချက် အများအပြား ရှိသဖြင့်
//  `npm run lint:gate` က `--max-warnings <baseline>` ဖြင့် **အသစ် တိုးလာခြင်းကိုသာ**
//  ပိတ်သည် (ratchet)။ ကုဒ် ရှင်းလင်းပြီးတိုင်း baseline ကိန်းကို လျှော့ပါ။
//  `no-dupe-keys` · `no-unreachable` ကဲ့သို့ ရိုးရှင်းသော အမှား နှင့်
//  `react-hooks/rules-of-hooks` က error ဖြစ်သည် (ချိုးဖောက်လျှင် ကျမည်)။
//
//  သုံးပုံ — `cd client && npm run lint` · `npm run lint:gate`
// ============================================================
import reactHooks from 'eslint-plugin-react-hooks';

const browserGlobals = {
  window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly',
  localStorage: 'readonly', sessionStorage: 'readonly', fetch: 'readonly', console: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', IntersectionObserver: 'readonly',
  ResizeObserver: 'readonly', MutationObserver: 'readonly', Image: 'readonly', File: 'readonly',
  FileReader: 'readonly', Blob: 'readonly', FormData: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
  alert: 'readonly', confirm: 'readonly', prompt: 'readonly', history: 'readonly', getComputedStyle: 'readonly',
  CustomEvent: 'readonly', Event: 'readonly', KeyboardEvent: 'readonly', MouseEvent: 'readonly',
  performance: 'readonly', matchMedia: 'readonly', caches: 'readonly', serviceWorker: 'readonly',
  structuredClone: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', AbortController: 'readonly',
  Notification: 'readonly', Audio: 'readonly', HTMLElement: 'readonly', Node: 'readonly', Element: 'readonly',
  XMLHttpRequest: 'readonly', HTMLCanvasElement: 'readonly', HTMLInputElement: 'readonly',
  HTMLSelectElement: 'readonly', BroadcastChannel: 'readonly', process: 'readonly', L: 'readonly',
};

// Vitest — `vitest.config` တွင် globals: true ဖြစ်သဖြင့် test ဖိုင်များတွင် import မ လိုဘဲ သုံးသည်
const testGlobals = {
  test: 'readonly', it: 'readonly', describe: 'readonly', expect: 'readonly', vi: 'readonly',
  suite: 'readonly', beforeAll: 'readonly', afterAll: 'readonly', beforeEach: 'readonly', afterEach: 'readonly',
};

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'public/**', 'coverage/**'],
  },
  {
    files: ['**/*.js', '**/*.jsx'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...browserGlobals, ...testGlobals },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-func-assign': 'error',
      'no-obj-calls': 'error',
      'no-unsafe-negation': 'error',
      'no-cond-assign': ['error', 'except-parens'],
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-undef': 'warn',
      'no-var': 'warn',
      'prefer-const': 'warn',
      'no-self-assign': 'warn',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      eqeqeq: ['warn', 'smart'],
    },
  },
];
