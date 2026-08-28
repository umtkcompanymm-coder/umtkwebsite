import { useEffect, useState } from 'react';

// Text input များအတွက် IME-safe pattern — စာရိုက်နေစဉ် filter/URL မပြောင်းဘဲ draft ကို အရင်သုံးသည်။
// ရိုက်ပြီး ခေတ္တရပ်သည်နှင့် (500ms) filter/URL ကို commit လုပ်သည် — မြန်မာစာ (composition)
// ရိုက်နေစဉ် re-render မဖြစ်လို့ "လ" တစ်လုံးတည်းရိုက်ပြီး ပြတ်သွားတာမျိုး မဖြစ်တော့ပါ။
// ပြင်ပ value ပြောင်းလျှင် (shared link / tab ပြောင်း / reset) draft ကို ပြန်ချိန်သည်။
export default function useDraftCommit(value, commit) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  useEffect(() => {
    if (draft === value) return undefined;
    const t = setTimeout(() => commit(draft), 500);
    return () => clearTimeout(t);
  }, [draft, value]);
  return [draft, setDraft];
}
