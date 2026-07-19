import type { ReactNode } from "react";
import type { SessionUser } from "../lib/types.js";

const navigation = [
  { href: "/", label: "Discovery Dashboard", icon: "overview" },
  { href: "/sources", label: "Source Registry", icon: "sources" },
  { href: "/search-runs", label: "Search Runs", icon: "runs" },
  { href: "/changes", label: "Change Feed", icon: "changes" },
] as const;

function NavigationIcon({ name }: { name: string }) {
  if (name === "sources") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5.5h16v13H4zM8 9h8M8 13h8M8 17h5" />
      </svg>
    );
  }
  if (name === "runs") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4v16M5 7h10l-2.5 3L15 13H5M18 17h1" />
      </svg>
    );
  }
  if (name === "changes") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 7h10M14 4l3 3-3 3M17 17H7M10 14l-3 3 3 3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </svg>
  );
}

export function AppShell({
  children,
  user,
}: {
  children: ReactNode;
  user: SessionUser;
}) {
  const userLabel = user.displayName?.trim() || "Records analyst";
  return (
    <div className="app-frame">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div>
            <strong>Records Watch</strong>
            <span>Humboldt County</span>
          </div>
        </div>
        <nav className="primary-nav">
          {navigation.map((item) => (
            <a href={item.href} key={item.href}>
              <NavigationIcon name={item.icon} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-avatar" aria-hidden="true">
            {userLabel.charAt(0).toUpperCase()}
          </div>
          <div className="user-copy">
            <strong>{userLabel}</strong>
            <span>{user.role.replaceAll("_", " ")}</span>
          </div>
          <a href="/api/auth/logout" className="logout-link">
            Sign out
          </a>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="topbar-product">FairProcess acquisition service</span>
            <strong>Public-record monitoring workspace</strong>
          </div>
          <div className="system-state">
            <span className="system-state-dot" aria-hidden="true" />
            Evidence capture active
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
