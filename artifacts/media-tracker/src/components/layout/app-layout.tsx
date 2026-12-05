import { ReactNode } from "react";
import { useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { Navbar } from "./navbar";
import { OwnerLogin } from "@/components/auth/owner-login";
import { useOwnerSession } from "@/hooks/use-owner-session";

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const isBooks = location === "/books" || location.startsWith("/books/");
  const session = useOwnerSession();

  if (session.isLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
        <p className="text-sm text-muted-foreground">Loading Media Hub…</p>
      </div>
    );
  }

  if (session.isError) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
        <p className="text-sm text-destructive">
          Could not reach the local API. Is it running on port 5000?
        </p>
      </div>
    );
  }

  if (!session.data?.authenticated) {
    return <OwnerLogin />;
  }

  if (location === "/tv") return <main>{children}</main>;

  return (
    <div className={cn("min-h-screen bg-background text-foreground flex flex-col font-sans", isBooks && "books-theme")}>
      <Navbar isBooks={isBooks} />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>
    </div>
  );
}
