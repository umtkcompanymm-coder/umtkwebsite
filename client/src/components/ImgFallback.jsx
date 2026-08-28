import { useEffect, useState } from 'react';

/**
 * Property image with automatic fallback:
 *  - no src            → shows the 🏠 icon
 *  - src fails to load (deleted file / 404) → shows the 🏠 icon
 * so a missing photo never renders a broken-image glyph.
 */
export default function ImgFallback({ src, alt = '', className = '', fallbackClass = '', fallback = '🏠', imgStyle, fallbackStyle, onLoad }) {
  const [failed, setFailed] = useState(false);
  // src ပြောင်းလဲလျှင် failed state ကို ပြန်လည်သတ်မှတ်ပါ (photo ပြန်ပြင်လိုက်လျှင် icon မှာ မကပ်နေစေရန်)
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div
        className={fallbackClass}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', ...(fallbackStyle || {}) }}
      >
        {fallback}
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} style={imgStyle} loading="lazy" decoding="async" onError={() => setFailed(true)} onLoad={onLoad} />;
}
