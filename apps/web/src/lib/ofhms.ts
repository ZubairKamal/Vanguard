// Typed data service for the OFHMS dashboard clone.
// Every number/label rendered by dashboard components comes from here so the
// mock data can be swapped for real API calls without touching components.

export type ModuleId =
  | 'dashboard'
  | 'sales'
  | 'purchase'
  | 'inventory'
  | 'finance'
  | 'hr'
  | 'projects'
  | 'reports';

export interface TopModule {
  id: ModuleId;
  label: string;
}

export interface SidebarItem {
  label: string;
  icon: string; // lucide icon name key resolved by the sidebar
  href?: string;
  dividerBefore?: boolean;
}

export interface Kpi {
  id: string;
  label: string;
  value: string;
  growthPct: number;
  icon: 'banknote' | 'cart' | 'users' | 'piggy';
  tint: 'blue' | 'orange' | 'green' | 'purple';
  spark: number[];
}

export interface SalesPoint {
  label: string;
  revenue: number;
  orders: number;
}

export interface GaugeData {
  percent: number;
  label: string;
  growth: string;
}

export interface QuickAction {
  id: string;
  label: string;
  icon: 'file-text' | 'shopping-cart' | 'user-plus' | 'bar-chart';
  tint: 'blue' | 'orange' | 'green' | 'purple';
}

export interface Activity {
  id: number;
  icon: 'check' | 'truck' | 'user' | 'file' | 'alert';
  tint: 'green' | 'blue' | 'purple' | 'orange' | 'red';
  text: string;
  time: string;
}

export interface InventoryStat {
  label: string;
  count: number;
  tone: 'green' | 'amber' | 'red';
}

export interface Task {
  id: number;
  title: string;
  time: string;
  priority: 'high' | 'medium' | 'low';
  done: boolean;
}

export const TOP_MODULES: TopModule[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'sales', label: 'Sales' },
  { id: 'purchase', label: 'Purchase' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'finance', label: 'Finance' },
  { id: 'hr', label: 'HR' },
  { id: 'projects', label: 'Projects' },
  { id: 'reports', label: 'Reports' },
];

