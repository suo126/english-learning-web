import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";

export default function LoginPage() {
  return (
    <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-12 sm:px-6 sm:py-16">
      <Suspense
        fallback={
          <div className="w-full max-w-md rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
            正在加载登录表单…
          </div>
        }
      >
        <AuthForm />
      </Suspense>
    </div>
  );
}
