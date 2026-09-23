// 📄 ဖိုင် အရွယ်အစား မူဝါဒ (server/src/middleware/upload.js နှင့် ကိုက်ညီရမည်) —
// · document 100MB အထက် (100–200MB) — Internal ဝန်ထမ်း (admin/manager/staff) သာ ·
//   client က confirm dialog ဖြင့် အတည်ပြုပြီးမှ တင်သည် · အခြား role (agent/customer/viewer) — client ဘက်မှ အရင်ပိတ်
// · Portal (agent) နှင့် Customer အကောင့် — 100MB အတွင်းသာ (server ကလည် ပယ်သည်)
// · အခြား kind (photo/video) — server cap အတိုင်း (photo 15MB · video 200MB) — ဒီ helper က မထိ
export const DOC_SOFT_LIMIT_BYTES = 100 * 1024 * 1024; // 100MB — အထက်ရောက်လျှင် confirm မေး
// 📄 100MB အထက် စာရွက် တင်ခွင့်ရှိသူ — Internal ဝန်ထမ်း (admin/manager/staff) သာ
// (server/src/middleware/upload.js ၏ DOC_APPROVER_ROLES နှင့် တူညီရမည်)
export const DOC_APPROVER_ROLES = ['admin', 'manager', 'staff'];
const MB = 1024 * 1024;

const fmt = (n) => (n % 1 === 0 ? String(n) : n.toFixed(1));

function guessKind(f) {
  const n = (f?.name || '').toLowerCase();
  if (/\.(jpe?g|png|gif|webp|bmp|avif)$/.test(n)) return 'photo';
  if (/\.(mp4|webm|mov|avi|mkv|ogv|ogg|m4v|3gp)$/.test(n)) return 'video';
  return 'document';
}

/** ဖိုင်တစ်ခုက 100MB+ စာရွက် ဟုတ်/မဟုတ် — kind ပေးရင် ထို kind အတိုင်း · မပေးရင် extension မှ ခန့်မှန်း */
function isOversizeDoc(f, kind) {
  const k = kind || guessKind(f);
  return k === 'document' && f.size > DOC_SOFT_LIMIT_BYTES;
}

/**
 * Upload မလုပ်မီ ခေါ်ရမည့် gate —
 * · 100MB+ စာရွက် ပါလျှင် confirm မေး (okText တွင် အကြီးဆုံး ဖိုင် အရွယ်အစား ပြသည်) · ငြင်းလျှင် false
 * · Portal (agent) အကောင့်ဖြင့် 100MB+ စာရွက် ပါလျှင် ခွင့်ပြုချက် မရှိ သတိပေးပြီး false
 * · စာရွက် မပါလျှင် (photo/video သာ) — true (စစ်ဆေးမထိုး)
 * @param {FileList|File[]} files
 * @param {object} ctx
 * @param {(opts: object) => Promise<boolean>} ctx.confirm  useConfirm() ၏ confirm
 * @param {(msg: string, type?: string) => void} ctx.toast  useToast() ၏ toast
 * @param {(s: string) => string} [ctx.t]  useLang().t — စာသားများ ဘာသာပြန်ရန်
 * @param {string} [ctx.role]  useAuth().user?.role — 'agent' ဆိုလျှင် Portal အကောင့်
 * @param {string} [ctx.kind]  client ရွေးထားသည့် upload အမျိုးအစား ('photo'|'video'|'document') — single-kind batch အတွက်
 * @returns {Promise<boolean>} true = upload ဆက်လုပ်နိုင်
 */
export async function confirmLargeFiles(files, { confirm, toast, t = (s) => s, role = '', kind = '' } = {}) {
  const arr = Array.from(files || []);
  if (!arr.length) return true;
  const oversize = arr.filter((f) => isOversizeDoc(f, kind));
  if (!oversize.length) return true;

  const biggest = Math.max(...oversize.map((f) => f.size)) / MB;

  if (!DOC_APPROVER_ROLES.includes(role || '')) {
    // Portal (agent) — ရှိပြီးသား စာသား · အခြား (customer/viewer) — Admin/Staff လိုအပ်ကြောင်း
    const msg = role === 'agent'
      ? t('စာရွက်စာတမ်း အရွယ်အစား 100MB ကျော်လွန်နေပါသည် — Portal အကောင့်ဖြင့် 100MB အတွင်းသာ တင်နိုင်ပါသည်')
      : t('ဤအကောင့်ဖြင့် 100MB အထက် စာရွက်စာတမ်း တင်၍ မရပါ — Admin/Staff ထံ ဆက်သွယ်ပါ');
    toast(`${msg} (${t('အကြီးဆုံး')} ${fmt(biggest)}MB)`, 'error');
    return false;
  }

  const ok = await confirm({
    title: t('⚠️ ဖိုင် အရွယ်အစား သတိပေးချက်'),
    message: `${t('စာရွက်စာတမ်း')} ${oversize.length} ${t('ခု သည် 100MB ကျော်လွန်နေပါသည်')} (${t('အကြီးဆုံး')} ${fmt(biggest)}MB)။\n${t('တင်ရန် အချိန် ကြာနိုင်ပြီး server အပေါ် ဝန်ထည့်သည် — ဆက်လုပ်မည်လား?')}`,
    okText: `${t('ဆက်လုပ်မည်')} (${fmt(biggest)}MB)`,
    cancelText: t('မလုပ်တော့ပါ'),
  });
  return !!ok;
}
