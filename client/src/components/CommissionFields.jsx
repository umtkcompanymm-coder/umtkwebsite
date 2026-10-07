import { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { KYAT_UNITS, kyatToUnit, unitToKyat } from './Labels.jsx';
import MoneyInput from './MoneyInput.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import { commissionFromPct, pctFromCommission, commissionMismatch } from '../lib/commission.js';

// ============================================================
//  💰 ကော်မရှင် — ပမာဏ (ယူနစ် ရွေးနိုင်) + % (နှစ်လမ်းသွား)
//
//  တောင်းဆိုချက် (2026-10-01):
//   ① "ကော်မရှင်မှာ ဂဏန်းအတွက် Unit ပါစေချင်တယ်" — ပမာဏကို ကျပ်/သိန်း ရွေး၍
//      ရိုက်နိုင်ရမည် (ဈေးနှုန်း row ကဲ့သို့ · ငွေကြေး MMK တွင်သာ — အခြားငွေကြေးမှာ
//      ယူနစ် မရှိ)။
//   ② "အောက်က % နဲ့ ထည့်ရင် ကော်မရှင် ဂဏန်း ချိန်းသွားရမည်" — % ရိုက်လျှင်
//      ပမာဏ (= ဈေးနှုန်း × % ÷ 100) အလိုအလျောက် ပြည့်၍ **သိမ်းသည့် တန်ဖိုး** ဖြစ်သည်;
//      ပမာဏ ရိုက်လျှင် % ကို ပြန်တွက်ပြသည် (နှစ်လမ်းသွား — lib/commission.js)။
//
//  ⚠️ ဖောင် နှစ်ခုလုံး (ရောင်း/ငှားမှု မှတ်တမ်း ထည့်/ပြင် · အိမ်ခြံမြေ detail မှ ထည့်)
//  ဤ component ကိုသာ သုံးသည် — တစ်နေရာတည်း တွက်သဖြင့် တစ်ခုနှင့်တစ်ခု တူညီသည်။
//
//  props:
//   · price — ဈေးနှုန်း (ကျပ် · string) — % တွက်ရန် မဖြစ်မနေ လိုသည်
//   · currency — 'MMK' သာ ယူနစ် ပြသည်
//   · commission / commissionPct — သိမ်းထားသည့် တန်ဖိုးများ (controlled)
//   · defaultUnit — 'lakh' | 'kyat' (ဆက်တင် money_unit မှ)
//   · onChange(patch) — { commission?, commission_pct? }
// ============================================================
export default function CommissionFields({
  price, currency = 'MMK', commission = '', commissionPct = '',
  defaultUnit = 'lakh', onChange = () => {},
}) {
  const { t } = useLang();
  const [unit, setUnit] = useState(defaultUnit);
  // မှတ်တမ်း/ဆက်တင် ပြောင်းလျှင် ယူနစ် ပြန်ချိန် (ဖောင်တွင်း တန်ဖိုး မပျောက်ရ — display သာ)
  useEffect(() => { setUnit(defaultUnit); }, [defaultUnit]);

  const isMmk = currency === 'MMK';
  const unitSafe = isMmk ? unit : 'kyat';
  const amount = Number(String(commission ?? '').replace(/,/g, ''));
  const hasAmount = commission !== '' && commission !== null && commission !== undefined && Number.isFinite(amount);
  const priceNum = Number(String(price ?? '').replace(/,/g, ''));
  const priceOk = price !== '' && price !== null && price !== undefined && Number.isFinite(priceNum) && priceNum > 0;

  /** % ရိုက်ချိန် — ပမာဏကို အလိုအလျောက် တွက် (သိမ်းသည့် တန်ဖိုး) */
  const onPctChange = (v) => {
    const patch = { commission_pct: v };
    const c = commissionFromPct(priceNum, v);
    if (priceOk && c !== null) patch.commission = String(c);
    onChange(patch);
  };

  /** ပမာဏ ရိုက်ချိန် — % ကို ပြန်တွက် (နှစ်လမ်းသွား) */
  const onAmountChange = (shown) => {
    const kyat = unitToKyat(shown, unitSafe);
    const patch = { commission: kyat };
    const p = pctFromCommission(priceNum, kyat);
    if (priceOk && p !== null) patch.commission_pct = p;
    onChange(patch);
  };

  const mismatch = commissionMismatch(priceNum, commission, commissionPct);
  const lakhText = (v) => (Number(v) / 100000).toLocaleString(undefined, { maximumFractionDigits: 2 });

  return (
    <>
      <div className="field">
        <label>{t('ကော်မရှင်')}</label>
        {/* ပမာဏ + ယူနစ် — ကပ်လျက် (ဈေးနှုန်း row ပုံစံအတိုင်း) · ငွေကြေး အခြားဖြစ်လျှင် ယူနစ် မပြ */}
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <MoneyInput
            style={{ flex: 1, minWidth: 0 }}
            value={kyatToUnit(commission, unitSafe)}
            onChange={onAmountChange}
            placeholder={isMmk && unitSafe === 'kyat' ? t('ဥပမာ 3000000') : t('ဥပမာ 30')}
          />
          {isMmk && (
            <SearchableSelect
              style={{ width: 104, flex: '0 0 auto' }}
              options={KYAT_UNITS.map((u) => ({ value: u.value, label: t(u.label) }))}
              value={unit}
              onChange={(v) => setUnit(v === 'kyat' ? 'kyat' : 'lakh')}
              placeholder={t('ယူနစ်')}
            />
          )}
        </div>
        {hasAmount && (
          <div className="hint">
            {unitSafe === 'lakh'
              ? `= ${amount.toLocaleString()} ${t('ကျပ်')}`
              : `= ${lakhText(amount)} ${t('သိန်း')}`}
          </div>
        )}
      </div>
      <div className="field">
        <label>{t('ကော်မရှင် %')}</label>
        <input
          className="input"
          type="number"
          step="0.01"
          min="0"
          value={commissionPct}
          onChange={(e) => onPctChange(e.target.value)}
        />
        {priceOk && hasAmount && (
          <div className="hint">
            {t('ဈေးနှုန်း၏')} {commissionPct === '' ? '—' : `${Number(commissionPct)}%`} · {amount.toLocaleString()} {t('ကျပ်')}
          </div>
        )}
        {mismatch && (
          <div className="hint" style={{ color: 'var(--danger, #b91c1c)' }}>
            ⚠️ {t('ကော်မရှင် ပမာဏနှင့် % မကိုက်ညီပါ — % ပြန်ရိုက်လျှင် အလိုအလျောက် ချိန်ပေးမည်')}
          </div>
        )}
      </div>
    </>
  );
}
