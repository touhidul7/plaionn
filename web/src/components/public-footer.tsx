import Link from "next/link";

export function PublicFooter({ leagueName }: { leagueName: string }) {
  return (
    <footer className="public-footer">
      <div className="public-footer-inner">
        <div
          className="public-footer-bottom"
          style={{
            borderTop: "none",
            padding: "20px 0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
            <span
              style={{
                fontFamily: "var(--font-inter), 'Inter', 'Inter Fallback', sans-serif",
                fontSize: "14.5px",
                fontWeight: 800,
                color: "var(--text)",
              }}
            >
              &copy; {new Date().getFullYear()} {leagueName}
            </span>
            <Link href="/plaionn" style={{ fontSize: "11.5px", color: "var(--muted)", textDecoration: "none" }}>
              Powered by <strong style={{ color: "var(--lime)" }}>PLAIONN</strong>
            </Link>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", fontSize: "12px" }}>
            <Link href="/announcements#privacy" style={{ color: "var(--muted)", textDecoration: "none" }}>
              Privacy Policy
            </Link>
            <Link href="/announcements#terms" style={{ color: "var(--muted)", textDecoration: "none" }}>
              Terms of Use
            </Link>
            <Link href="/announcements#contact" style={{ color: "var(--muted)", textDecoration: "none" }}>
              Contact
            </Link>
            <Link
              href="/login"
              style={{
                fontSize: "11.5px",
                color: "var(--muted)",
                textDecoration: "none",
                opacity: 0.75,
              }}
              title="League Commissioner, Referee & Timekeeper Login"
            >
              Admin Login
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
