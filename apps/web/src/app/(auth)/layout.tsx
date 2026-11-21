import type { ReactNode } from 'react';
import { AuthHero } from '@/components/auth-hero';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-paper text-ink">
      <AuthHero />
      <main className="flex flex-1 items-center justify-center p-6 sm:p-12">{children}</main>
    </div>
  );
}
