// ============================================================
//  R12 — ESLint (flat config) — server ဘက်
// ------------------------------------------------------------
//  ဘာကြောင့် — ကုဒ် ၈၄+ ဖိုင်ကို လူက ဖတ်၍ စစ်နေရသဖြင့် typo (variable မ ရှိ / assign မ ရ)
//  ကဲ့သို့ အမှားများသည် test မ ဖမ်းနိုင်သည့် နေရာတွင် ကျန်နေသည်။
//
//  ⚠️ **baseline မူဝါဒ** — ရှိပြီးသား ကုဒ် များတွင် သတိပေးချက် အများအပြား ရှိသဖြင့်
//  ယခု အဆင့်တွင် `warn` အဖြစ် ထားပြီး `npm run lint:gate` က `--max-warnings <baseline>`
//  ဖြင့် **အသစ် တိုးလာခြင်းကိုသာ** ပိတ်သည် (ratchet)။ ကုဒ် ရှင်းလင်းပြီးတိုင်း
//  `lint:baseline` ကိန်းကို လျှော့ပါ — ထိုအခါ ပိုတင်းကျပ်လာမည်။
//  ရိုးရှင်းသော အမှား (`no-dupe-keys` · `no-unreachable` · `no-const-assign`) က error ဖြစ်သည်။
//
//  သုံးပုံ — `cd server && npm run lint` (အခြေအနေ ကြည့်) · `npm run lint:gate` (CI gate)
// ============================================================
const nodeGlobals = {
  process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly',
  URLSearchParams: 'readonly', fetch: 'readonly', AbortSignal: 'readonly', AbortController: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  setImmediate: 'readonly', clearImmediate: 'readonly', queueMicrotask: 'readonly', structuredClone: 'readonly',
  TextEncoder: 'readonly', TextDecoder: 'readonly', performance: 'readonly', global: 'readonly',
  Blob: 'readonly', FormData: 'readonly', Headers: 'readonly', Request: 'readonly', Response: 'readonly',
  // ⚠️ ဤ အမည်များသည် server ကုဒ် ထဲတွင် **browser အတွက် ထုတ်ပေးသော `<script>` template**
  // string များ (SSR shell · PDF HTML · service worker) တွင် ပါသည် — runtime တွင် server က
  // မ ခေါ်ပါ (ထို string ကို browser က ဖတ်သည်)။ ထို့ကြောင့် no-undef အတွက် သိထားရုံသာ။
  document: 'readonly', window: 'readonly', location: 'readonly', navigator: 'readonly',
  caches: 'readonly', getComputedStyle: 'readonly', Element: 'readonly', MutationObserver: 'readonly',
};

export default [
  {
    ignores: ['node_modules/**', 'uploads/**', 'backups/**', 'dist/**', 'tmp/**', 'test/fixtures/**'],
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: nodeGlobals,
    },
    rules: {
      // ရိုးရှင်းသော အမှား — error
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-func-assign': 'error',
      'no-obj-calls': 'error',
      'no-unsafe-negation': 'error',
      'no-cond-assign': ['error', 'except-parens'],
      // baseline — warn (ratchet ဖြင့် တဖြည်းဖြည်း ရှင်း)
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
