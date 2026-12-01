import { apiClient } from "@/services/api";
import { hotelService } from "@/services/hotel.service";

import { hotelResponse, roomResponse } from "./fixtures/hotels";

afterEach(() => jest.restoreAllMocks());

test.each(["Da Nang", "Lantern House"])("sends a text search for %s and maps its results", async (query) => {
  const get = jest.spyOn(apiClient, "get").mockResolvedValue({
    data: { success: true, data: [hotelResponse], error: null },
  });

  const results = await hotelService.search({ query: ` ${query} `, amenities: ["WiFi", "Pool"] });

  expect(get).toHaveBeenCalledWith("/hotels/search", {
    params: expect.objectContaining({ q: query, amenities: "WiFi,Pool" }),
  });
  expect(results.data).toEqual([expect.objectContaining({ id: "1", name: "Lantern House", starRating: 4 })]);
});

test("maps Go Hotel and Room responses with absent hotel pricing and review data", async () => {
  jest.spyOn(apiClient, "get")
    .mockResolvedValueOnce({ data: { success: true, data: hotelResponse, error: null } })
    .mockResolvedValueOnce({ data: { success: true, data: [roomResponse], error: null } });

  const hotel = await hotelService.getById("1");
  expect(hotel).toMatchObject({
    id: "1",
    ownerId: hotelResponse.owner_id,
    starRating: 4,
    createdAt: hotelResponse.created_at,
    images: [],
    amenities: [],
  });
  expect(hotel.priceRange).toBeUndefined();
  expect(hotel.reviewCount).toBeUndefined();

  await expect(hotelService.getRooms("1")).resolves.toEqual([expect.objectContaining({
    id: "13", hotelId: "1", pricePerNight: 129, currency: "USD", isActive: true,
    images: [], amenities: [],
  })]);
});
