// ============================================================
//  🧩 properties router — **နေရာ ပြောင်းပြီး (R9 · 2026-12-01)**
// ------------------------------------------------------------
//  ကုဒ် အားလုံးကို `routes/properties/` သို့ ခွဲထုတ်ပြီး — ဤဖိုင်သည်
//  **လမ်းဟောင်း မ ကျိုးရန်** (index.js · agent.js · socialImport.js က
//  `./properties.js` မှ named import များ ယူနေသည်) re-export သာ လုပ်သည်။
//  ပြင်ဆင်ရန် နေရာ — `routes/properties/{index,list,importExport,crud,shared,reports}.js`
// ============================================================
export { default } from './properties/index.js';
export * from './properties/shared.js';
