import { differenceInCalendarDays, parseISO } from "date-fns";
import { apiClient, mapApiList } from "./api";
import type { Booking, BookingFilters, BookingListItem, BookingListStatus } from "@/types/booking.types";
import type { ApiListResponse, ApiResponse } from "@/types/api.types";

interface BookingListResponse {
  id: number;
  user_id: string;
  room_id: number;
  start_date: string;
  end_date: string;
  total_price: number;
  status: BookingListStatus;
  created_at: string;
  guest_name?: string;
  guest_email?: string;
  hotel_name?: string;
  room_name?: string;
}

function mapBooking(booking: BookingListResponse): BookingListItem {
  // Both endpoints describe stay dates, even when serialized as UTC timestamps.
  const checkIn = booking.start_date.slice(0, 10);
  const checkOut = booking.end_date.slice(0, 10);
  return {
    id: String(booking.id),
    roomId: String(booking.room_id),
    hotelName: booking.hotel_name ?? "",
    roomName: booking.room_name || `Room #${booking.room_id}`,
    guest: {
      id: booking.user_id,
      name: booking.guest_name?.trim() || `Guest ${booking.user_id}`,
      email: booking.guest_email,
    },
    checkIn,
    checkOut,
    nights: differenceInCalendarDays(parseISO(checkOut), parseISO(checkIn)),
    totalAmount: booking.total_price,
    status: booking.status,
    createdAt: booking.created_at,
  };
}

export const bookingService = {
  getOwnerBookings: (filters?: BookingFilters) =>
    apiClient
      .get<ApiListResponse<BookingListResponse>>("/owner/bookings", {
        params: filters,
      })
      .then(({ data }) => mapApiList(data, mapBooking)),

  getReservation: (id: string) =>
    apiClient
      .get<ApiResponse<Booking>>(`/bookings/${id}`)
      .then((r) => r.data),

  updateStatus: (id: string, status: string) =>
    apiClient
      .put<ApiResponse<Booking>>(`/bookings/${id}/status`, { status })
      .then((r) => r.data),

  // Admin
  getAllBookings: (filters?: BookingFilters) =>
    apiClient
      .get<ApiListResponse<BookingListResponse>>("/admin/bookings", { params: filters })
      .then(({ data }) => mapApiList(data, mapBooking)),

  getBooking: (id: string) =>
    apiClient
      .get<ApiResponse<Booking>>(`/admin/bookings/${id}`)
      .then((r) => r.data),
};
