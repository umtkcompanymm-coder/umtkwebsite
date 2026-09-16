// ============================================================
// Shared empty / error state components (Track A5)
//   — စာရင်းမရှိ / ရလဒ်မရှိ / အမှားအယွင်း မျက်နှာပြင်များကို
//     နေရာတိုင်း တစ်ပုံစံတည်း ဖြစ်စေရန်။
// Usage:
//   <EmptyState icon="🔍" title={t('...')} hint={t('...')}
//               action={<Link className="btn btn-primary" ...>…</Link>} compact />
//   <ErrorState message={err} onRetry={load} />
// ============================================================

export function EmptyState({ icon, title, hint, action, compact = false, className = '' }) {
  return (
    <div className={`empty empty-state${compact ? ' empty-state--compact' : ''} ${className}`.trim()}>
      {icon && <div className="empty-state-ico" aria-hidden="true">{icon}</div>}
      {title && (compact ? <h3>{title}</h3> : <h2>{title}</h2>)}
      {hint && <p className="empty-state-hint">{hint}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, retryLabel = 'Retry', children, compact = false, className = '' }) {
  return (
    <div className={`empty empty-state empty-state--error${compact ? ' empty-state--compact' : ''} ${className}`.trim()}>
      <div className="empty-state-ico" aria-hidden="true">😕</div>
      <h2>{message}</h2>
      {(onRetry || children) && (
        <div className="empty-state-action">
          {onRetry && (
            <button type="button" className="btn btn-outline" onClick={onRetry}>↻ {retryLabel}</button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
