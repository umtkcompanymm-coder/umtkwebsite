// မီဒီယာ/ဓာတ်ပုံ တင်နေစဉ် ခေတ်မီသော progress bar — % + animated gradient + status
// pct: 0-100 (100 ရောက်ပြီးနောက် ဆာဗာက ပုံပြင်ဆင်နေချိန် — label က ညွှန်ပြပေးသည်)
export default function UploadProgress({ pct = 0, label, sub }) {
  const done = pct >= 100;
  const w = Math.min(100, Math.max(3, pct));
  return (
    <div className="upload-progress" role="progressbar" aria-valuenow={done ? 100 : Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="upload-progress-head">
        <span className="upload-progress-label">
          {!done && <span className="spinner" />}
          {label}
        </span>
        <span className="upload-progress-pct">{done ? '100%' : `${Math.round(pct)}%`}</span>
      </div>
      <div className={`upload-bar${done ? ' done' : ''}`}><i style={{ width: `${w}%` }} /></div>
      {sub && <div className="upload-progress-sub">{sub}</div>}
    </div>
  );
}
