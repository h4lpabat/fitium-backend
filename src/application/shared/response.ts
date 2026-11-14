export interface ApiResponse<T = unknown> {
  success: boolean;
  statusCode: number;
  code: string;
  message: string;
  data?: T;
  details?: unknown;
  timestamp: string;
  path: string;
}
