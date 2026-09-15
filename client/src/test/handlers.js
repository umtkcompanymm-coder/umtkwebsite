// MSW handlers for admin page integration tests
// Mirrors the key API endpoints used by admin pages
import { http, HttpResponse } from 'msw';

// ---------- Mock Data ----------

const mockUser = {
  id: 1,
  username: 'admin',
  full_name: 'Administrator',
  role: 'admin',
  email: 'admin@test.com',
  phone: '0912345678',
  permissions: [
    'dashboard', 'properties.view', 'properties.create', 'properties.edit', 'properties.delete',
    'transactions.view', 'transactions.create', 'transactions.edit',
    'clients.view', 'clients.create', 'clients.edit',
    'reports.view', 'reports.manage',
    'history.view', 'activity.view',
    'users.manage', 'groups.manage', 'locations.manage', 'agents.manage',
    'settings.manage', 'announcements.manage', 'knowledge.manage',
    'testimonials.manage', 'inquiries.manage', 'chatbot.manage', 'backup.manage',
  ],
};

const mockStaff = {
  ...mockUser,
  id: 2,
  username: 'staff',
  full_name: 'Staff User',
  role: 'staff',
  permissions: ['dashboard', 'properties.view', 'properties.create', 'clients.view'],
};

const mockProperties = [
  {
    id: 1, code: 'UMTK-001', title: 'လှိုင် အိမ်ကြီး', type: 'house', purpose: 'sale',
    status: 'active', price: 50000000, rent_price: null, currency: 'MMK',
    township: 'လှိုင်', region: 'ရန်ကုန်', ward_village: 'အမှတ်(၅)',
    area_value: 2000, area_unit: 'sqft', bedrooms: 4, bathrooms: 3, floors: 2,
    latitude: 16.8409, longitude: 96.1994,
    created_at: '2026-08-20T10:00:00Z', updated_at: '2026-08-25T14:30:00Z',
    views: 142, photos: ['/uploads/photo/house1.jpg'],
    owner_name: 'ဦးအောင်', owner_phone: '0911111111',
  },
  {
    id: 2, code: 'UMTK-002', title: 'သန်လျင် မြေကွက်', type: 'land', purpose: 'sale',
    status: 'active', price: 8000000, rent_price: null, currency: 'MMK',
    township: 'သန်လျင်', region: 'ရန်ကုန်', ward_village: 'ရွာသစ်',
    area_value: 60, area_unit: 'acre', bedrooms: null, bathrooms: null, floors: null,
    latitude: 16.7647, longitude: 96.1556,
    created_at: '2026-08-18T09:00:00Z', updated_at: '2026-08-22T11:00:00Z',
    views: 89, photos: [],
    owner_name: 'ဒေါ်မြင့်', owner_phone: '0922222222',
  },
  {
    id: 3, code: 'UMTK-003', title: 'မဟာအောင်မြေ ကွန်ဒို', type: 'condo', purpose: 'rent',
    status: 'active', price: null, rent_price: 500000, currency: 'MMK',
    township: 'မဟာအောင်မြေ', region: 'ရန်ကုန်', ward_village: '',
    area_value: 800, area_unit: 'sqft', bedrooms: 2, bathrooms: 1, floors: 1,
    latitude: 16.8769, longitude: 96.2014,
    created_at: '2026-08-15T08:00:00Z', updated_at: '2026-08-20T16:00:00Z',
    views: 56, photos: ['/uploads/photo/condo1.jpg'],
    owner_name: 'ဦးကြီး', owner_phone: '0933333333',
  },
];

const mockSettings = {
  company_name: 'UMTK Real Estate',
  tagline: 'စေတနာကောင်းလျှင် ကံကောင်းမည်',
  primary_color: '#007a2d',
  accent_color: '#ef4444',
  font_family: 'pyidaungsu',
  font_scale: '1',
  site_url: 'https://umtkrealestate.com',
  smtp_enabled: '0',
  smtp_host: '',
  smtp_port: '587',
  smtp_user: '',
  smtp_pass: '',
  notify_email: '',
  money_unit: 'lakh',
  dark_mode: '',
  glass_effect: '',
  site_width: '1200',
  brand_hero: '1',
  about: 'UMTK Real Estate — အိမ်ခြံမြေ အကျိုးဆောင်',
};

const mockDashboardData = {
  totalProperties: 3,
  activeProperties: 3,
  totalClients: 15,
  totalTransactions: 8,
  totalRevenue: 400000000,
  recentProperties: mockProperties,
  newInquiries: 3,
};

const mockUsers = [
  mockUser,
  { ...mockStaff, id: 3, username: 'staff2', full_name: 'Staff User 2' },
];

const mockGroups = [
  { id: 1, name: 'Admins', description: 'Administrators', permissions: ['dashboard'] },
  { id: 2, name: 'Staff', description: 'Staff members', permissions: ['properties.view', 'clients.view'] },
];

// ---------- Handlers ----------

