"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { ReactNode } from "react";
import { easeOutSoft, hoverLift, tapPress, transition } from "@/lib/publishing-motion";

interface ButtonProps {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  className?: string;
  type?: "button" | "submit";
  disabled?: boolean;
}

const variants = {
  primary:
    "bg-white text-zinc-950 hover:bg-zinc-100 shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_8px_24px_-8px_rgba(255,255,255,0.25)]",
  secondary:
    "bg-white/[0.04] text-zinc-100 border border-white/[0.1] hover:bg-white/[0.08] hover:border-white/[0.16]",
  ghost: "bg-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]",
};

const sizes = {
  sm: "h-9 px-3.5 text-sm rounded-lg gap-1.5",
  md: "h-11 px-5 text-sm rounded-xl gap-2",
  lg: "h-12 px-6 text-[15px] rounded-xl gap-2",
};

/** Shared button chrome — 1px lift on hover, soft press. No Material ripple. */
export function Button({
  children,
  href,
  onClick,
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  disabled = false,
}: ButtonProps) {
  const classes = `inline-flex items-center justify-center font-medium transition-colors duration-200 disabled:opacity-50 disabled:pointer-events-none ${variants[variant]} ${sizes[size]} ${className}`;

  if (href) {
    const isExternal = href.startsWith("http://") || href.startsWith("https://");
    const inner = (
      <motion.span
        className="inline-flex items-center justify-center gap-2"
        whileHover={hoverLift}
        whileTap={tapPress}
        transition={transition.fast}
      >
        {children}
      </motion.span>
    );

    if (isExternal) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={classes}
        >
          {inner}
        </a>
      );
    }

    return (
      <Link href={href} className={classes}>
        {inner}
      </Link>
    );
  }

  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={classes}
      whileHover={disabled ? undefined : hoverLift}
      whileTap={disabled ? undefined : tapPress}
      transition={{ duration: 0.2, ease: easeOutSoft }}
    >
      {children}
    </motion.button>
  );
}
