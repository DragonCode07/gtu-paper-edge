// Lightweight Svelte 5 Runes SPA router supporting /, /papers/:course/:subject, /timetable, /how-to-use

export type RouteMatch =
  | { page: "home"; course?: string; subjects?: string[] }
  | { page: "timetable" }
  | { page: "how-to-use" }
  | { page: "not-found" };

function parseLocation(): RouteMatch {
  if (typeof window === "undefined") return { page: "home" };
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(window.location.search);

  if (path === "/") {
    const course = params.get("course")?.trim().toUpperCase() || undefined;
    const subjectsRaw = params.get("subjects")?.trim() || "";
    const subjects = subjectsRaw
      ? subjectsRaw
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : undefined;
    return { page: "home", course, subjects };
  }

  if (path === "/timetable") return { page: "timetable" };
  if (path === "/how-to-use") return { page: "how-to-use" };

  const paperMatch = /^\/papers\/([^/]+)\/([^/]+)$/i.exec(path);
  if (paperMatch) {
    return {
      page: "home",
      course: decodeURIComponent(paperMatch[1]!).toUpperCase(),
      subjects: [decodeURIComponent(paperMatch[2]!).toUpperCase()],
    };
  }

  return { page: "not-found" };
}

class RouterState {
  current = $state<RouteMatch>(parseLocation());
  pathname = $state<string>(
    typeof window !== "undefined" ? window.location.pathname : "/",
  );

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("popstate", () => {
        this.pathname = window.location.pathname;
        this.current = parseLocation();
      });
    }
  }

  navigate(to: string): void {
    if (typeof window === "undefined") return;
    if (window.location.pathname + window.location.search !== to) {
      window.history.pushState({}, "", to);
    }
    this.pathname = window.location.pathname;
    this.current = parseLocation();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

export const router = new RouterState();
