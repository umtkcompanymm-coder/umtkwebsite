export default function Pagination({ page, perPage, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1) return null;
  const nums = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, page + 2);
  for (let i = start; i <= end; i++) nums.push(i);

  return (
    <div className="pagination">
      <button className="page-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹</button>
      {start > 1 && <><button className="page-btn" onClick={() => onPage(1)}>1</button>{start > 2 && <span className="muted">…</span>}</>}
      {nums.map((n) => (
        <button key={n} className={`page-btn ${n === page ? 'active' : ''}`} onClick={() => onPage(n)}>{n}</button>
      ))}
      {end < pages && <><span className="muted">…</span><button className="page-btn" onClick={() => onPage(pages)}>{pages}</button></>}
      <button className="page-btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>›</button>
    </div>
  );
}
