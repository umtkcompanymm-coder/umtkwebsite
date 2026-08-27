import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Pagination from '../../components/Pagination.jsx';
import { IconMail, IconTrash, IconEye } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';

// Website (Customer View) မှ လာသော မေးမြန်းချက်များ — sidebar (စနစ်) အောက် /app/inquiries တွင် ပြသည်
// AdminPanel (Administration → Website မေးမြန်းချက်များ tab) ကလည်း ဤ component ကိုပင် ပြန်သုံးသည်
export function InquiriesTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState({ items: [], total: 0 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:inquiries-table-col-widths');

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: 20 });
    if (status) params.set('status', status);
    const res = await api.get(`/api/admin/inquiries?${params}`);
    setData(res);
  }, [page, status]);
  useEffect(() => { load(); }, [load]);

  const setStatus2 = async (i, s) => {
    try { await api.patch(`/api/admin/inquiries/${i.id}`, { status: s }); toast(t('ပြောင်းပြီးပါပြီ')); load(); window.dispatchEvent(new Event('inquiries-changed')); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (i) => {
    if (!(await confirm({ title: t('ဖျက်မည်'), message: t('ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/inquiries/${i.id}`); load(); window.dispatchEvent(new Event('inquiries-changed')); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="filter-bar mb-4">
        <div className="muted text-sm">{t('Website (Customer View) မှ လာသော မေးမြန်းချက်များ')}</div>
        <div className="spacer" />
        <SearchableSelect options={[{ value: 'new', label: t('အသစ်') }, { value: 'contacted', label: t('ဆက်သွယ်ပြီး') }, { value: 'closed', label: t('ပိတ်ပြီး') }]} value={status} onChange={(v) => { setStatus(v); setPage(1); }} emptyLabel={t('အားလုံး')} placeholder={t('အခြေအနေ')} />
      </div>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={7} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>{t('အချိန်')}<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('အမည်')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('ဖုန်း/အီးမေးလ်')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('မက်ဆေ့ချ်')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>{t('အခြေအနေ')}<ResizeHandle idx={5} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[6] }}><ResizeHandle idx={6} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(i.created_at)}</td>
                  <td className="bold"><Link to={`/app/inquiries/${i.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{i.name}</Link></td>
                  <td className="text-sm">{i.phone || ''}{i.phone && i.email ? ' · ' : ''}{i.email}</td>
                  <td className="text-sm">
                    {i.property_code ? `${i.property_code} ${i.property_title ? `· ${i.property_title}` : ''}` : t('(ယေဘုယျ)')}
                    <div className="text-xs" style={{ marginTop: 3 }}>
                      {i.routed_to === 'agent'
                        ? <span className="badge" style={{ background: '#dcfce7', color: '#166534' }}>⭐ {t('Agent တိုက်ရိုက်')}</span>
                        : <span className="badge" style={{ background: '#dbeafe', color: '#1e40af' }}>🏢 {t('Company (UMTK) မှတဆင့်')}</span>}
                    </div>
                  </td>
                  <td className="text-sm" style={{ maxWidth: 260 }}>{i.message}</td>
                  <td>
                    <div className="status-pills">
                      {[{ v: 'new', l: t('အသစ်') }, { v: 'contacted', l: t('ဆက်သွယ်ပြီး') }, { v: 'closed', l: t('ပိတ်ပြီး') }].map(({ v, l }) => (
                        <button key={v} className={`status-pill ${i.status === v ? 'active ' + v : ''}`} onClick={() => setStatus2(i, v)}>{l}</button>
                      ))}
                    </div>
                  </td>
                  <td className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    <Link className="icon-btn" title={t('အသေးစိတ်ကြည့်ရန်')} to={`/app/inquiries/${i.id}`}><IconEye /></Link>
                    <button className="icon-btn danger" title={t('ဖျက်ရန်')} onClick={() => del(i)}><IconTrash /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.items.length && <div className="empty"><IconMail /><h3>{t('မေးမြန်းချက် မရှိသေးပါ')}</h3></div>}
        <Pagination page={page} perPage={20} total={data.total} onPage={setPage} />
      </div>
    </>
  );
}

export default function InquiriesPage() {
  const { t } = useLang();
  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('Website မေးမြန်းချက်များ')}</h1>
          <div className="muted text-sm">{t('Website (Customer View) မှ Customer များ ပို့သော မေးမြန်းချက်များ — အသစ်ဝင်လျှင် ထိပ်ဆုံး 🔔 အသိပေးချက်ဖြင့် မြင်ရသည်')}</div>
        </div>
      </div>
      <InquiriesTab />
    </div>
  );
}