const SIDEBAR_MENUS: Record<ModuleId, SidebarItem[]> = {
  dashboard: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Sales', icon: 'shopping-cart' },
    { label: 'Customers', icon: 'users', href: '/customers' },
    { label: 'Quotations', icon: 'file-text', href: '/quotations' },
    { label: 'Sales Orders', icon: 'clipboard-list', href: '/sales-orders' },
    { label: 'Challans', icon: 'package-check', href: '/delivery-challans' },
    { label: 'Invoices', icon: 'receipt', href: '/invoices' },
    { label: 'Sales Returns', icon: 'rotate-ccw' },
    { label: 'WhatsApp Reminders', icon: 'message-circle', href: '/whatsapp' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  sales: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Customers', icon: 'users', href: '/customers' },
    { label: 'Quotations', icon: 'file-text', href: '/quotations' },
    { label: 'Sales Orders', icon: 'clipboard-list', href: '/sales-orders' },
    { label: 'Challans', icon: 'package-check', href: '/delivery-challans' },
    { label: 'Invoices', icon: 'receipt', href: '/invoices' },
    { label: 'Sales Returns', icon: 'rotate-ccw' },
    { label: 'WhatsApp Reminders', icon: 'message-circle', href: '/whatsapp' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  purchase: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Vendors', icon: 'truck', href: '/vendors' },
    { label: 'Purchase Orders', icon: 'shopping-bag' },
    { label: 'Goods Received', icon: 'package-check' },
    { label: 'Purchase Invoices', icon: 'receipt' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  inventory: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Items', icon: 'package', href: '/items' },
    { label: 'Supplies', icon: 'boxes', href: '/supplies' },
    { label: 'Stock Levels', icon: 'warehouse', href: '/stock' },
    { label: 'Stock Movements', icon: 'arrow-left-right', href: '/stock-movements' },
    { label: 'Warehouses', icon: 'warehouse' },
    { label: 'Transfers', icon: 'arrow-left-right' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  finance: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Vouchers', icon: 'book-open', href: '/vouchers' },
    { label: 'Journal', icon: 'notebook-pen', href: '/journal-entries' },
    { label: 'Receivables', icon: 'hand-coins', href: '/receivables' },
    { label: 'Special Journals', icon: 'notebook-tabs', href: '/special-journals' },
    { label: 'Ledger', icon: 'scale', href: '/ledger' },
    { label: 'Chart of Accounts', icon: 'list-tree', href: '/accounts' },
    { label: 'Banking', icon: 'landmark' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  hr: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Employees', icon: 'user-round', href: '/employees' },
    { label: 'Departments', icon: 'landmark', href: '/departments' },
    { label: 'Shift Slabs', icon: 'notebook-tabs', href: '/shift-slabs' },
    { label: 'Attendance', icon: 'clock', href: '/attendance' },
    { label: 'Loans', icon: 'hand-coins', href: '/employee-loans' },
    { label: 'Payroll', icon: 'wallet', href: '/payroll' },
    { label: 'Leave', icon: 'calendar-off' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  projects: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'Job Board', icon: 'kanban', href: '/job-board' },
    { label: 'Ask Assistant', icon: 'message-circle-question', href: '/assistant' },
    { label: 'Job Cards', icon: 'id-card', href: '/job-cards' },
    { label: 'Print Jobs', icon: 'printer' },
    { label: 'Machines', icon: 'cog' },
    { label: 'Delays', icon: 'timer' },
    { label: 'Reports', icon: 'bar-chart-3', dividerBefore: true },
  ],
  reports: [
    { label: 'Dashboard', icon: 'layout-dashboard', href: '/dashboard' },
    { label: 'All Reports', icon: 'bar-chart-3', href: '/reports' },
  ],
};

const SETTINGS_ITEMS: SidebarItem[] = [
  { label: 'User Management', icon: 'users', href: '/users' },
  { label: 'Roles & Permissions', icon: 'shield-check', href: '/roles' },
  { label: 'Audit Logs', icon: 'scroll-text', href: '/audit-logs' },
  { label: 'My Security', icon: 'key-round', href: '/profile' },
  { label: 'Settings', icon: 'settings' },
  { label: 'Help & Support', icon: 'life-buoy' },
];

export const KPIS: Kpi[] = [
  {
    id: 'revenue',
    label: 'Total Revenue',
    value: 'PKR 485,250',
    growthPct: 20.1,
    icon: 'banknote',
    tint: 'blue',
    spark: [12, 18, 14, 22, 19, 28, 24, 32, 30, 38, 36, 44],
  },
  {
    id: 'orders',
    label: 'Total Orders',
    value: '1,284',
    growthPct: 12.5,
    icon: 'cart',
    tint: 'orange',
    spark: [8, 12, 10, 16, 14, 20, 18, 24, 22, 26, 24, 30],
  },
  {
    id: 'customers',
    label: 'Total Customers',
    value: '342',
    growthPct: 8.2,
    icon: 'users',
    tint: 'green',
    spark: [5, 9, 8, 12, 11, 15, 14, 18, 17, 20, 19, 24],
  },
  {
    id: 'profit',
    label: 'Total Profit',
    value: 'PKR 128,940',
    growthPct: 15.7,
    icon: 'piggy',
    tint: 'purple',
    spark: [6, 10, 9, 14, 12, 17, 15, 21, 19, 24, 23, 28],
  },
];

export const SALES_RANGES = ['This Month', 'Last 3 Months', 'Last 6 Months'] as const;
export type SalesRange = (typeof SALES_RANGES)[number];

const SALES_SERIES: Record<SalesRange, SalesPoint[]> = {
  'This Month': [
    { label: 'W1', revenue: 62000, orders: 180 },
    { label: 'W2', revenue: 78000, orders: 220 },
    { label: 'W3', revenue: 91000, orders: 260 },
    { label: 'W4', revenue: 84000, orders: 240 },
  ],
  'Last 3 Months': [
    { label: 'Apr', revenue: 210000, orders: 620 },
    { label: 'May', revenue: 245000, orders: 700 },
    { label: 'Jun', revenue: 268000, orders: 760 },
  ],
  'Last 6 Months': [
    { label: 'Jan', revenue: 182000, orders: 540 },
    { label: 'Feb', revenue: 214000, orders: 610 },
    { label: 'Mar', revenue: 198000, orders: 580 },
    { label: 'Apr', revenue: 231000, orders: 660 },
    { label: 'May', revenue: 246000, orders: 710 },
    { label: 'Jun', revenue: 268000, orders: 760 },
  ],
};

export const GAUGE: GaugeData = {
  percent: 92,
  label: 'Business Performance',
  growth: '+8.4% vs last quarter',
};

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'invoice', label: 'New Invoice', icon: 'file-text', tint: 'blue' },
  { id: 'purchase', label: 'New Purchase', icon: 'shopping-cart', tint: 'orange' },
  { id: 'employee', label: 'Add Employee', icon: 'user-plus', tint: 'green' },
  { id: 'report', label: 'Create Report', icon: 'bar-chart', tint: 'purple' },
];

export const ACTIVITIES: Activity[] = [
  { id: 1, icon: 'check', tint: 'green', text: 'Invoice #INV-1042 approved by admin', time: '5 min ago' },
  { id: 2, icon: 'truck', tint: 'blue', text: 'Delivery challan DC-0511 dispatched', time: '22 min ago' },
  { id: 3, icon: 'user', tint: 'purple', text: 'New customer "Metro Print Co" added', time: '1 hr ago' },
  { id: 4, icon: 'file', tint: 'orange', text: 'Quotation QT-2207 converted to order', time: '2 hrs ago' },
  { id: 5, icon: 'alert', tint: 'red', text: 'Job card JC-031 delayed by 1 day', time: '3 hrs ago' },
];

export const INVENTORY: InventoryStat[] = [
  { label: 'In Stock', count: 128, tone: 'green' },
  { label: 'Low Stock', count: 34, tone: 'amber' },
  { label: 'Out of Stock', count: 9, tone: 'red' },
];

export const TASKS: Task[] = [
  { id: 1, title: 'Review pending purchase orders', time: '10:30 AM', priority: 'high', done: false },
  { id: 2, title: 'Approve invoice batch #104', time: '12:00 PM', priority: 'medium', done: false },
  { id: 3, title: 'Update inventory counts', time: '02:30 PM', priority: 'low', done: false },
  { id: 4, title: 'Payroll review for June', time: '04:00 PM', priority: 'high', done: true },
  { id: 5, title: 'Send monthly report to management', time: '05:30 PM', priority: 'medium', done: false },
];

export const NOTIFICATION_COUNT = 3;

// ---- async accessors (swap for API calls later) ----

const delay = () => new Promise((r) => setTimeout(r, 50));

export async function getTopModules(): Promise<TopModule[]> {
  await delay();
  return TOP_MODULES;
}

export async function getSidebarMenu(module: ModuleId): Promise<SidebarItem[]> {
  await delay();
  return SIDEBAR_MENUS[module];
}

export async function getSidebarFooter(): Promise<SidebarItem[]> {
  await delay();
  return SETTINGS_ITEMS;
}

export async function getKpis(): Promise<Kpi[]> {
  await delay();
  return KPIS;
}

export async function getSalesSeries(range: SalesRange): Promise<SalesPoint[]> {
  await delay();
  return SALES_SERIES[range];
}

export async function getGauge(): Promise<GaugeData> {
  await delay();
  return GAUGE;
}

export async function getQuickActions(): Promise<QuickAction[]> {
  await delay();
  return QUICK_ACTIONS;
}

export async function getActivities(): Promise<Activity[]> {
  await delay();
  return ACTIVITIES;
}

export async function getInventory(): Promise<InventoryStat[]> {
  await delay();
  return INVENTORY;
}

export async function getTasks(): Promise<Task[]> {
  await delay();
  return TASKS;
}
