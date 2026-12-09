// Sample dashboard data — replaced by real API feeds as modules are ported.

export interface MonthlyPoint {
  month: string;
  revenue: number;
  orders: number;
  jobs: number;
}

export const MONTHLY: MonthlyPoint[] = [
  { month: 'Jan', revenue: 182000, orders: 46, jobs: 31 },
  { month: 'Feb', revenue: 214500, orders: 52, jobs: 38 },
  { month: 'Mar', revenue: 198300, orders: 49, jobs: 35 },
  { month: 'Apr', revenue: 246800, orders: 61, jobs: 44 },
  { month: 'May', revenue: 231200, orders: 57, jobs: 41 },
  { month: 'Jun', revenue: 268400, orders: 66, jobs: 48 },
];

export interface ActivityItem {
  id: number;
  actor: string;
  action: string;
  target: string;
  time: string;
  tone: 'success' | 'warning' | 'info';
}

export const RECENT_ACTIVITY: ActivityItem[] = [
  { id: 1, actor: 'admin', action: 'approved', target: 'Invoice INV-1042', time: '12 min ago', tone: 'success' },
  { id: 2, actor: 'accountant', action: 'posted', target: 'Journal JV-0871', time: '38 min ago', tone: 'info' },
  { id: 3, actor: 'sales', action: 'created', target: 'Quotation QT-2207', time: '1 hr ago', tone: 'info' },
  { id: 4, actor: 'admin', action: 'reversed', target: 'Voucher PV-0093', time: '2 hrs ago', tone: 'warning' },
  { id: 5, actor: 'sales', action: 'updated', target: 'Delivery Challan DC-0511', time: '3 hrs ago', tone: 'info' },
];

export const KPIS = [
  { label: 'Revenue (MTD)', value: 'PKR 268.4k', delta: '+12.4%', tone: 'success' as const },
  { label: 'Open Orders', value: '66', delta: '+8 this week', tone: 'info' as const },
  { label: 'Jobs in Production', value: '48', delta: '6 delayed', tone: 'warning' as const },
  { label: 'Outstanding Receivables', value: 'PKR 1.24M', delta: '-3.1%', tone: 'info' as const },
];

export const QUICK_ACTIONS = [
  { label: 'New Quotation', href: '/quotations/new' },
  { label: 'New Voucher', href: '/vouchers/new' },
  { label: 'New Job Card', href: '/job-cards/new' },
  { label: 'Users', href: '/users' },
];
