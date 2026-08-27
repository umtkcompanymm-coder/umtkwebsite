import { defineConfig } from '@playwright/test';

// ⚡ System Chrome (channel:'chrome') — Playwright ကိုယ်ပိုင် browser ဒေါင်းလုဒ် မလို
// (local: ထည့်သွင်းထားသော Chrome · CI: GitHub Actions ubuntu ပေါ်က preinstalled Chrome)
// Server က :3001 တွင် လည်ပတ်နေရမည် (lh:ci ကဲ့သို့) — မရှိလျှင် spec က ရှင်းလင်းသော error ပြ၍ fail ဖြစ်သည်
export default defineConfig({
  testDir: './tests',
  testMatch: '**/a11y.spec.js',
  timeout: 60_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: process.env.A11Y_URL || 'http://localhost:3001',
    channel: 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
  },
});
