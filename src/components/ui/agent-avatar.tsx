"use client";

import {
  BarChart3,
  Bot,
  Code2,
  Compass,
  Lightbulb,
  Microscope,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Blocks,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICON_SIZE_MAP = {
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};

const WRAP_SIZE_MAP = {
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-11 w-11",
};

export function AgentAvatar({
  slug,
  color,
  size = "md",
  className,
}: {
  slug: string;
  color: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const iconClass = ICON_SIZE_MAP[size];
  const s = slug.toLowerCase();

  let Icon = Bot;
  if (s.includes("coordinator")) Icon = Compass;
  else if (s.includes("market")) Icon = TrendingUp;
  else if (s.includes("research")) Icon = Microscope;
  else if (s.includes("financial")) Icon = Wallet;
  else if (s.includes("analyst")) Icon = BarChart3;
  else if (s.includes("security")) Icon = ShieldCheck;
  else if (s.includes("critic")) Icon = ShieldAlert;
  else if (s.includes("innovator")) Icon = Lightbulb;
  else if (s.includes("fact")) Icon = ShieldCheck;
  else if (s.includes("judge")) Icon = Scale;
  else if (s.includes("architect")) Icon = Blocks;
  else if (s.includes("developer")) Icon = Code2;

  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center shrink-0 border",
        WRAP_SIZE_MAP[size],
        className
      )}
      style={{
        backgroundColor: `${color}1A`,
        borderColor: `${color}45`,
        color,
      }}
      aria-hidden="true"
    >
      <Icon className={iconClass} />
    </div>
  );
}
