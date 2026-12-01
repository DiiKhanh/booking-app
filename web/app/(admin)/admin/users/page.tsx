"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Users, UserCheck, Building2, Shield } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ListLoadError } from "@/components/ui/list-load-error";
import { UserTable } from "@/components/admin/user-table";
import { adminService } from "@/services/admin.service";
import type { UserRole } from "@/types/user.types";

export default function AdminUsersPage() {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => adminService.getUsers(),
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      adminService.updateUserRole(id, role),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
  });

  const banMutation = useMutation({
    mutationFn: (id: string) => adminService.banUser(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
  });

  const users = data?.data ?? [];
  const summaryStats = [
    { label: "Total Users", value: data?.meta.total, icon: Users, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-950/30" },
    { label: "Owners in Results", value: users.filter((user) => user.role === "owner").length, icon: Building2, color: "text-amber-600", bg: "bg-amber-50 dark:bg-amber-950/30" },
    { label: "Guests in Results", value: users.filter((user) => user.role === "guest").length, icon: UserCheck, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-950/30" },
    { label: "Admins in Results", value: users.filter((user) => user.role === "admin").length, icon: Shield, color: "text-purple-600", bg: "bg-purple-50 dark:bg-purple-950/30" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">User Management</h1>
        <p className="text-muted-foreground mt-1">
          Manage platform users, roles, and access
        </p>
      </div>

      {/* Stats */}
      {data && !isError && (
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
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="font-bold text-lg">{stat.value}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : isError ? (
        <ListLoadError message="Could not load users." onRetry={() => void refetch()} />
      ) : (
        <UserTable
          users={users}
          onBan={(id) => banMutation.mutate(id)}
          onChangeRole={(id, role) => roleMutation.mutate({ id, role })}
        />
      )}
    </div>
  );
}
