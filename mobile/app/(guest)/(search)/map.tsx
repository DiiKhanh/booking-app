import { useState, useRef, useCallback } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
// @ts-ignore — react-native-map-clustering v4 types may conflict with React 19
import MapView, { type Region } from "react-native-map-clustering";
import RNMapView, { Marker } from "react-native-maps";
import Animated, {
  FadeInUp,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { useSearch } from "@/hooks/useSearch";
import { useSearchHotels } from "@/hooks/useHotels";
import { formatCurrency } from "@/utils/format";
import type { Hotel } from "@/types";

const INITIAL_REGION: Region = {
  latitude: 14.0583,
  longitude: 108.2772,
  latitudeDelta: 10,
  longitudeDelta: 10,
};

function PriceMarker({
  price,
  currency,
  selected,
}: {
  price: number;
  currency: string;
  selected: boolean;
}) {
  const scale = useSharedValue(1);
  scale.value = withSpring(selected ? 1.15 : 1, {
    damping: 12,
    stiffness: 200,
  });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animatedStyle}>
      <View
        className="rounded-full px-3 py-1.5 items-center justify-center"
        style={{
          backgroundColor: selected ? "#B8860B" : "#1A3A6B",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.25,
          shadowRadius: 4,
          elevation: 4,
        }}
      >
        <Text
          className="text-xs text-white"
          style={{ fontFamily: "DMSans-Bold" }}
        >
          {formatCurrency(price, currency)}
        </Text>
      </View>
    </Animated.View>
  );
}

