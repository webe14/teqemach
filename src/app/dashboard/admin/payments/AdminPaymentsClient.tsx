"use client";

import { useState, useMemo, useDeferredValue } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Users, Phone, ChevronRight } from "lucide-react";

type ContributorItem = {
  id: string;
  group_id: string;
  contributor_id: string;
  created_at: string;
  contributor: {
    id: string;
    full_name: string | null;
    phone_number: string | null;
    email: string | null;
    status: string | null;
  } | null;
  group: {
    id: string;
    name: string;
    contribution_amount: number;
    total_days: number;
    frequency: string;
  } | null;
};

type GroupOption = {
  id: string;
  name: string;
  contribution_amount: number;
  total_days: number;
  frequency: string;
};

export default function AdminPaymentsClient({
  initialContributors,
  initialGroups,
}: {
  initialContributors: ContributorItem[];
  initialGroups: GroupOption[];
}) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [groupFilter, setGroupFilter] = useState<string>("all");

  const payableContributors = useMemo(
    () => initialContributors.filter((c) => c.group_id && c.group),
    [initialContributors]
  );

  const filteredContributors = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return payableContributors.filter((c) => {
      if (groupFilter !== "all" && c.group_id !== groupFilter) return false;
      if (!q) return true;
      const name = (c.contributor?.full_name ?? "").toLowerCase();
      const phone = (c.contributor?.phone_number ?? "").toLowerCase();
      const groupName = (c.group?.name ?? "").toLowerCase();
      return name.includes(q) || phone.includes(q) || groupName.includes(q);
    });
  }, [payableContributors, deferredSearch, groupFilter]);

  function handleSelectContributor(c: ContributorItem) {
    router.push(`/dashboard/admin/payments/${c.contributor_id}?groupId=${c.group_id}`);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t("makePaid")}</h1>
        <p className="text-muted-foreground text-sm mt-0.5">{t("makePaidDesc")}</p>
        <div className="ethiopian-divider mt-3 w-24" />
      </div>

      {/* Search & Group Filter */}
      <div className="flex flex-col sm:flex-row gap-3 max-w-2xl">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("selectContributorPlaceholder")}
            className="pl-10"
          />
        </div>
        <Select value={groupFilter} onValueChange={setGroupFilter}>
          <SelectTrigger className="sm:w-52">
            <SelectValue placeholder={t("equbGroups")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {locale === "am" ? "ሁሉም ቡድኖች" : "All Groups"}
            </SelectItem>
            {initialGroups.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Contributors List */}
      {filteredContributors.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Users className="h-12 w-12 text-muted-foreground/30 mb-4" />
          <p className="text-muted-foreground font-medium">{t("noResultsFound")}</p>
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/30">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold text-muted-foreground">
                      {t("contributor")}
                    </th>
                    <th className="px-4 py-3 text-left font-semibold text-muted-foreground hidden sm:table-cell">
                      {t("phone")}
                    </th>
                    <th className="px-4 py-3 text-left font-semibold text-muted-foreground hidden md:table-cell">
                      {t("groupName")}
                    </th>
                    <th className="px-4 py-3 text-left font-semibold text-muted-foreground hidden md:table-cell">
                      {t("amount")}
                    </th>
                    <th className="px-4 py-3 text-right font-semibold text-muted-foreground">
                      {t("paidForDate")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContributors.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => handleSelectContributor(c)}
                      className="border-b border-border hover:bg-muted/30 transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-xs font-bold shrink-0">
                            {(c.contributor?.full_name ?? "?")[0]?.toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium group-hover:text-primary transition-colors">
                              {c.contributor?.full_name ?? "—"}
                            </p>
                            <p className="text-xs text-muted-foreground sm:hidden">
                              {c.contributor?.phone_number}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">
                        <span className="flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {c.contributor?.phone_number ?? "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <Badge variant="info">{c.group?.name ?? "—"}</Badge>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell font-semibold text-emerald-600">
                        ETB {(c.group?.contribution_amount ?? 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                          {t("makePaid")}
                          <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
