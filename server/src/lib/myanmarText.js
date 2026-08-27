// နေရာနာမည် (တိုင်း/မြို့နယ်/ရပ်ကွက်) များကို မြန်မာစာဖြင့်သာ ထည့်နိုင်ရန် — server-side စစ်ဆေးချက်
// (client ဘက်ကလည်း myanmarOnly() ဖြင့် ကန့်သတ်ထားသည် — API မှ တိုက်ရိုက်ထည့်သည်ကိုပါ ကာကွယ်ရန်)
export function hasForeignLetters(v) {
  return /[A-Za-z]/u.test(String(v ?? ''));
}
