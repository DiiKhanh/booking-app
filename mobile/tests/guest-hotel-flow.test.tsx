import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";

import HotelDetailScreen from "@/app/(guest)/(home)/hotel/[id]";
import SearchScreen from "@/app/(guest)/(search)";
import { apiClient } from "@/services/api";
import { useSearchStore } from "@/stores/search.store";

import { hotelResponse, roomResponse } from "./fixtures/hotels";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "1" }),
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "View" }));
jest.mock("moti", () => ({ MotiView: "View" }));
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: "View" },
  FadeIn: {},
  FadeInDown: { delay: () => ({ duration: () => ({}) }), duration: () => ({}) },
}));

function renderGuestScreen(component: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{component}</QueryClientProvider>);
}

beforeEach(() => {
  useSearchStore.setState(useSearchStore.getInitialState());
  mockPush.mockClear();
});
afterEach(() => jest.restoreAllMocks());

test("shows loading, then lets the Guest retry a failed destination search", async () => {
  const get = jest.spyOn(apiClient, "get")
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce({ data: { success: true, data: [], error: null } });
  renderGuestScreen(<SearchScreen />);

  fireEvent.press(screen.getByText("Da Nang"));
  expect(screen.getByText("Searching...")).toBeOnTheScreen();
  expect(screen.queryByText("Grand Palace Hotel")).toBeNull();
  expect(await screen.findByText("Couldn’t load hotels")).toBeOnTheScreen();
  expect(screen.queryByText("No hotels found")).toBeNull();

  fireEvent.press(screen.getByText("Try again"));
  expect(await screen.findByText("No hotels found")).toBeOnTheScreen();
  expect(get).toHaveBeenCalledTimes(2);
});

test("submits a hotel name and opens the result using its real ID", async () => {
  const get = jest.spyOn(apiClient, "get").mockResolvedValue({
    data: { success: true, data: [hotelResponse], error: null },
  });
  renderGuestScreen(<SearchScreen />);

  const input = screen.getByPlaceholderText("Destinations, hotels...");
  fireEvent.changeText(input, "Lantern House");
  expect(get).not.toHaveBeenCalled();
  fireEvent(input, "submitEditing");

  const hotel = await screen.findByText("Lantern House");
  expect(screen.queryByText("/night")).toBeNull();
  fireEvent.press(hotel);
  expect(mockPush).toHaveBeenCalledWith("/(guest)/(home)/hotel/1");
});

test("renders Hotel details and a nightly rate from an active Room", async () => {
  jest.spyOn(apiClient, "get")
    .mockResolvedValueOnce({ data: { success: true, data: hotelResponse, error: null } })
    .mockResolvedValueOnce({ data: { success: true, data: [roomResponse], error: null } });
  renderGuestScreen(<HotelDetailScreen />);

  expect(await screen.findByText("Lantern House")).toBeOnTheScreen();
  expect(await screen.findByText("River View King")).toBeOnTheScreen();
  expect(screen.getAllByText("$129")).toHaveLength(2);
  fireEvent.press(screen.getByText("Book Now"));
  expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({
    pathname: "/(guest)/(home)/booking/13",
    params: expect.objectContaining({ hotelId: "1", pricePerNight: "129" }),
  }));
});

test("omits Hotel pricing when a response has no Rooms", async () => {
  jest.spyOn(apiClient, "get")
    .mockResolvedValueOnce({ data: { success: true, data: hotelResponse, error: null } })
    .mockResolvedValueOnce({ data: { success: true, data: [], error: null } });
  renderGuestScreen(<HotelDetailScreen />);

  expect(await screen.findByText("No rooms listed")).toBeOnTheScreen();
  expect(screen.queryByText("From")).toBeNull();
  expect(screen.queryByText("Select Room")).toBeNull();
});
