"use client";

import { useState, useMemo, useDeferredValue, useTransition } from "react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import {
  getContributorCycles,
  markCyclePaid,
  markMultipleCyclesPaid,
  unmarkCyclePaid,
  disburseFunds,
} from "@/lib/actions/collector";
import { toEthiopian } from "@/lib/ethiopian-calendar";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Search,
  CheckCircle2,
  Circle,
  Banknote,
  CalendarDays,
  CheckSquare,
  Square,
  Layers,
  Users,
  AlertTriangle,
  Phone,
} from "lucide-react";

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

type Cycle = {
  id: string;
  cycle_number: number;
  is_marked_paid: boolean;
  contribution_date: string | null;
  disbursed: boolean;
};

type GroupMeta = {
  created_at: string;
  frequency: "daily" | "weekly" | "monthly";
  total_days: number;
  contribution_amount?: number;
} | null;

function getCycleDate(cycleNumber: number, groupMeta: GroupMeta): Date | null {
  if (!groupMeta) return null;
  const start = new Date(groupMeta.created_at);
  const n = cycleNumber - 1;
  switch (groupMeta.frequency) {
    case "daily":
      start.setDate(start.getDate() + n);
      break;
    case "weekly":
      start.setDate(start.getDate() + n * 7);
      break;
    case "monthly":
      start.setMonth(start.getMonth() + n);
      break;
  }
  return start;
}

function formatShortEC(date: Date, locale: "en" | "am"): string {
  const ec = toEthiopian(date);
  const MONTHS_EN = [
    "Mesk", "Tikt", "Hidr", "Tahs", "Tir", "Yeka",
    "Mega", "Miaz", "Ginb", "Sene", "Haml", "Nehe", "Pagu",
  ];
  const MONTHS_AM = [
    "መስ", "ጥቅ", "ህዳ", "ታህ", "ጥር", "የካ",
    "መጋ", "ሚያ", "ግን", "ሰኔ", "ሐም", "ነሐ", "ጳጉ",
  ];
  const months = locale === "am" ? MONTHS_AM : MONTHS_EN;
  return `${months[ec.month - 1]} ${ec.day}`;
}

