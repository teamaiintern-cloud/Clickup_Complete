"use client";

import { useEffect, useState } from "react";
import HomeBoard from "./HomeBoard";
import { useUserProfile } from "@/hooks/useUserProfile";

function getTimeOfDayGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function HomeContentV2() {
  const { userData, loading } = useUserProfile();
  const userName = userData?.signUpFullName || "";
  const firstName = userName.split(" ")[0] || "";
  const [greeting, setGreeting] = useState("Good evening");

  useEffect(() => {
    setGreeting(getTimeOfDayGreeting(new Date().getHours()));
  }, []);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full min-w-0">
      <h1 className="px-1 sm:px-2 font-sans font-semibold text-xl sm:text-2xl text-cu-text">
        {loading ? (
          <span className="inline-block h-7 w-52 animate-pulse rounded-md bg-cu-hover align-middle" />
        ) : (
          `${greeting}, ${firstName}`
        )}
      </h1>
      <HomeBoard />
    </div>
  );
}
