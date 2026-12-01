import { apiClient } from "./api";
import { API } from "@/constants/api";
import type { Hotel, Room, HotelSearchParams, ApiResponse, PaginationMeta } from "@/types";

interface HotelResponse {
  id: number;
  owner_id: string;
  name: string;
  location: string;
  address: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  amenities?: string[] | null;
  images?: string[] | null;
  star_rating?: number | null;
  status: Hotel["status"];
  description: string;
  created_at: string;
  updated_at: string;
}

interface RoomResponse {
  id: number;
  hotel_id: number;
  name: string;
  description: string;
  capacity: number;
  price_per_night?: number | null;
  amenities?: string[] | null;
  images?: string[] | null;
  is_active: boolean;
}

type HotelSearchResponse = Omit<ApiResponse<readonly HotelResponse[]>, "meta"> & {
  meta?: Omit<PaginationMeta, "totalPages"> & { pages: number };
};

function mapHotel(hotel: HotelResponse): Hotel {
  return {
    id: String(hotel.id),
    ownerId: hotel.owner_id,
    name: hotel.name,
    description: hotel.description,
    address: hotel.address,
    city: hotel.city || hotel.location,
    country: hotel.country,
    latitude: hotel.latitude,
    longitude: hotel.longitude,
    amenities: hotel.amenities ?? [],
    images: hotel.images ?? [],
    starRating: hotel.star_rating || undefined,
    status: hotel.status,
    createdAt: hotel.created_at,
    updatedAt: hotel.updated_at,
  };
}

export const hotelService = {
  async search(params: HotelSearchParams): Promise<ApiResponse<readonly Hotel[]>> {
    const { data: result } = await apiClient.get<HotelSearchResponse>(
      API.HOTELS.SEARCH,
      {
        params: {
          q: params.query?.trim() || undefined,
          lat: params.latitude,
          lng: params.longitude,
          radius: params.radius,
          price_min: params.priceMin,
          price_max: params.priceMax,
          amenities: params.amenities?.join(",") || undefined,
          check_in: params.checkIn,
          check_out: params.checkOut,
          guests: params.guests,
          page: params.page,
          limit: params.limit,
          sort: params.sortBy === "rating" ? undefined : params.sortBy,
        },
      },
    );
    if (!result.success || !result.data) throw new Error("Hotel search failed");

    const meta = result.meta;
    return {
      success: true,
      data: result.data.map(mapHotel),
      error: null,
      meta: meta && { total: meta.total, page: meta.page, limit: meta.limit, totalPages: meta.pages },
    };
  },

  async getById(id: string): Promise<Hotel> {
    const { data: result } = await apiClient.get<ApiResponse<HotelResponse>>(API.HOTELS.DETAIL(id));
    if (!result.success || !result.data) throw new Error("Hotel details unavailable");
    return mapHotel(result.data);
  },

  async getRooms(hotelId: string, checkIn?: string, checkOut?: string): Promise<readonly Room[]> {
    const { data: result } = await apiClient.get<ApiResponse<readonly RoomResponse[]>>(
      API.HOTELS.ROOMS(hotelId),
      { params: { start_date: checkIn, end_date: checkOut } },
    );
    if (!result.success || !result.data) throw new Error("Rooms unavailable");

    return result.data.map((room) => ({
      id: String(room.id),
      hotelId: String(room.hotel_id),
      name: room.name,
      description: room.description,
      capacity: room.capacity,
      pricePerNight: typeof room.price_per_night === "number" && Number.isFinite(room.price_per_night)
        ? room.price_per_night : undefined,
      // The payment service creates charges in USD. RoomResponse has no currency field.
      currency: "USD",
      images: room.images ?? [],
      amenities: room.amenities ?? [],
      isActive: room.is_active,
    }));
  },
};
