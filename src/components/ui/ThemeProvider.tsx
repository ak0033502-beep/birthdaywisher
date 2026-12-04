"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";

type Theme = "dark" | "light";

interface ThemeContextProps {
    theme: Theme;
    toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextProps | undefined>(undefined);

const THEME_KEY = "birthdaywisher_theme";

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [theme, setTheme] = useState<Theme>("dark");

    useEffect(() => {
        try {
            const saved = localStorage.getItem(THEME_KEY) as Theme;
            if (saved === "light" || saved === "dark") {
                setTheme(saved);
                document.documentElement.setAttribute("data-theme", saved);
            }
        } catch {
            // Ignore
        }
    }, []);

    const toggleTheme = useCallback(() => {
        setTheme((prev) => {
            const next = prev === "dark" ? "light" : "dark";
            document.documentElement.setAttribute("data-theme", next);
            try {
                localStorage.setItem(THEME_KEY, next);
            } catch {
                // Ignore
            }
            return next;
        });
    }, []);

    // Always render the Provider: switching from a bare fragment to a Provider after mount made React
    // throw away and rebuild the WHOLE page once on every load (slow LCP + double effects).
    return (
        <ThemeContext.Provider value={{ theme, toggleTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (context === undefined) {
        // Return safe fallback for SSR / static generation
        return { theme: "dark" as Theme, toggleTheme: () => { } };
    }
    return context;
}
