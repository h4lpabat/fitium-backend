export interface ApiErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
}

export class ApiResponse<T = null> {
  private constructor(
    public readonly success: boolean,
    public readonly data: T | null,
    public readonly error: ApiErrorBody | null,
    public readonly timestamp: string,
  ) {}

  static ok<T>(data: T): ApiResponse<T> {
    return new ApiResponse<T>(true, data, null, new Date().toISOString());
  }

  static fail<T>(error: ApiErrorBody): ApiResponse<null> {
    return new ApiResponse<null>(false, null, error, new Date().toISOString());
  }
}
