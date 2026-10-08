// ============================================================
//  🖼 Lightbox — photo/ဗီဒီယို preview
//
//  Property Details စာမျက်နှာတွင် ဓာတ်ပုံကို ကလစ်လိုက်သည့်အခါ Lightbox ပွင့်သည်။
//  ရှေးက stage ထဲက `<ImgFallback src={url} />` နှင့် `<video src={url} />` သည်
//  **မရှိသော variable** `url` ကို ရည်ညွှန်းထားသဖြင့် photo ကလစ်တိုင်း
//  `ReferenceError: url is not defined` ဖြင့် ErrorBoundary ရောက်သွားသည်
//  (ရှိရမည့် တန်ဖိုး — `fileUrl(item)`)။
//
//  ဤ test က component ကို တကယ် render လုပ်၍ ထို ပြဿနာ ပြန်မပေါ်စေရန် ကာသည်။
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import Lightbox from './Lightbox.jsx';

const PHOTO = { id: 11, kind: 'photo', filename: 'a-1.jpg', original_name: 'a-1.jpg' };
const PHOTO_WITH_URL = { id: 12, kind: 'photo', url: '/uploads/photo/custom-2.jpg', filename: 'custom-2.jpg', original_name: 'custom-2.jpg' };
const VIDEO = { id: 13, kind: 'video', filename: 'v-1.mp4', original_name: 'v-1.mp4' };

const renderLb = (items, index = 0) =>
  render(<Lightbox items={items} index={index} onClose={vi.fn()} />);

describe('Lightbox — ဓာတ်ပုံ/ဗီဒီယို ကြည့်ရန်', () => {
  it('photo item ဖြင့် ပြဿနာမတက် ပွင့်သည် + src သည် uploads လမ်းကြောင်း ဖြစ်သည်', () => {
    const { container } = renderLb([PHOTO]);
    const backdrop = container.querySelector('.lb-backdrop');
    expect(backdrop).toBeTruthy();
    const img = backdrop.querySelector('.lb-stage img');
    expect(img, 'stage ထဲ photo ပေါ်ရမည်').toBeTruthy();
    expect(img.getAttribute('src')).toBe('/uploads/photo/a-1.jpg');
  });

  it('item.url ရှိလျှင် ၎င်းကို ဦးစားပေး သုံးသည်', () => {
    const { container } = renderLb([PHOTO_WITH_URL]);
    expect(container.querySelector('.lb-stage img').getAttribute('src')).toBe('/uploads/photo/custom-2.jpg');
  });

  it('video item ဖြင့် ပွင့်သည် + video src မှန်သည်', () => {
    const { container } = renderLb([VIDEO]);
    const v = container.querySelector('.lb-stage video.lb-video');
    expect(v, 'stage ထဲ ဗီဒီယို ပေါ်ရမည်').toBeTruthy();
    expect(v.getAttribute('src')).toBe('/uploads/video/v-1.mp4');
  });

  it('item များစွာ ရှိလျှင် အရေအတွက် + thumbnail များ ပေါ်သည်', () => {
    const { container } = renderLb([PHOTO, VIDEO]);
    expect(container.querySelector('.lb-count').textContent.replace(/\s+/g, ' ')).toBe('1 / 2');
    expect(container.querySelectorAll('.lb-thumb').length).toBe(2);
  });
});
