// 🧩 User အဖွဲ့ (ခွင့်ပြုချက် အစုအဖွဲ့) tab
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import { useConfirm } from '../../../components/ConfirmDialog.jsx';
import Modal from '../../../components/Modal.jsx';
import { PERM_LABELS } from '../../../lib/permissions.js';
import { IconPlus, IconEdit, IconTrash, IconUsers } from '../../../components/Icons.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { PermissionsEditor } from './UserModals.jsx';

export function GroupsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [groups, setGroups] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try { const res = await api.get('/api/admin/groups'); setGroups(res.items); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const del = async (g) => {
    if (!(await confirm({ title: t('User အဖွဲ့ ဖျက်မည်'), message: `"${g.name}" အဖွဲ့ကို ဖျက်မည်လား?\n(အဖွဲ့ဝင် User များသည် အဖွဲ့မဲ့ ဖြစ်သွားမည်)`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/groups/${g.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <div className="muted text-sm">{t('User အဖွဲ့များ — အဖွဲ့တစ်ခုချင်းစီကို ခွင့်ပြုချက် (permission) အစုအဝေး သတ်မှတ်နိုင်သည်။ User ကို အဖွဲ့နှင့် ချိတ်လိုက်လျှင် အဖွဲ့၏ ခွင့်ပြုချက်များ အားလုံး ရရှိမည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('အဖွဲ့ ပြောင်းလဲမှုသည် အဖွဲ့ဝင် User များထံ ချက်ချင်း သက်ရောက်သည်')}</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('အဖွဲ့အသစ်')}</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14 }}>
        {groups.map((g) => (
          <div key={g.id} className="card card-pad">
            <div className="row-between" style={{ gap: 8 }}>
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <div className="bold" style={{ fontSize: 15 }}>{g.name}</div>
                {g.description && <div className="text-xs muted">{g.description}</div>}
              </div>
              <div className="row" style={{ gap: 5 }}>
                <button className="icon-btn" aria-label={t("ပြင်မည်")} title={t("ပြင်မည်")} onClick={() => { setEditing(g); setShowForm(true); }}><IconEdit /></button>
                <button className="icon-btn danger" aria-label={t("ဖျက်မည်")} title={t("ဖျက်မည်")} onClick={() => del(g)}><IconTrash /></button>
              </div>
            </div>
            <div className="text-xs muted mt-2">
              <IconUsers /> {g.user_count} user · ခွင့်ပြုချက် {g.permissions?.length || 0} {t('ခု')}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {(g.permissions || []).slice(0, 7).map((p) => (
                <span key={p} className="badge" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)', fontSize: 11 }}>{PERM_LABELS[p] || p}</span>
              ))}
              {(g.permissions || []).length > 7 && <span className="badge" style={{ fontSize: 11 }}>+{(g.permissions || []).length - 7}</span>}
              {!(g.permissions || []).length && <span className="text-xs muted">{t('ခွင့်ပြုချက် မသတ်မှတ်ရသေးပါ')}</span>}
            </div>
          </div>
        ))}
      </div>
      {!groups.length && (
        <div className="card card-pad empty">
          <IconUsers /><h3>{t('User အဖွဲ့ မရှိသေးပါ')}</h3>
          <p className="text-sm muted">{t('"အဖွဲ့အသစ်" ဖြင့် စတင်ပါ — ဥပမာ "အကျိုးဆောင်"၊ "စာရင်းစောင့်"၊ "ကြည့်ရန်သာ"')}</p>
        </div>
      )}
      <GroupFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} onSaved={() => { setShowForm(false); load(); }} />
    </>
  );
}

function GroupFormModal({ open, onClose, editing, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', description: '', permissions: [] });
  useEffect(() => {
    if (open) setForm(editing
      ? { name: editing.name, description: editing.description || '', permissions: editing.permissions || [] }
      : { name: '', description: '', permissions: [] });
  }, [open, editing]);

  const togglePerm = (key) => setForm((f) => ({ ...f, permissions: f.permissions.includes(key) ? f.permissions.filter((p) => p !== key) : [...f.permissions, key] }));
  // ဖျက်ခြင်းဆိုင်ရာ ခွင့်ပြုချက်များ (adminOnly) ကို "အကုန်ဖွင့်" တွင် မထည့် — server ကလဲ admin မဟုတ်သူအတွက် ငြင်းထားသည်
  const setAll = (g, on) => {
    const grantable = g.perms.filter((p) => !p.adminOnly);
    setForm((f) => ({
      ...f,
      permissions: on
        ? [...new Set([...f.permissions, ...grantable.map((p) => p.key)])]
        : f.permissions.filter((p) => !g.perms.some((x) => x.key === p)),
    }));
  };

  const submit = async () => {
    if (!form.name.trim()) { toast('အဖွဲ့အမည် ထည့်ပါ', 'warning'); return; }
    try {
      if (editing) await api.put(`/api/admin/groups/${editing.id}`, { name: form.name, description: form.description, permissions: form.permissions });
      else await api.post('/api/admin/groups', form);
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('အဖွဲ့ ဖန်တီးပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('User အဖွဲ့ ပြင်ဆင်ရန်') : t('User အဖွဲ့ အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field"><label>{t('အဖွဲ့အမည် *')}</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("ဥပမာ — အကျိုးဆောင်")} /></div>
        <div className="field"><label>{t('ဖော်ပြချက်')}</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t("ဥပမာ — အိမ်ခြံမြေ စာရင်းသွင်းခြင်းနှင့် CRM အသုံးပြုသူများ")} /></div>
      </div>
      <div className="perm-editor" style={{ marginTop: 6 }}>
        <div className="perm-editor-title">{t('အဖွဲ့၏ ခွင့်ပြုချက်များ')}<span className="text-xs muted">{t('(အဖွဲ့ဝင် User အားလုံး ဤခွင့်ပြုချက်များ ရရှိမည်)')}</span></div>
        <PermissionsEditor perms={form.permissions} onToggle={togglePerm} onGroupAll={setAll} />
      </div>
      <div className="hint" style={{ marginTop: 10 }}>{t('သိမ်းလိုက်လျှင် အဖွဲ့ဝင် User များ၏ ခွင့်ပြုချက်များသို့ ချက်ချင်း သက်ရောက်မည် — အဖွဲ့ကို ပြောင်းလဲပြီးသည့်နောက် ဆက်သွားရန် "သိမ်းမည်" နှိပ်ပါ')}</div>
    </Modal>
  );
}
