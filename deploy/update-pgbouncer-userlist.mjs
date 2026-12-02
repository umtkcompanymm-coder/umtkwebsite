// PgBouncer `userlist.txt` တွင် user တစ်ခု၏ လိုင်းကို လဲ/ထည့် (R4/A2 · deploy/rotate-db-password.sh က ခေါ်သည်)
// ဘာကြောင့် — app က PgBouncer (6432) ဖြင့် ချိတ်သဖြင့် DB password လဲပြီး ဤဖိုင် ကို မ ပြင်လျှင်
// app တစ်ခုလုံး ကျမည် (`fe_sendauth: no password supplied`)။
// သုံးပုံ — node deploy/update-pgbouncer-userlist.mjs <userlist.txt> <user> <password>
// ဖော်မတ် — `"user" "password"` (တစ်လိုင်း တစ် user) · မရှိလျှင် အဆုံးတွင် ထည့်သည်။
// password ကို stdout/log ထဲ **မ print** — လဲပြီ/ထည့်ပြီ ဟုသာ ပြန်သည်။
import { readFileSync, writeFileSync } from 'node:fs';

const [file, user, pass] = process.argv.slice(2);
if (!file || !user || !pass) {
  console.error('သုံးပုံ — node deploy/update-pgbouncer-userlist.mjs <userlist.txt> <user> <password>');
  process.exit(2);
}

const quote = (s) => `"${s.replace(/"/g, '""')}"`;
const line = `${quote(user)} ${quote(pass)}`;
const src = readFileSync(file, 'utf8');
const close = new RegExp(`^\\s*${quote(user).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

let replaced = 0;
const lines = src.split(/\r?\n/).map((l) => {
  if (close.test(l)) {
    replaced += 1;
    return line;
  }
  return l;
});

if (!replaced) {
  const empty = lines.findIndex((l) => l.trim() === '');
  if (empty === -1) lines.push(line);
  else lines.splice(empty, 0, line);
}

writeFileSync(file, lines.join('\n'));
console.log(replaced ? '   userlist — လဲပြီ' : '   userlist — ထည့်ပြီ');
