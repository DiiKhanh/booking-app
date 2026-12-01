"use client";

import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Calendar, TrendingUp, Clock, CheckCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ListLoadError } from "@/components/ui/list-load-error";
import { BookingTable } from "@/components/owner/booking-table";
import { bookingService } from "@/services/booking.service";
import type { BookingStatus } from "@/types/booking.types";

export default function OwnerBookingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["owner-reservations"],
    queryFn: () => bookingService.getOwnerBookings(),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BookingStatus }) =>
      bookingService.updateStatus(id, status),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["owner-reservations"] }),
  });

  const bookings = data?.data ?? [];
  const listedValue = bookings.reduce((sum, booking) => sum + booking.totalAmount, 0);
  const summaryStats = [
    {
      label: "Total Bookings",
      value: data?.meta.total,
      icon: Calendar,
      color: "text-blue-600",
      bg: "bg-blue-50 dark:bg-blue-950/30",
    },
    {
      label: "Pending in Results",
      value: bookings.filter((booking) => booking.status === "pending").length,
      icon: Clock,
      color: "text-amber-600",
      bg: "bg-amber-50 dark:bg-amber-950/30",
    },
    {
      label: "Confirmed in Results",
      value: bookings.filter((booking) => booking.status === "confirmed").length,
      icon: CheckCircle,
      color: "text-emerald-600",
      bg: "bg-emerald-50 dark:bg-emerald-950/30",
    },
    {
      label: "Listed Booking Value",
      value: `$${listedValue.toLocaleString()}`,
      icon: TrendingUp,
      color: "text-purple-600",
      bg: "bg-purple-50 dark:bg-purple-950/30",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Bookings</h1>
        <p className="text-muted-foreground mt-1">
          Manage all bookings across your properties
        </p>
      </div>

      {/* Summary stats */}
      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : data && !isError ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {summaryStats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label}>
                <CardContent className="p-4 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${stat.bg}`}>
                    <Icon className={`w-5 h-5 ${stat.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {stat.label}
                    </p>
                    <p className="font-bold text-lg">{stat.value}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* Bookings table */}
      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : isError ? (
        <ListLoadError message="Could not load bookings." onRetry={() => void refetch()} />
      ) : (
        <BookingTable
          bookings={bookings}
          onViewBooking={(id) => router.push(`/owner/reservations/${id}`)}
          onUpdateStatus={(id, status) => statusMutation.mutate({ id, status })}
        />
      )}
    </div>
  );
}