function HotelPreviewCard({
  hotel,
  onView,
  onClose,
}: {
  hotel: Hotel;
  onView: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View
      entering={FadeInUp.duration(300)}
      exiting={FadeOutDown.duration(200)}
      className="absolute left-4 right-4 bg-white rounded-2xl overflow-hidden"
      style={{
        bottom: insets.bottom + 80,
        shadowColor: "#0F172A",
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.1,
        shadowRadius: 16,
        elevation: 8,
      }}
    >
      <View className="flex-row">
        <View className="h-24 w-24 items-center justify-center bg-neutral-200">
          <Ionicons name="image-outline" size={28} color="#CBD5E1" />
        </View>
        <View className="flex-1 p-4">
          <Text
            className="text-sm text-neutral-900"
            style={{ fontFamily: "PlusJakartaSans-SemiBold" }}
            numberOfLines={1}
          >
            {hotel.name}
          </Text>
          <Text className="mt-1 text-xs text-neutral-500">{hotel.city}</Text>
          {hotel.priceRange && (
            <Text className="mt-2 text-base" style={{ fontFamily: "DMSans-Bold", color: "#B8860B" }}>
              {formatCurrency(hotel.priceRange.min, hotel.priceRange.currency)}/night
            </Text>
          )}
        </View>
        <TouchableOpacity
          onPress={onClose}
          className="absolute right-3 top-3 h-6 w-6 items-center justify-center"
        >
          <Ionicons name="close" size={18} color="#94A3B8" />
        </TouchableOpacity>
      </View>

      <View className="flex-row gap-3 px-4 pb-4">
        <TouchableOpacity
          onPress={onView}
          className="flex-1 items-center justify-center rounded-xl border border-neutral-200 py-2.5"
        >
          <Text
            className="text-sm"
            style={{ fontFamily: "Inter-Medium", color: "#1A3A6B" }}
          >
            View Details
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onView}
          className="flex-1 items-center justify-center rounded-xl py-2.5"
          style={{ backgroundColor: "#B8860B" }}
        >
          <Text
            className="text-sm text-white"
            style={{ fontFamily: "Inter-Medium" }}
          >
            Book Now
          </Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

export default function MapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mapRef = useRef<RNMapView>(null);

  const { query, setMapBounds } = useSearch();
  const [selectedHotelId, setSelectedHotelId] = useState<string | null>(null);

  const { data, isFetching, isError, refetch } = useSearchHotels({ query, limit: 50 }, !!query);
  const hotels = data?.data ?? [];
  const selectedHotel = hotels.find((hotel) => hotel.id === selectedHotelId);

  const handleRegionChange = useCallback(
    (newRegion: Region) => {
      setMapBounds({
        northEast: {
          latitude: newRegion.latitude + newRegion.latitudeDelta / 2,
          longitude: newRegion.longitude + newRegion.longitudeDelta / 2,
        },
        southWest: {
          latitude: newRegion.latitude - newRegion.latitudeDelta / 2,
          longitude: newRegion.longitude - newRegion.longitudeDelta / 2,
        },
      });
    },
    [setMapBounds],
  );

  const handleMarkerPress = (hotel: Hotel) => {
    setSelectedHotelId(hotel.id);
    mapRef.current?.animateToRegion(
      {
        latitude: hotel.latitude,
        longitude: hotel.longitude,
        latitudeDelta: 0.05,
        longitudeDelta: 0.05,
      },
      400,
    );
  };

  return (
    <View className="flex-1">
      <MapView
        ref={mapRef}
        style={{ flex: 1 }}
        initialRegion={INITIAL_REGION}
        onRegionChangeComplete={handleRegionChange}
        showsUserLocation
        showsMyLocationButton={false}
        clusterColor="#1A3A6B"
        clusterTextColor="#FFFFFF"
        radius={50}
      >
        {hotels.map((hotel) => (
          <Marker
            key={hotel.id}
            coordinate={{
              latitude: hotel.latitude,
              longitude: hotel.longitude,
            }}
            onPress={() => handleMarkerPress(hotel)}
            tracksViewChanges={false}
            pinColor={selectedHotelId === hotel.id ? "#B8860B" : "#1A3A6B"}
          >
            {hotel.priceRange && (
              <PriceMarker
                price={hotel.priceRange.min}
                currency={hotel.priceRange.currency}
                selected={selectedHotelId === hotel.id}
              />
            )}
          </Marker>
        ))}
      </MapView>

      {/* Top bar */}
      <View
        className="absolute left-0 right-0 flex-row items-center gap-3 px-4"
        style={{ top: insets.top + 8 }}
      >
        <TouchableOpacity
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-full bg-white"
          style={{
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 8,
            elevation: 4,
          }}
        >
          <Ionicons name="arrow-back" size={22} color="#1E293B" />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-1 flex-row items-center rounded-xl bg-white px-4 py-2.5"
          style={{
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 8,
            elevation: 4,
          }}
        >
          <Ionicons name="search-outline" size={18} color="#94A3B8" />
          <Text
            className="ml-2 text-sm"
            style={{ fontFamily: "Inter-Regular", color: "#94A3B8" }}
          >
            {query || "Search on map..."}
          </Text>
        </TouchableOpacity>

        {!!query && (
          <TouchableOpacity
            disabled={!isError || isFetching}
            onPress={() => void refetch()}
            accessibilityRole={isError ? "button" : undefined}
            className="h-10 items-center justify-center rounded-full px-4 bg-white"
            style={{
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.1,
              shadowRadius: 8,
              elevation: 4,
            }}
          >
            <Text
              className="text-sm"
              style={{ fontFamily: "Inter-Medium", color: "#1A3A6B" }}
            >
              {isFetching ? "Searching..." : isError ? "Try again" : `${hotels.length} hotels`}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Re-center button */}
      <TouchableOpacity
        className="absolute right-4 h-12 w-12 items-center justify-center rounded-full bg-white"
        style={{
          bottom: selectedHotel ? insets.bottom + 220 : insets.bottom + 24,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.1,
          shadowRadius: 8,
          elevation: 4,
        }}
        onPress={() => mapRef.current?.animateToRegion(INITIAL_REGION, 500)}
      >
        <Ionicons name="locate" size={22} color="#1A3A6B" />
      </TouchableOpacity>

      {/* Hotel preview card */}
      {selectedHotel && (
        <HotelPreviewCard
          hotel={selectedHotel}
          onView={() =>
            router.push(`/(guest)/(home)/hotel/${selectedHotel.id}`)
          }
          onClose={() => setSelectedHotelId(null)}
        />
      )}
    </View>
  );
}
