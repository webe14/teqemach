"use client";

import Link from "next/link";
import { StatsCard } from "@/components/ui/StatsCard";
import { Card, CardContent } from "@/components/ui/card";
import { Coins, Users, TrendingUp, BarChart3, Shield } from "lucide-react";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export default function AdminDashboardClient({ 
  stats, 
}: { 
  stats: any, 
}) {
  const { t } = useLocale();

  return (
    <div className="space-y-8 stagger-children">
      {/* Page heading */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t("systemOverview")}</h1>
        <p className="text-muted-foreground mt-1">{t("systemOverviewDesc")}</p>
        <div className="ethiopian-divider mt-3 w-24" />
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <StatsCard
          title={t("totalCapital")}
          value={`ETB ${stats.totalCapital.toLocaleString()}`}
          subtitle={t("acrossActiveEqubs")}
          icon={<Coins />}
          gradient="from-amber-500 to-orange-600"
        />
        <StatsCard
          title={t("totalContributors")}
          value={stats.totalContributors}
          subtitle={t("activeMembersInGroups")}
          icon={<Users />}
          gradient="from-indigo-500 to-violet-600"
        />
        <StatsCard
          title={t("activeEqubs")}
          value={stats.activeEqubs}
          subtitle={t("runningSavingsGroups")}
          icon={<TrendingUp />}
          gradient="from-emerald-500 to-teal-600"
        />
      </div>

      {/* Quick links */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Link href="/dashboard/admin/management" className="block">
          <Card className="card-hover cursor-pointer group gradient-card border-primary/20">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg">
                <Shield className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="font-semibold text-foreground group-hover:text-primary transition-colors">{t("managementHub")}</p>
                <p className="text-sm text-muted-foreground">{t("registerNewUsers")}</p>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/dashboard/admin/reports" className="block">
          <Card className="card-hover cursor-pointer group gradient-card border-amber-500/20">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-lg">
                <BarChart3 className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="font-semibold text-foreground group-hover:text-amber-600 transition-colors">{t("financialReports")}</p>
                <p className="text-sm text-muted-foreground">{t("viewSystemData")}</p>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}
