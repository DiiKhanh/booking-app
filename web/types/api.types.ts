export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: string | null;
  message?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export type ApiListResponse<T> =
  | { success: true; data: T[]; meta: { total: number; page: number; limit: number; pages: number } }
  | { success: false; error: string };
