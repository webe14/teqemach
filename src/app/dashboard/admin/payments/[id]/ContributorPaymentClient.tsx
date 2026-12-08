"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import {
  getContributorCycles,
  markCyclePaid,
  markMultipleCyclesPaid,
  unmarkCyclePaid,
  disburseFunds,
} from "@/lib/actions/collector";
import { toEthiopian } from "@/lib/ethiopian-calendar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Banknote,
  AlertTriangle,
  CheckSquare,
  Square,
  Layers,
} from "lucide-react";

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

type ProfileData = {
  full_name: string | null;
  phone_number: string | null;
  status?: string | null;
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

export default function ContributorPaymentClient({
  contributorId,
  groupId,
  initialCycles,
  initialGroupMeta,
  initialError,
  contributorProfile,
}: {
  contributorId: string;
  groupId: string;
  initialCycles: Cycle[];
  initialGroupMeta: GroupMeta;
  initialError: string | null;
  contributorProfile: ProfileData;
}) {
  const { t, locale } = useLocale();
  const [cycles, setCycles] = useState<Cycle[]>(initialCycles);
  const [groupMeta, setGroupMeta] = useState<GroupMeta>(initialGroupMeta);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [disburseDialog, setDisburseDialog] = useState(false);
  const [disburseSuccess, setDisburseSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function refreshCycles() {
    const res = await getContributorCycles(contributorId, groupId);
    setCycles((res.data as Cycle[]) ?? []);
    if ((res as any).group) setGroupMeta((res as any).group);
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleToggleCycle(cycle: Cycle) {
    if (isPending || contributorProfile?.status === "pending") return;
    if (bulkMode) {
      if (!cycle.is_marked_paid) toggleSelect(cycle.id);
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
      await unmarkCyclePaid(cycle.id, groupId);
    } else {
      setCycles((prev) =>
        prev.map((c) =>
          c.id === cycle.id
            ? { ...c, is_marked_paid: true, contribution_date: new Date().toISOString() }
            : c
        )
      );
      await markCyclePaid(cycle.id, groupId, dateLabel);
    }

    setMarkingId(null);
    await refreshCycles();
  }

  function handleBulkMarkPaid() {
    if (selected.size === 0) return;
    startTransition(async () => {
      await markMultipleCyclesPaid(Array.from(selected));
      setSelected(new Set());
      setBulkMode(false);
      await refreshCycles();
    });
  }

  function handleDisburse() {
    startTransition(async () => {
      const result = await disburseFunds(groupId, contributorId);
      if (!result.error) {
        setDisburseSuccess(true);
        await refreshCycles();
      }
      setDisburseDialog(false);
    });
  }

  const paidCount = cycles.filter((c) => c.is_marked_paid).length;
  const totalCount = groupMeta?.total_days || cycles.length || 0;
  const progress = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;
  const amountPerCycle = groupMeta?.contribution_amount || 0;
  const totalPaid = paidCount * amountPerCycle;
  const isFullyDisbursed = totalCount > 0 && cycles.every((c) => c.disbursed);
  const visibleCycles = cycles.slice(0, visibleLimit);

  return (
    <div className="space-y-6 stagger-children">
      {/* Back + Header */}
      <div className="flex items-start gap-4">
        <Link href="/dashboard/admin/payments">
          <Button variant="ghost" size="icon" className="mt-1">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-foreground">
            {contributorProfile?.full_name ?? "Contributor"} — {t("paidForDate")}
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {contributorProfile?.phone_number} · {totalCount} {t("days")}
            {groupMeta && (
              <span className="ml-2 capitalize text-primary/70">· {groupMeta.frequency}</span>
            )}
          </p>
          <div className="ethiopian-divider mt-3 w-24" />
        </div>
      </div>

      {initialError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {initialError}
        </div>
      )}

      {/* Progress & Actions */}
      <Card className="border-primary/20 gradient-card shadow-sm">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {locale === "am" ? "የተከፈለ ጠቅላላ ክፍያ" : "Total Collected"}
              </p>
              <p className="text-2xl font-bold text-emerald-600 mt-0.5">
                ETB {totalPaid.toLocaleString()}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {paidCount} / {totalCount} {t("paymentsMade")}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant={bulkMode ? "default" : "outline"}
                onClick={() => {
                  setBulkMode(!bulkMode);
                  setSelected(new Set());
                }}
                className="gap-1.5"
              >
                <Layers className="h-3.5 w-3.5" />
                {bulkMode ? t("cancel") : "Bulk Select"}
              </Button>
              {bulkMode && selected.size > 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleBulkMarkPaid}
                  disabled={isPending}
                  className="gap-1.5"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  {t("markPaid")} ({selected.size})
                </Button>
              )}
              {!isFullyDisbursed && paidCount > 0 && (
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
          </div>
          <Progress value={progress} className="h-2.5" />
          {(isFullyDisbursed || disburseSuccess) && (
            <p className="text-xs font-medium text-amber-600">{t("allFundsDisbursed")}</p>
          )}
        </CardContent>
      </Card>

      {/* Date Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3">
        {visibleCycles.map((cycle) => {
          const cycleDate = getCycleDate(cycle.cycle_number, groupMeta);
          const dateLabel = cycleDate ? formatShortEC(cycleDate, locale) : "";
          const isSelectedBulk = selected.has(cycle.id);
          const isMarking = markingId === cycle.id;

          return (
            <button
              key={cycle.id}
              type="button"
              disabled={isMarking || isPending}
              onClick={() => handleToggleCycle(cycle)}
              className={`rounded-xl border p-3.5 text-left transition-all flex flex-col justify-between gap-2 ${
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
                <p className="text-xs font-semibold">
                  {dateLabel || `Day ${cycle.cycle_number}`}
                </p>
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
