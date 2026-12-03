import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Track My Created Wishes | BirthdayWisher.fun",
    description: "Check live opens, time spent, and slide-by-slide reactions for birthday and anniversary surprises created on this device.",
    robots: {
        index: false,
        follow: false,
    },
};

export default function MyWishesLayout({ children }: { children: React.ReactNode }) {
    return children;
}
