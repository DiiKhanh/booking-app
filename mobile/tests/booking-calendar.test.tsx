import { fireEvent, render, screen, within } from "@testing-library/react-native";

import BookingFormScreen from "@/app/(guest)/(home)/booking/[roomId]";

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ roomId: "13" }),
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("moti", () => ({ MotiView: "View" }));

afterEach(() => jest.useRealTimers());

test("lays out a 31-day month starting on Saturday and exposes date states", () => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 7, 2, 12));
  render(<BookingFormScreen />);
  fireEvent.press(screen.getByText("Check-in"));

  const weeks = screen.getAllByTestId("calendar-week");
  expect(weeks.map((week) => within(week).getAllByRole("button").length)).toEqual([1, 7, 7, 7, 7, 2]);
  const blanks = within(weeks[0]!).getAllByTestId("calendar-blank");
  const saturday = within(weeks[0]!).getByRole("button", { name: "Saturday, August 1, 2026" });
  expect(blanks).toHaveLength(6);
  expect(blanks[5]).toHaveStyle({ flexBasis: `${100 / 7}%` });
  expect(saturday).toHaveStyle({ flexBasis: `${100 / 7}%` });
  expect(saturday).toBeDisabled();
  expect(screen.getByRole("button", { name: "Monday, August 3, 2026", selected: true })).toBeEnabled();

  fireEvent.press(screen.getByRole("button", { name: "Tuesday, August 4, 2026" }));
  expect(screen.getByRole("button", { name: "Tuesday, August 4, 2026", selected: true })).toBeEnabled();
  expect(screen.getByText("Select check-out date")).toBeOnTheScreen();
});

test("lays out a 28-day February in four complete weeks", () => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 1, 1, 12));
  render(<BookingFormScreen />);
  fireEvent.press(screen.getByText("Check-in"));

  const weeks = screen.getAllByTestId("calendar-week");
  expect(weeks.map((week) => within(week).getAllByRole("button").length)).toEqual([7, 7, 7, 7]);
  expect(screen.queryByTestId("calendar-blank")).toBeNull();
  expect(within(weeks[3]!).getByRole("button", { name: "Saturday, February 28, 2026" })).toBeEnabled();
});
