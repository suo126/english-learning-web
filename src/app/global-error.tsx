"use client";

import { useEffect } from "react";
import {
  captureClientException,
  initObservability,
} from "@/lib/observability-client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global-error]", error);
    initObservability();
    captureClientException(error, { tags: { boundary: "global" } });
  }, [error]);
  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen items-center justify-center bg-[#faf8f4] px-4 text-[#1f2937]">
        <div className="w-full max-w-md rounded-2xl border border-[#e7e2d9] bg-white p-8 text-center shadow-sm">
          <div className="text-xs font-semibold tracking-wider text-[#dc2626]">
            应用出现未预期错误
          </div>
          <h1 className="mt-2 text-xl font-bold">CET-4 Studio 暂时无法显示</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6b7280]">
            请点击下方按钮重试或刷新浏览器页面。若问题持续，请稍后再试。
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-xl bg-[#d97706] px-5 py-2.5 text-xs font-semibold text-white"
            >
              重新加载
            </button>
            <a
              href="/"
              className="rounded-xl border border-[#e7e2d9] px-5 py-2.5 text-xs font-semibold text-[#1f2937]"
            >
              返回首页
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
