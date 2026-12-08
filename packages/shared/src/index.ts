export type CompanyId = number;

export interface HealthStatus {
  status: 'ok' | 'error';
  timestamp: string;
  uptime: number;
}

export interface ApiError {
  code: string;
  message: string;
}
