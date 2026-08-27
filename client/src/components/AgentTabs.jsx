import { Link, useLocation } from 'react-router-dom';

// အကျိုးဆောင်များ module အတွက် tab bar — "စာရင်း" (directory) + "စီမံရန်" (manage)
// URL နှင့် ထပ်တူကျသည် — /app/agents = စာရင်း · /app/agents/manage = စီမံရန်
export default function AgentTabs() {
  const { pathname } = useLocation();
  const onManage = pathname.startsWith('/app/agents/manage');
  const onDir = pathname.startsWith('/app/agents') && !onManage;
  return (
    <div className="tabs" style={{ marginBottom: 18 }}>
      <Link className={`tab ${onDir ? 'active' : ''}`} to="/app/agents">📋 စာရင်း</Link>
      <Link className={`tab ${onManage ? 'active' : ''}`} to="/app/agents/manage">⚙️ စီမံရန်</Link>
    </div>
  );
}
