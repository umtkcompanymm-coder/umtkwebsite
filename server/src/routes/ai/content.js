// ⚙️ routes/ai/content.js — ai.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { PURPOSE_LABELS, SCRIPT_TYPES, TONES_MM, TONE_LABELS, TONE_META, TYPE_LABELS, TYPE_META, bestNameMatch, buildSocialTemplates, buildStudioTemplates, geminiEnabled, geminiText, lakh, parseAiQuery, query, rateLimit, requirePerm, sendServerError } from './shared.js';

const router = Router();

router.post('/search', requirePerm('properties.view'), rateLimit({ windowMs: 60 * 1000, max: 30 }), async (req, res) => {
  try {
    const raw = String(req.body.query || '').trim();
    const { q, filters } = parseAiQuery(raw);

    // မြို့နယ်/ဒေသ — locations + properties မှ နာမည်များနှင့် ကိုက်ညီမှု ရှာ
    const [locRows, propRows] = await Promise.all([
      query(`SELECT DISTINCT township, region FROM locations WHERE township <> '' OR region <> ''`),
      query(`SELECT DISTINCT township, region FROM properties WHERE is_active = true`),
    ]);
    const names = new Set();
    for (const r of [...locRows.rows, ...propRows.rows]) {
      if (r.township) names.add(r.township);
      if (r.region) names.add(r.region);
    }
    const best = bestNameMatch(q, names);
    if (best) {
      // township လား region လား ခွဲသိရန်
      const t = locRows.rows.find((r) => r.township === best);
      const rg = propRows.rows.find((r) => r.region === best);
      if (t) filters.township = best;
      else if (rg && !locRows.rows.some((r) => r.township === best)) filters.region = best;
      else filters.township = best;
    }

    // Gemini ရှိလျှင် — ထပ်မံ သန့်စင်ရန် ကြိုးစား (ရလျှင် rule-based ကို အစားထိုး)
    let geminiNote = null;
    if (await geminiEnabled()) {
      const known = [...names].slice(0, 200);
      const parsed = await geminiText(
        `မြန်မာအုပ်စာရင်း မေးခွန်းကို filter JSON အဖြစ် ပြောင်းပါ။ မေးခွန်း: "${raw}"\n` +
        `လူသိများသော မြို့နယ်/ဒေသနာမည်များ: ${JSON.stringify(known)}\n\n` +
        `JSON ပုံစံ (ဤ keys များသာ): {"type":"house|condo|land|farm|shop|office|null","purpose":"sale|rent|null","township":"မြို့နယ်နာမည် သို့မဟုတ် \"\"","region":"ဒေသနာမည် သို့မဟုတ် \"\"","max_price_mmk":number|null,"min_price_mmk":number|null,"bedrooms":number|null}\n` +
        `နားမလည်လျှင် null များသာ ပြန်ပါ။ JSON သက်သက်သာ ပြန်ပါ။`,
        { json: true },
      );
      if (parsed) {
        try {
          const m = parsed.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : parsed);
          if (j && typeof j === 'object') {
            if (j.type && ['house', 'condo', 'land', 'farm', 'shop', 'office'].includes(j.type)) filters.type = j.type;
            if (j.purpose && ['sale', 'rent'].includes(j.purpose)) filters.purpose = j.purpose;
            if (j.township) filters.township = j.township;
            if (j.region) filters.region = j.region;
            if (j.max_price_mmk) filters.max_price = Number(j.max_price_mmk);
            if (j.min_price_mmk) filters.min_price = Number(j.min_price_mmk);
            if (j.bedrooms) filters.bedrooms = Number(j.bedrooms);
            geminiNote = 'Gemini ဖြင့် ပိုင်းခြားထားသည်';
          }
        } catch { /* fallback — rule-based အတိုင်း */ }
      }
    }

    // — DB query —
    const where = ['is_active = true'];
    const params = [];
    const P = (v) => { params.push(v); return `$${params.length}`; };
    if (filters.type) where.push(`type = ${P(filters.type)}`);
    if (filters.purpose) where.push(`purpose = ${P(filters.purpose)}`);
    if (filters.township) where.push(`township = ${P(filters.township)}`);
    if (filters.region) where.push(`region = ${P(filters.region)}`);
    if (filters.max_price) where.push(`(price IS NOT NULL AND price <= ${P(filters.max_price)})`);
    if (filters.min_price) where.push(`(price IS NOT NULL AND price >= ${P(filters.min_price)})`);
    if (filters.bedrooms) where.push(`bedrooms = ${P(filters.bedrooms)}`);
    if (filters.tags && filters.tags.length) {
      where.push(`tags && ${P(filters.tags)}`); // PostgreSQL array overlap operator
    }
    const { rows } = await query(
      `SELECT id, code, title, type, purpose, price, rent_price, currency, township, region,
              area_value, area_unit, bedrooms, status, views
         FROM properties WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT 24`, params);

    res.json({ query: raw, filters, gemini: { enabled: await geminiEnabled(), note: geminiNote }, count: rows.length, items: rows });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.post('/describe', requirePerm('properties.edit'), rateLimit({ windowMs: 60 * 1000, max: 10 }), async (req, res) => {
  try {
    const f = req.body || {};
    const type = TYPE_LABELS[f.type] || f.type || 'အိမ်ခြံမြေ';
    const purpose = PURPOSE_LABELS[f.purpose] || f.purpose || 'ရောင်း/ငှား';
    const area = f.area_value ? `${f.area_value} ${f.area_unit === 'sqft' ? 'စတုရန်းပေ' : f.area_unit === 'sqm' ? 'စတုရန်းမီတာ' : 'ဧက'}` : '';
    const price = f.price ? `${Math.round(lakh(parseFloat(f.price)))} သိန်း` : '';
    const rent = f.rent_price ? `${Math.round(lakh(parseFloat(f.rent_price)))} သိန်း/လ` : '';
    const loc = [f.region, f.township, f.ward_village].filter(Boolean).join('၊ ');
    const beds = f.bedrooms ? `အိပ်ခန်း ${f.bedrooms} ခန်း` : '';
    const baths = f.bathrooms ? `ရေချိုးခန်း ${f.bathrooms} ခန်း` : '';
    const facing = f.facing ? `မျက်နှာမူ ${f.facing}` : '';
    const dim = f.dim_length && f.dim_width ? `အလျား ${f.dim_length}ပေ × အနံ ${f.dim_width}ပေ` : '';

    // template fallback
    const template = [
      `🏡 ${type} ${purpose}`,
      loc ? `— ${loc}` : '',
      area ? `📐 အကျယ် ${area}` : '',
      dim ? ` (${dim})` : '',
      beds ? ` · ${beds}` : '',
      baths ? ` · ${baths}` : '',
      facing ? ` · ${facing}` : '',
      price ? `\n💰 ဈေးနှုန်း: ${price}` : '',
      rent ? `\n💰 အငှားခ: ${rent}` : '',
      f.description ? `\n📝 ${f.description}` : '',
      '\nစိတ်ဝင်စားပါက UMTK Real Estate သို့ ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။',
    ].filter((s) => s !== '').join(' ');

    let text = template;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const g = await geminiText(
        `အိမ်ခြံမြေ ကြော်ငြာ ဖော်ပြချက်ကို မြန်မာလို ဆွဲဆောင်မှုရှိစွာ ရေးပေးပါ။\n` +
        `အချက်အလက်များ: ${JSON.stringify(f)}\n\n` +
        `စည်းမျဉ်းများ: (1) ဈေးနှုန်းကို 'သိန်း' ဖြင့် ပြောပါ (2) တည်နေရာ၊ အကျယ်၊ အခန်း၊ မျက်နှာမူ စသည်တို့ ထည့်ပါ (3) စာကြောင်း ၃-၅ ကြောင်း (4) နိဂုံးတွင် ဆက်သွယ်ရန် ဖိတ်ခေါ်ပါ`,
        { system: 'You write Myanmar real-estate listing descriptions.' },
      );
      if (g) { text = g; geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်'; }
    }

    res.json({ description: text, template, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.post('/social', requirePerm('properties.view'), async (req, res) => {
  try {
    const d = { ...req.body, tone: TONE_LABELS[req.body.tone] ? req.body.tone : 'normal' };
    const templ = buildSocialTemplates(d);
    let out = templ;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const g = await geminiText(
        `အိမ်ခြံမြေ ကြော်ငြာအတွက် Facebook post + TikTok caption + Video script ကို မြန်မာလို ထုတ်ပေးပါ။\n` +
        `Property ဒေတာ: ${JSON.stringify(d)}\n\n` +
        `ပြန်ပေးရမည့် JSON ပုံစံ:\n` +
        `{"facebook":{"title":"...","body":"...","hashtags":"#..."},"tiktok":{"caption":"..."},"script":{"duration":${d.script_duration || 30},"shots":[{"t":"0-3s","visual":"...","audio":"..."}]}}\n\n` +
        `စည်းမျဉ်းများ: (1) ဈေး/ဧရိယာကို ဒေတာမှသာ ယူ — မဖန်တီး၊ မရှိလျှင် "ဆက်သွယ်ပါ" (2) Tone ဖြစ်ရမည်: ${TONE_LABELS[d.tone] === 'ဖော်ရွေ' ? 'ဖော်ရွေ — ဖော်ရွေစွာ စကားပြောသလို၊ "နော်" "လေး" သုံးပြီး ဖိတ်ခေါ်သော လေသံ' : TONE_LABELS[d.tone] === 'အလျင်လို' ? 'အလျင်လို — ဈေးကောင်းမြန်မြန်ရမည်၊ နောက်ကျရင် လက်လွတ်မည် ဆိုသော အရေးတကြီး လေသံ' : 'သာမန် — တည်ငြိမ် ရှင်းလင်းသော အသိပေးချက်'} (3) hashtags မြန်မာလို (4) ဂဏန်းများ 'သိန်း/ဧက/ပေ' ဖြင့် (5) script shots က ${d.script_duration || 30} စက္ကန့်နှင့် ကိုက်ညီအောင် (6) JSON သက်သက်သာ ပြန်`,
        { json: true, system: 'You write Myanmar real-estate social media content. Do not invent facts.' },
      );
      if (g) {
        try {
          const m = g.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : g);
          if (j && (j.facebook || j.tiktok || j.script)) {
            out = {
              facebook: j.facebook || templ.facebook,
              tiktok: j.tiktok || templ.tiktok,
              script: j.script || templ.script,
            };
            geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်';
          }
        } catch { /* fallback — template အတိုင်း */ }
      }
    }
    res.json({ ...out, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.post('/script-studio', requirePerm('properties.view'), rateLimit({ windowMs: 60 * 1000, max: 10 }), async (req, res) => {
  try {
    const d = { ...req.body };
    // validation — မသိသော တန်ဖိုးများကို default ပြန်
    if (!SCRIPT_TYPES.includes(d.script_type)) d.script_type = 'facebook';
    if (!TONES_MM.includes(d.tone)) d.tone = 'professional';
    const lang = d.language === 'en' ? 'en' : 'my';
    const dur = Math.max(5, Math.min(600, Number(d.duration) || 30));
    d.duration = dur;

    const templ = buildStudioTemplates(d);
    let out = templ;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const meta = TYPE_META[d.script_type] || TYPE_META.facebook;
      const toneDesc = (TONE_META[d.tone] || TONE_META.professional).d;
      const purposeHint = d.purpose === 'rent' ? 'ငှားရန်' : d.purpose === 'sale' ? 'ရောင်းရန်' : '';
      const g = await geminiText(
        `Professional ${meta.label} script တစ်ခုကို ${lang === 'en' ? 'English' : 'မြန်မာလို'} ရေးပေးပါ။\n` +
        `အကြောင်းအရာ (topic): "${d.topic || ''}"\n` +
        `လိုအပ်ချက်များ: ${purposeHint || 'အထွေထွေ'} · ${toneDesc} · ကြာချိန် ${dur} စက္ကန့်\n` +
        `အမှတ်တံဆိပ်: ${d.brand || 'UMTK Real Estate'}${d.phone ? ` · ဖုန်း: ${d.phone}` : ''}\n` +
        (d.details ? `အသေးစိတ်: ${d.details}\n` : '') +
        `\nပြန်ပေးရမည့် JSON ပုံစံ (ဤ keys များသာ):\n` +
        `{"title":"...","hook":"...","narration":"...","shots":[{"t":"0-3s","visual":"...","audio":"..."}],"hashtags":"#...","cta":"..."}\n` +
        `စည်းမျဉ်းများ: (1) ${lang === 'en' ? 'Write in fluent English' : 'သဘာဝကျသော မြန်မာလို ရေးပါ'} (2) Hook က ပထမ ၃ စက္ကန့်အတွင်း စိတ်ဝင်စားမှု ဖမ်းစားရမည် (3) ${dur} စက္ကန့် စကားပြောနှုန်းနှင့် ကိုက်ညီသော အလျား (4) ဂဏန်း/ဈေးများ မဖန်တီးပါနှင့် (5) script_type=${meta.label} နှင့် ကိုက်ညီသော ဖွဲ့စည်းပုံ (6) shots က ${dur} စက္ကန့်ကို ပိုင်းဖြတ်ပြီး visual+audio တွဲပေးပါ (7) JSON သက်သက်သာ ပြန်`,
        { json: true, system: `You are a professional advertising copywriter for ${meta.label} in Myanmar. Do not invent prices or false facts.` },
      );
      if (g) {
        try {
          const m = g.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : g);
          if (j && (j.narration || j.shots || j.title)) {
            out = {
              title: j.title || templ.title,
              hook: j.hook || templ.hook,
              narration: j.narration || templ.narration,
              shots: Array.isArray(j.shots) && j.shots.length ? j.shots : templ.shots,
              hashtags: j.hashtags || templ.hashtags,
              cta: j.cta || templ.cta,
            };
            geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်';
          }
        } catch { /* fallback — template အတိုင်း */ }
      }
    }
    res.json({ ...out, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

export default router;
