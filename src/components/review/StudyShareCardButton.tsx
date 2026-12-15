"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import type { StudyStatsSummary } from "@/lib/scoring/stats";

interface StudyShareCardButtonProps {
  stats: StudyStatsSummary;
  streakDays?: number;
  daysUntilExam?: number | null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function StudyShareCardButton({
  stats,
  streakDays,
  daysUntilExam,
}: StudyShareCardButtonProps) {
  const [done, setDone] = useState(false);

  const handleGenerate = () => {
    const W = 1080;
    const H = 1280;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 1. Warm ivory paper background
    ctx.fillStyle = "#faf8f3";
    ctx.fillRect(0, 0, W, H);

    // Subtle top accent ribbon
    ctx.fillStyle = "#d46224";
    ctx.fillRect(0, 0, W, 14);

    // Main outer card
    drawRoundedRect(ctx, 56, 64, W - 112, H - 128, 36);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#e6dfd2";
    ctx.stroke();

    // Brand badge
    drawRoundedRect(ctx, 104, 114, 72, 72, 18);
    ctx.fillStyle = "#d46224";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 34px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("C4", 140, 152);

    ctx.textAlign = "left";
    ctx.fillStyle = "#1f2421";
    ctx.font = "bold 36px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText("CET-4 Studio · 备考战报", 196, 138);

    const todayStr = new Date().toISOString().slice(0, 10);
    ctx.fillStyle = "#666b68";
    ctx.font = "24px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    const subParts = [todayStr];
    if (typeof daysUntilExam === "number" && daysUntilExam > 0) {
      subParts.push(`距考场还有 ${daysUntilExam} 天`);
    }
    if (typeof streakDays === "number" && streakDays > 0) {
      subParts.push(`已连续学习 ${streakDays} 天`);
    }
    ctx.fillText(subParts.join("  ·  "), 196, 174);

    // Hero Score Panel
    drawRoundedRect(ctx, 104, 224, W - 208, 224, 28);
    ctx.fillStyle = "#fdf1e6";
    ctx.fill();
    ctx.strokeStyle = "#f2cfb5";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#d46224";
    ctx.font = "bold 24px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText("最高 710 估分", 148, 274);

    ctx.fillStyle = "#1f2421";
    ctx.font = "bold 104px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    const scoreText =
      stats.bestEstimatedScore !== null ? String(stats.bestEstimatedScore) : "—";
    ctx.fillText(scoreText, 148, 368);

    const scoreNote =
      stats.bestEstimatedScore !== null
        ? stats.bestEstimatedScore >= 425
          ? "已突破 425 及格线，稳步冲刺高分！"
          : `距离 425 线还差 ${425 - stats.bestEstimatedScore} 分，持续精学提分中`
        : "完成一次整卷模考即可解锁 710 估分";
    ctx.fillStyle =
      stats.bestEstimatedScore !== null && stats.bestEstimatedScore >= 425
        ? "#1d7f55"
        : "#666b68";
    ctx.font = "bold 26px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText(scoreNote, 360, 368);

    // 4 KPI tiles
    const kpis = [
      { label: "已刷套卷", value: `${stats.practicedPapersCount} 套` },
      { label: "累计刷题", value: `${stats.totalDurationMinutes} 分钟` },
      {
        label: "生词掌握",
        value: `${stats.masteredVocab}/${stats.totalVocab}`,
      },
      { label: "待攻克错题", value: `${stats.totalUnresolvedWrongs} 道` },
    ];
    const tileW = (W - 208 - 48) / 4;
    kpis.forEach((kpi, i) => {
      const tx = 104 + i * (tileW + 16);
      drawRoundedRect(ctx, tx, 480, tileW, 136, 20);
      ctx.fillStyle = "#faf8f3";
      ctx.fill();
      ctx.strokeStyle = "#e6dfd2";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#666b68";
      ctx.font = "22px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
      ctx.fillText(kpi.label, tx + 24, 524);

      ctx.fillStyle = "#1f2421";
      ctx.font = "bold 36px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
      ctx.fillText(kpi.value, tx + 24, 578);
    });

    // 4-Category Objective Breakdown
    ctx.fillStyle = "#1f2421";
    ctx.font = "bold 28px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText("四大客观题型正确率分布", 104, 678);

    stats.categories.forEach((cat, idx) => {
      const rowY = 724 + idx * 96;
      const pct = cat.accuracyPercent ?? 0;

      ctx.fillStyle = "#1f2421";
      ctx.font = "bold 24px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(cat.label, 104, rowY + 14);

      ctx.fillStyle = "#666b68";
      ctx.textAlign = "right";
      ctx.font = "24px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
      ctx.fillText(
        cat.accuracyPercent !== null
          ? `${cat.accuracyPercent}%  (${cat.correct}/${cat.attempted})`
          : "尚未练习",
        W - 104,
        rowY + 14
      );
      ctx.textAlign = "left";

      // Track
      drawRoundedRect(ctx, 104, rowY + 38, W - 208, 22, 11);
      ctx.fillStyle = "#f3efe6";
      ctx.fill();

      // Bar
      if (cat.accuracyPercent !== null && pct > 0) {
        const barW = Math.max(24, Math.round(((W - 208) * pct) / 100));
        drawRoundedRect(ctx, 104, rowY + 38, barW, 22, 11);
        ctx.fillStyle =
          pct >= 75 ? "#1d7f55" : pct >= 55 ? "#d97706" : "#c83e3e";
        ctx.fill();
      }
    });

    // Footer
    ctx.strokeStyle = "#e6dfd2";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(104, H - 156);
    ctx.lineTo(W - 104, H - 156);
    ctx.stroke();

    ctx.fillStyle = "#666b68";
    ctx.font = "22px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText("英语四级沉浸式刷题与精读工作台 · 无广告本地优先", 104, H - 110);

    ctx.textAlign = "right";
    ctx.fillStyle = "#d46224";
    ctx.font = "bold 22px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
    ctx.fillText("cet4.suobai.dpdns.org", W - 104, H - 110);

    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `cet4-studio-report-${todayStr}.png`;
    link.click();

    setDone(true);
    window.setTimeout(() => setDone(false), 2200);
  };

  return (
    <button
      type="button"
      onClick={handleGenerate}
      className="no-print inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)]"
    >
      {done ? (
        <>
          <Check className="h-3.5 w-3.5" />
          <span>战报图已保存</span>
        </>
      ) : (
        <>
          <Share2 className="h-3.5 w-3.5" />
          <span>生成成绩战报图 (.png)</span>
        </>
      )}
    </button>
  );
}
