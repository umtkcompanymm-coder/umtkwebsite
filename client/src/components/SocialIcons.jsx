// Social platform icons — inline SVG (CDN မလို — အက်ပ်ထဲမှာကို ပါ)။
// PNG ရှိပြီးသား platform များ (whatsapp/viber/telegram/facebook/tiktok/youtube) အတွက်
// public/icons/ ကို သုံးပြီး — ဤနေရာတွင် PNG မရှိသော Instagram / LinkedIn / X (Twitter) များသာ။

// Instagram — brand gradient (camera outline)
export function InstagramIcon({ size = 24 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="ig-grad-s" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f09433" />
          <stop offset="40%" stopColor="#e6683c" />
          <stop offset="60%" stopColor="#dc2743" />
          <stop offset="100%" stopColor="#cc2366" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="url(#ig-grad-s)" />
      <circle cx="12" cy="12" r="4.4" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="17.4" cy="6.6" r="1.35" fill="#fff" />
    </svg>
  );
}

// LinkedIn — brand အပြာ (in glyph)
export function LinkedInIcon({ size = 24 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="5.2" fill="#0A66C2" />
      <path fill="#fff" d="M6.6 8.9v7.4H4.3V8.9h2.3zM5.45 7.85c-.78 0-1.4-.62-1.4-1.42 0-.8.62-1.43 1.4-1.43.78 0 1.4.63 1.4 1.43 0 .8-.62 1.42-1.4 1.42zM19.6 12.6v3.7h-2.3v-3.62c0-.9-.33-1.53-1.15-1.53-.63 0-1 .42-1.16.83-.06.15-.08.35-.08.56v3.76h-2.3c.03-6.15 0-6.78 0-6.78h2.3v.96c.3-.47 1.05-1.14 2.05-1.14 1.5 0 2.64.98 2.64 3.26z" />
    </svg>
  );
}

// X (Twitter) — အမည်း (X logo)
export function XIcon({ size = 24 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="5.5" fill="#000" />
      <path fill="#fff" d="M17.2 5.6h2.1l-4.7 5.3 5.5 7.5h-4.3l-3.4-4.5-3.9 4.5H6.4l5-5.7-5.3-7.1h4.4l3.1 4.1 3.6-4.1zM16.3 17.4h1.2L9.5 6.9H8.2l8.1 10.5z" />
    </svg>
  );
}
