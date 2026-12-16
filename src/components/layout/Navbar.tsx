"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { PartyNavbar } from "@/components/party/PartyNavbar";

// Classic dark navbar is only used on a few routes: load it (and framer-motion) only there
const ClassicNavbar = dynamic(() => import("./ClassicNavbar").then((m) => m.ClassicNavbar));

// Routes that still use the classic (dark) look: the wish viewer,
// classic wizard and dev pages. Every other page uses the "Joyful Party" navbar.
const CLASSIC_PREFIXES = ["/wish/", "/w/", "/create/classic", "/dev/"];
const isClassic = (p: string) => CLASSIC_PREFIXES.some((x) => p.startsWith(x));
// Full-screen experiences with their own top bar
const NO_NAVBAR_ROUTES = new Set(["/create"]);
const NO_NAVBAR_PREFIXES = ["/admin", "/wish/", "/w/", "/dev/finale", "/partner"];

export function Navbar() {
    const pathname = usePathname();
    if (NO_NAVBAR_ROUTES.has(pathname) || NO_NAVBAR_PREFIXES.some((x) => pathname.startsWith(x))) return null;
    if (!isClassic(pathname)) return <PartyNavbar />;
    return <ClassicNavbar />;
}
