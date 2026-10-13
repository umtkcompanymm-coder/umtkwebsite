// ============================================================
//  ⬛ iconCssAudit — icon/logo/avatar ပုံ rule များ၏ အရွယ် စည်းမျဉ်း စစ်ချက် (shared · Node-only)
// ------------------------------------------------------------
//  စည်းမျဉ်း — icon/logo/avatar/social selector များအောက်ရှိ `<img>` သည်
//  **fixed `width/height: Npx` မရေးရ** — token (`--ic-*`) `max-*` cap ဖြင့်သာ ကန့်သတ်ရမည်။
//  မဟုတ်လျှင် မူရင်း သေးသော PNG သည် ဆွဲချဲ့ခံရသည် (မှုန်ဝါး)။
//
//  ⚠️ ဤစစ်ချက်ကို **နှစ်နေရာ** မှ ခေါ်သည် — `iconSizeCss.test.js` (အသေးစိတ် guard) နှင့်
//  `uiRegression.test.js` (မြေပုံ zoom · icon အရွယ် · စာသား အကွက်ကျော် သုံးခုလုံး စစ်သည့်
//  စုစည်းမှု)။ စည်းမျဉ်း ပြင်လျှင် ဤဖိုင် တစ်နေရာတည်း ပြင်ရသည် (test ၂ ခု ကွဲမနေရ)။
// ============================================================
import { STYLES, readSource, readStyle, rules, selectorList } from './cssAudit.js';

/** icon/logo/avatar/social စသည့် — ပုံငယ်များ ပြသည့် selector များ */
export const ICONISH = /(ico|icon|logo|avatar|social|share|chat|wa\b|brand|badge|emblem|empty-?state)/i;

/** ပုံ (photo) များအတွက် ချွင်းချက် — icon မဟုတ်၊ အရွယ်ပုံသေ တိုက်ရိုက် ပြရသည် (cover) */
export const PHOTO_EXCEPTIONS = [/^\.compare-table img$/, /^\.gallery-item img$/, /^\.wm-logo/];

/** selector တွင် `<img>` ကို ပစ်မှတ်ထားသည် မရ (ဥပမာ `.x img`, `.x img,`) */
export function targetsImg(selector) {
  return /(^|[\s>+~])img(\.[\w-]+|\[[^\]]+\]|:[\w-]+)*$/.test(String(selector).trim());
}

/**
 * စည်းမျဉ်း ချိုးဖောက်သည့် rule များ — icon-ish `<img>` rule တွင် fixed `width/height: Npx`
 * ရှိပြီး `max-*` cap မရှိခြင်း။
 * @param {{ file: string, css: string }[]} [styles] မပေးလျှင် stylesheet လေးခုလုံး
 * @returns {{ file: string, selector: string, body: string }[]}
 */
export function iconImgCapOffenders(styles) {
  const list = styles || STYLES.map((file) => ({ file, css: readStyle(file) }));
  const out = [];
  for (const { file, css } of list) {
    for (const rule of rules(css)) {
      if (!selectorList(rule.selector).some(targetsImg)) continue;
      if (PHOTO_EXCEPTIONS.some((re) => re.test(rule.selector.trim()))) continue;
      if (!ICONISH.test(rule.selector)) continue;
      const fixed = /(?:^|;)\s*(width|height)\s*:\s*[0-9.]+px/i.test(rule.body);
      const capped = /(?:^|;)\s*max-(width|height)\s*:/i.test(rule.body);
      if (fixed && !capped) out.push({ file, selector: rule.selector, body: rule.body });
    }
  }
  return out;
}

/**
 * အသုံးပြုသူ တိုင်ချက်များဖြင့် ပြင်ခဲ့ပြီး **token cap** ရှိရမည့် selector များ
 * (ပြန်ဖျက်လျှင် 96×96 PNG သည် မူရင်းအရွယ်အတိုင်း ပြန် ကြီးမည်)
 * @type {[file: string, selector: string, need: string][]}
 */
export const CAPPED_SELECTORS = [
  ['site.css', '.prop-social-btn img', '--ic-social-btn'],
  ['site.css', '.social-icon-btn img', '--ic-social'],
  ['site.css', '.prop-card .pc-wa img', '--ic-wa'],
  ['site.css', '.share-pop-item img', '--ic-share'],
  ['site.css', '.social-link-ico', '--ic-link'],
  ['site.css', '.site-logo img', '--logo-size'],
  ['admin.css', '.social-field-label .social-ico img', '--ic-admin-social'],
  ['admin.css', '.prop-social-btn img', '--ic-social-btn'],
  ['admin.css', '.user-avatar img', 'max-width'],
  ['base.css', '.chat-btn-img', '--ic-chat'],
  ['base.css', '.agent-avatar img', 'max-width'],
];

/** PNG icon များကို raw `<img>` ဖြင့် မဆွဲရ — `IconImg` (token) ကို သုံးရမည့် ဖိုင်များ */
export const ICON_IMG_COMPONENT_FILES = [
  ['components', 'PropertySocialLinks.jsx'],
  ['components', 'SocialLinks.jsx'],
  ['components', 'ChatButtons.jsx'],
  ['components', 'SocialEditor.jsx'],
  ['components', 'ShareMenu.jsx'],
  ['components', 'PropCard.jsx'],
  ['pages', 'public', 'SitePropertyDetail.jsx'],
];

/**
 * raw `<img>` ဖြင့် PNG icon ဆွဲနေသည့် (သို့) `IconImg` မသုံးသည့် ဖိုင်များ
 * @returns {string[]} `rel/path` စာသား စာရင်း (ဗလာဖြစ်လျှင် ကောင်း)
 */
export function rawIconImgOffenders(files = ICON_IMG_COMPONENT_FILES) {
  const out = [];
  for (const rel of files) {
    const path = `client/src/${rel.join('/')}`;
    const src = readSource(path);
    if (!src) {
      out.push(`${path} (ဖိုင် မရှိတော့ပါ)`);
      continue;
    }
    if (/<img[^>]*\/icons\//.test(src) || /<img[^>]*\{\s*it\.img/.test(src) || /<img[^>]*\{\s*x\.img/.test(src)) {
      out.push(`${path} (raw <img> PNG)`);
    }
    if (!/IconImg/.test(src)) out.push(`${path} (IconImg import မရှိ)`);
  }
  return out;
}
