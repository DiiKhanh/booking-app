import { apiClient, mapApiList } from "./api";
import type { Hotel, HotelStatus, PendingHotel } from "@/types/hotel.types";
import type { User, UserRole } from "@/types/user.types";
import type { ApiListResponse, ApiResponse, PaginatedResponse } from "@/types/api.types";

interface PendingHotelResponse {
  id: number;
  name: string;
  address: string;
  city: string;
  country: string;
  star_rating: number;
  owner_id: string;
  images?: string[] | null;
  amenities?: string[] | null;
  created_at: string;
}

interface AdminUserResponse {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export const adminService = {
  // Hotel management
  getPendingHotels: (params?: { page?: number; limit?: number }) =>
    apiClient
      .get<ApiListResponse<PendingHotelResponse>>("/admin/hotels/pending", { params })
      .then(({ data }) => mapApiList(data, (hotel): PendingHotel => ({
        id: String(hotel.id),
        name: hotel.name,
        address: hotel.address,
        city: hotel.city,
        country: hotel.country,
        starRating: hotel.star_rating,
        ownerId: hotel.owner_id,
        photos: hotel.images ?? [],
        amenities: hotel.amenities ?? [],
        createdAt: hotel.created_at,
      }))),

  getAllHotels: (params?: { page?: number; limit?: number; search?: string; status?: HotelStatus }) =>
    apiClient
      .get<PaginatedResponse<Hotel>>("/admin/hotels", { params })
      .then((r) => r.data),

  getHotel: (id: string) =>
    apiClient.get<ApiResponse<Hotel>>(`/admin/hotels/${id}`).then((r) => r.data),

  approveHotel: (id: string) =>
    apiClient
      .put<ApiResponse<Hotel>>(`/admin/hotels/${id}/approve`)
      .then((r) => r.data),

  rejectHotel: (id: string, reason: string) =>
    apiClient
      .put<ApiResponse<Hotel>>(`/admin/hotels/${id}/reject`, { reason })
      .then((r) => r.data),

  // User management
  getUsers: (params?: { page?: number; limit?: number; search?: string; role?: UserRole }) =>
    apiClient
      .get<ApiListResponse<AdminUserResponse>>("/admin/users", { params })
      .then(({ data }) => mapApiList(data, (user): User => ({
        id: user.id,
        name: user.full_name.trim() || "Unnamed user",
        email: user.email,
        role: user.role,
        createdAt: user.created_at,
      }))),

  getUser: (id: string) =>
    apiClient.get<ApiResponse<User>>(`/admin/users/${id}`).then((r) => r.data),

  updateUserRole: (id: string, role: UserRole) =>
    apiClient
      .put<ApiResponse<User>>(`/admin/users/${id}/role`, { role })
      .then((r) => r.data),

  banUser: (id: string) =>
    apiClient
      .put<ApiResponse<User>>(`/admin/users/${id}/ban`)
      .then((r) => r.data),

  unbanUser: (id: string) =>
    apiClient
      .put<ApiResponse<User>>(`/admin/users/${id}/unban`)
      .then((r) => r.data),
};
