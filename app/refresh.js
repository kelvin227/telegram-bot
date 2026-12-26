"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Pulls in new messages without clearing anything being typed.
export default function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 15000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
