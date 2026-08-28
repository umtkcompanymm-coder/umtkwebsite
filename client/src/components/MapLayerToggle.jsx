// မြေပုံ / ဂြိုဟ်တု (Satellite) ပြောင်းရန် ခလုတ် — MapDrawer နှင့် MapPage နှစ်ခုလုံးတွင် သုံးရန်
// .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ
import { useLang } from '../context/LangContext.jsx';

export default function MapLayerToggle({ satellite, onChange }) {
  const { t } = useLang();
  return (
    <div className="map-layer-toggle" role="group" aria-label={t('မြေပုံ ပုံစံ ရွေးရန်')}>
      <button type="button" className={`mlt-btn ${!satellite ? 'active' : ''}`} onClick={() => onChange(false)}>{t('မြေပုံ')}</button>
      <button type="button" className={`mlt-btn ${satellite ? 'active' : ''}`} onClick={() => onChange(true)}>{t('ဂြိုဟ်တု')}</button>
    </div>
  );
}
