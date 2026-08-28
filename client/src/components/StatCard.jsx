import { Link } from 'react-router-dom';

// to ထည့်လိုက်လျှင် ကတ်ကို နှိပ်၍ ထိုလမ်းကြောင်းသို့ သွားနိုင်သည် (dashboard shortcut)
// --brand-readable — dark mode မှာ အိုင်ကွန်အရောင် (အစိမ်းရင့်) dark bg ပေါ် မမြင်ရတာ ကာကွယ်
// (light mode မှာ --brand-readable = --brand-600 အတိုင်းပင်)
export default function StatCard({ icon, label, value, sub, bg = 'var(--brand-50)', color = 'var(--brand-readable)', to }) {
  const body = (
    <>
      <div className="icon" style={{ background: bg, color }}>
        {icon}
      </div>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="stat-card stat-card-link" title={label}>
        {body}
      </Link>
    );
  }
  return (
    <div className="stat-card">
      {body}
    </div>
  );
}