export default function AdminPaymentsClient({
  initialContributors,
  initialGroups,
}: {
  initialContributors: ContributorItem[];
  initialGroups: GroupOption[];
}) {
  const { t, locale } = useLocale();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [groupFilter, setGroupFilter] = useState<string>("all");

  const [selectedContributor, setSelectedContributor] = useState<ContributorItem | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [groupMeta, setGroupMeta] = useState<GroupMeta>(null);
  const [cyclesLoading, setCyclesLoading] = useState(false);
  const [cyclesError, setCyclesError] = useState<string | null>(null);

  const [markingId, setMarkingId] = useState<string | null>(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedCycles, setSelectedCycles] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [disburseDialog, setDisburseDialog] = useState(false);
  const [disburseSuccess, setDisburseSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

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

  async function selectContributor(item: ContributorItem) {
    setSelectedContributor(item);
    setCyclesLoading(true);
    setCyclesError(null);
    setBulkMode(false);
    setSelectedCycles(new Set());
    setVisibleLimit(30);
    setDisburseSuccess(false);

    const res = await getContributorCycles(item.contributor_id, item.group_id);
    if (res.error) {
      setCyclesError(res.error);
      setCycles([]);
      setGroupMeta(null);
    } else {
      setCycles((res.data as Cycle[]) ?? []);
      setGroupMeta((res as any).group ?? null);
    }
    setCyclesLoading(false);
  }

  async function refreshSelectedCycles() {
    if (!selectedContributor) return;
    const res = await getContributorCycles(
      selectedContributor.contributor_id,
      selectedContributor.group_id
    );
    if (!res.error) {
      setCycles((res.data as Cycle[]) ?? []);
      if ((res as any).group) setGroupMeta((res as any).group);
    }
  }

  function toggleBulkCycle(id: string) {
    setSelectedCycles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleToggleCycle(cycle: Cycle) {
    if (!selectedContributor || isPending) return;
    if (bulkMode) {
      if (!cycle.is_marked_paid) toggleBulkCycle(cycle.id);
      return;
    }

    setMarkingId(cycle.id);
    const cycleDate = getCycleDate(cycle.cycle_number, groupMeta);
    const dateLabel = cycleDate ? formatShortEC(cycleDate, locale) : undefined;

    if (cycle.is_marked_paid) {
      setCycles((prev) =>
        prev.map((c) =>
          c.id === cycle.id ? { ...c, is_marked_paid: false, contribution_date: null } : c
        )
      );
      await unmarkCyclePaid(cycle.id, selectedContributor.group_id);
    } else {
      setCycles((prev) =>
        prev.map((c) =>
          c.id === cycle.id
            ? { ...c, is_marked_paid: true, contribution_date: new Date().toISOString() }
            : c
        )
      );
      await markCyclePaid(cycle.id, selectedContributor.group_id, dateLabel);
    }

    setMarkingId(null);
    await refreshSelectedCycles();
  }

  function handleBulkMarkPaid() {
    if (selectedCycles.size === 0 || !selectedContributor) return;
    startTransition(async () => {
      const ids = Array.from(selectedCycles);
      await markMultipleCyclesPaid(ids);
      setSelectedCycles(new Set());
      setBulkMode(false);
      await refreshSelectedCycles();
    });
  }

  function handleDisburse() {
    if (!selectedContributor) return;
    startTransition(async () => {
      await disburseFunds(selectedContributor.group_id, selectedContributor.contributor_id);
      setDisburseDialog(false);
      setDisburseSuccess(true);
      await refreshSelectedCycles();
    });
  }

  const paidCount = cycles.filter((c) => c.is_marked_paid).length;
  const totalCount = cycles.length;
  const progressPct = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;
  const allDisbursed = totalCount > 0 && cycles.every((c) => c.disbursed);
  const amountPerCycle =
    groupMeta?.contribution_amount ?? selectedContributor?.group?.contribution_amount ?? 0;
  const visibleCycles = cycles.slice(0, visibleLimit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t("makePaid")}</h1>
        <p className="text-muted-foreground text-sm mt-0.5">{t("makePaidDesc")}</p>
        <div className="ethiopian-divider mt-3 w-24" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Select Contributor */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              {t("selectContributorPrompt")}
            </CardTitle>
            <CardDescription>
              {filteredContributors.length} {t("contributorsLabel")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("selectContributorPlaceholder")}
                  className="pl-9"
                />
              </div>
              <Select value={groupFilter} onValueChange={setGroupFilter}>
                <SelectTrigger className="sm:w-44">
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

            <div className="max-h-[520px] overflow-y-auto divide-y divide-border rounded-xl border border-border">
              {filteredContributors.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  {t("noResultsFound")}
                </div>
              ) : (
                filteredContributors.map((c) => {
                  const isSelected = selectedContributor?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => selectContributor(c)}
                      className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                        isSelected
                          ? "bg-primary/10 border-l-4 border-l-primary"
                          : "hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-xs font-bold shrink-0">
                          {(c.contributor?.full_name ?? "?")[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate">
                            {c.contributor?.full_name ?? "—"}
                          </p>
                          <p className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                            <Phone className="h-3 w-3 shrink-0" />
                            {c.contributor?.phone_number ?? "—"}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <Badge variant="info" className="text-[11px]">
                          {c.group?.name ?? "—"}
                        </Badge>
                        <p className="text-xs font-semibold text-emerald-600 mt-1">
                          ETB {(c.group?.contribution_amount ?? 0).toLocaleString()}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        {/* Right: Paid for Date (Cycle Grid) */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-primary" />
                  {t("paidForDate")}
                </CardTitle>
                <CardDescription>
                  {selectedContributor
                    ? `${selectedContributor.contributor?.full_name ?? "—"} · ${selectedContributor.group?.name ?? "—"}`
                    : t("selectContributorPrompt")}
                </CardDescription>
              </div>
              {selectedContributor && totalCount > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant={bulkMode ? "default" : "outline"}
                    onClick={() => {
                      setBulkMode(!bulkMode);
                      setSelectedCycles(new Set());
                    }}
                    className="gap-1.5"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {bulkMode ? t("cancel") : "Bulk Select"}
                  </Button>
                  {bulkMode && selectedCycles.size > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleBulkMarkPaid}
                      disabled={isPending}
                      className="gap-1.5"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      {t("markPaid")} ({selectedCycles.size})
                    </Button>
                  )}
                  {!allDisbursed && paidCount > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDisburseDialog(true)}
                      className="gap-1.5 border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      {t("disburseFunds")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {!selectedContributor ? (
              <div className="py-20 text-center text-muted-foreground">
                <CalendarDays className="h-10 w-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm font-medium">{t("selectContributorPrompt")}</p>
              </div>
            ) : cyclesLoading ? (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 animate-pulse">
                {Array.from({ length: 15 }).map((_, idx) => (
                  <div key={idx} className="h-20 rounded-xl bg-muted/60" />
                ))}
              </div>
            ) : cyclesError ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                {cyclesError}
              </div>
            ) : (
              <>
                {/* Progress summary */}
                <div className="rounded-xl bg-muted/40 border border-border p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-sm flex-wrap gap-2">
                    <span className="font-medium">
                      {paidCount} / {totalCount} {t("paymentsMade")} ({progressPct}%)
                    </span>
                    <span className="font-bold text-emerald-600">
                      ETB {(paidCount * amountPerCycle).toLocaleString()}
                    </span>
                  </div>
                  <Progress value={progressPct} className="h-2" />
                  {(allDisbursed || disburseSuccess) && (
                    <p className="text-xs font-medium text-amber-600">
                      {t("allFundsDisbursed")}
                    </p>
                  )}
                </div>

                {/* Date tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                  {visibleCycles.map((cycle) => {
                    const cycleDate = getCycleDate(cycle.cycle_number, groupMeta);
                    const dateLabel = cycleDate ? formatShortEC(cycleDate, locale) : "";
                    const isSelectedBulk = selectedCycles.has(cycle.id);
                    const isMarking = markingId === cycle.id;

                    return (
                      <button
                        key={cycle.id}
                        type="button"
                        disabled={isMarking || isPending}
                        onClick={() => handleToggleCycle(cycle)}
                        className={`rounded-xl border p-3 text-left transition-all flex flex-col justify-between gap-2 ${
                          cycle.is_marked_paid
                            ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15"
                            : isSelectedBulk
                            ? "bg-primary/10 border-primary ring-2 ring-primary/30"
                            : "bg-card border-border hover:border-primary/40 hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold">#{cycle.cycle_number}</span>
                          {bulkMode && !cycle.is_marked_paid ? (
                            isSelectedBulk ? (
                              <CheckSquare className="h-4 w-4 text-primary" />
                            ) : (
                              <Square className="h-4 w-4 text-muted-foreground" />
                            )
                          ) : cycle.is_marked_paid ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Circle className="h-4 w-4 text-muted-foreground/40" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-semibold">{dateLabel || `Day ${cycle.cycle_number}`}</p>
                          <p className="text-[11px] opacity-75">
                            {cycle.is_marked_paid ? t("paid") : t("unpaid")}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {visibleLimit < cycles.length && (
                  <div className="flex justify-center pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setVisibleLimit((v) => v + 30)}
                    >
                      Show more ({cycles.length - visibleLimit} remaining)
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Disburse confirmation */}
      <Dialog open={disburseDialog} onOpenChange={setDisburseDialog}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
              {t("disburseFunds")}
            </DialogTitle>
            <DialogDescription>{t("disburseConfirm")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="ghost" onClick={() => setDisburseDialog(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={handleDisburse} disabled={isPending}>
              {isPending ? t("loading") : t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
