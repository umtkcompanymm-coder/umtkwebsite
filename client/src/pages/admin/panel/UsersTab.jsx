// 👥 User စာရင်း (Administration → User များ tab)
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import { useConfirm } from '../../../components/ConfirmDialog.jsx';
import { ROLE_LABELS } from '../../../components/Labels.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { IconPlus, IconEdit, IconTrash } from '../../../components/Icons.jsx';
import UserAvatar from '../../../components/UserAvatar.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../../components/TableResize.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import TableMoreHint from '../../../components/TableMoreHint.jsx';
import { PlanModal, UserFormModal, ResetModal } from './UserModals.jsx';

export function UsersTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:users-table');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetUser, setResetUser] = useState(null);
  const [planUser, setPlanUser] = useState(null); // 💳 Agent plan (paid/free) သတ်မှတ်ရန်

  const load = useCallback(async () => {
    try {
      const u = await api.get('/api/admin/users');
      setUsers(u.items);
    }
    catch (e) { toast(e.message, 'error'); }
    // အဖွဲ့စာရင်း — users.manage သာရှိပြီး groups.manage မရှိသူများအတွက် ချို့ယွင်းမှု မဖြစ်စေရန် သီးခြားခေါ်သည် (မရလျှင် ဗလာဖြင့်ထား)
    api.get('/api/admin/groups').then((g) => setGroups(g.items)).catch(() => setGroups([]));
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const toggleActive = async (u) => {
    try { await api.put(`/api/admin/users/${u.id}`, { active: !u.active }); toast(u.active ? t('အကောင့် ပိတ်ပြီးပါပြီ') : t('အကောင့် ဖွင့်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (u) => {
    if (!(await confirm({ title: t('User ဖျက်မည်'), message: `"${u.username}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/users/${u.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <div className="muted text-sm">{t('စနစ်သုံးစွဲသူများ — User တစ်ဦးချင်းစီကို User အဖွဲ့ (group) ချိတ်ပြီး အဖွဲ့၏ ခွင့်ပြုချက်များ ရစေနိုင်သည်၊ သို့မဟုတ် ကိုယ်ပိုင် ခွင့်ပြုချက် (permission) သီးသန့် သတ်မှတ်နိုင်သည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('admin role ရှိသူသည် ခွင့်ပြုချက်အားလုံး အလိုအလျောက် ရရှိသည်')}</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('User အသစ်')}</button>
      </div>
      <div className="hint" style={{ marginBottom: 10 }}>💡 {t('Company/Agent Portal အကောင့်များကို အကျိုးဆောင်/Portal module → အကောင့်စီမံခန့်ခွဲမှု တွင် သီးခြား စီမံပါ — ဤစာရင်းတွင် WebOwner ၏ Admin/Staff အကောင့်များသာ ပါဝင်သည်')}</div>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={7} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>User<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('အခန်းကဏ္ဍ')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('User အဖွဲ့')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('အီးမေးလ် / ဖုန်း')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('နောက်ဆုံးဝင်ရောက်')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>{t('အခြေအနေ')}<ResizeHandle idx={5} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[6] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={6} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {users.filter((u) => u.role !== 'agent').map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <UserAvatar src={u.avatar} name={u.full_name || u.username} size={32} iconSize={15} />
                      <div className="col" style={{ gap: 1 }}>
                        <span className="bold">{u.full_name || u.username}</span>
                        <span className="text-xs muted mono">@{u.username}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="col" style={{ gap: 3, alignItems: 'flex-start' }}>
                      <span className={`badge badge-${u.role}`}>{ROLE_LABELS[u.role] || u.role}</span>
                      {u.role === 'agent' && (
                        u.plan_tier === 'paid' && (!u.plan_until || new Date(u.plan_until) > new Date())
                          ? <span className="badge" style={{ background: '#fef3c7', color: '#92400e' }}>⭐ Paid{u.plan_until ? ` · ${String(u.plan_until).slice(0, 10)}` : ''}</span>
                          : <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Free</span>
                      )}
                    </div>
                  </td>
                  <td>{u.group_name ? <span className="badge" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>{u.group_name}</span> : <span className="text-xs muted">—</span>}</td>
                  <td className="text-sm">{u.email || '—'}{u.phone ? ` · ${u.phone}` : ''}</td>
                  <td className="text-sm muted">{u.last_login ? fmtDateTime(u.last_login) : '—'}</td>
                  <td><span className={`badge ${u.active ? 'badge-available' : 'badge-cancelled'}`}>{u.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5 }}>
                      {u.role === 'agent' && <button className="btn btn-sm btn-outline" onClick={() => setPlanUser(u)}>💳 Plan</button>}
                      <button className="btn btn-sm btn-outline" onClick={() => setResetUser(u)}>{t('စကားဝှက်ပြန်')}</button>
                      <button className="icon-btn" aria-label={t('ပြင်ရန်')} onClick={() => { setEditing(u); setShowForm(true); }}><IconEdit /></button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} onClick={() => del(u)} disabled={me?.id === u.id}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>

      <UserFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} groups={groups} onSaved={() => { setShowForm(false); load(); }} />
      <ResetModal user={resetUser} onClose={() => setResetUser(null)} />
      <PlanModal user={planUser} onClose={() => setPlanUser(null)} onSaved={() => { setPlanUser(null); load(); }} />
    </>
  );
}

// Monetization — Agent အကောင့်၏ လစဉ်ကြေးအစီအစဉ်ကို Admin မှ သတ်မှတ်ရန်
