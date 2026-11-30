// ⚙️ Settings module အားလုံး မျှသုံးသည့် အခြေခံ စစ်ဆေးချက်

export const isFullSettings = (s) => !!s && typeof s === 'object' && ('smtp_enabled' in s || 'notify_email' in s);