export const handlers = [
  // Auth — always return admin user by default (tests override for unauthenticated scenarios)
  http.get('/api/auth/me', () => {
    return HttpResponse.json({ user: mockUser });
  }),

  http.post('/api/auth/login', async ({ request }) => {
    const body = await request.json();
    if (body.username === 'admin' && body.password === 'admin123') {
      return HttpResponse.json({ user: mockUser });
    }
    if (body.username === 'staff' && body.password === 'staff123') {
      return HttpResponse.json({ user: mockStaff });
    }
    return HttpResponse.json({ error: 'စကားဝှက် မမှန်ပါ' }, { status: 401 });
  }),

  http.post('/api/auth/logout', () => {
    return HttpResponse.json({ ok: true });
  }),

  http.get('/api/auth/csrf', () => {
    return new HttpResponse(null, {
      status: 204,
      headers: { 'Set-Cookie': 're_csrf=testtoken123; Path=/; HttpOnly' },
    });
  }),

  // Settings
  http.get('/api/settings', () => {
    return HttpResponse.json({ settings: mockSettings });
  }),

  http.put('/api/settings', async ({ request }) => {
    const body = await request.json();
    return HttpResponse.json({ ok: true, settings: { ...mockSettings, ...body } });
  }),

  // Dashboard
  http.get('/api/admin/dashboard', () => {
    return HttpResponse.json(mockDashboardData);
  }),

  http.get('/api/admin/inquiries/new-count', () => {
    return HttpResponse.json({ count: 3 });
  }),

  // Properties
  http.get('/api/properties', ({ request }) => {
    const url = new URL(request.url);
    const page = parseInt(url.searchParams.get('page') || '1');
    const limit = parseInt(url.searchParams.get('limit') || url.searchParams.get('per_page') || '20');
    const search = url.searchParams.get('search') || '';

    let filtered = mockProperties;
    if (search) {
      filtered = mockProperties.filter(p =>
        p.title.toLowerCase().includes(search.toLowerCase()) ||
        p.code.toLowerCase().includes(search.toLowerCase())
      );
    }

    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return HttpResponse.json({
      items,
      total: filtered.length,
      page,
      limit,
    });
  }),

  http.get('/api/properties/:id', ({ params }) => {
    const prop = mockProperties.find(p => p.id === parseInt(params.id));
    if (!prop) return HttpResponse.json({ error: 'Not found' }, { status: 404 });
    return HttpResponse.json({ property: prop, media: [] });
  }),

  // Users
  http.get('/api/admin/users', () => {
    return HttpResponse.json({ items: mockUsers });
  }),

  http.post('/api/admin/users', async ({ request }) => {
    const body = await request.json();
    return HttpResponse.json({ user: { id: 4, ...body, permissions: [] } });
  }),

  // Groups
  http.get('/api/admin/groups', () => {
    return HttpResponse.json({ items: mockGroups });
  }),

  // Locations
  http.get('/api/locations', () => {
    return HttpResponse.json({
      regions: ['ရန်ကုန်', 'မန္တလေး', 'ဧရာဝတီ'],
      townships: [
        { name: 'လှိုင်', region: 'ရန်ကုန်' },
        { name: 'သန်လျင်', region: 'ရန်ကုန်' },
        { name: 'မဟာအောင်မြေ', region: 'ရန်ကုန်' },
      ],
    });
  }),

  // Agents
  http.get('/api/agents', () => {
    return HttpResponse.json({
      agents: [
        { id: 1, name: 'ကိုမောင်', phone: '0944444444', active: true },
      ],
    });
  }),

  // Reports
  http.get('/api/reports/breakdown', () => {
    return HttpResponse.json({
      byType: [{ type: 'house', count: 1 }, { type: 'land', count: 1 }, { type: 'condo', count: 1 }],
      byPurpose: [{ purpose: 'sale', count: 2 }, { purpose: 'rent', count: 1 }],
      byTownship: [{ township: 'လှိုင်', count: 1 }, { township: 'သန်လျင်', count: 1 }],
    });
  }),

  // Announcements
  http.get('/api/announcements', () => {
    return HttpResponse.json({
      items: [
        { id: 1, title: 'အသစ်ကြေညာချက်', message: 'စမ်းသပ်ချက်', placement: 'banner', active: true },
      ],
    });
  }),

  // Knowledge
  http.get('/api/knowledge', () => {
    return HttpResponse.json({ items: [] });
  }),

  // Chatbot FAQs
  http.get('/api/chatbot-faqs', () => {
    return HttpResponse.json({ items: [] });
  }),

  // Backup
  http.get('/api/backup/list', () => {
    return HttpResponse.json({ backups: [] });
  }),

  // Sessions
  http.get('/api/sessions', () => {
    return HttpResponse.json({ sessions: [] });
  }),

  // History
  http.get('/api/admin/history', () => {
    return HttpResponse.json({ items: [] });
  }),

  // Sales stats
  http.get('/api/sales-stats', () => {
    return HttpResponse.json({ stats: [] });
  }),

  // Testimonials
  http.get('/api/testimonials', () => {
    return HttpResponse.json({ items: [] });
  }),

  // Help
  http.get('/api/help', () => {
    return HttpResponse.json({ content: '' });
  }),

  // Maps
  http.get('/api/maps/layers', () => {
    return HttpResponse.json({ layers: [] });
  }),

  // Boundaries
  http.get('/api/boundaries', () => {
    return HttpResponse.json({ boundaries: null });
  }),
];

export { mockUser, mockStaff, mockProperties, mockSettings, mockDashboardData, mockUsers, mockGroups };
