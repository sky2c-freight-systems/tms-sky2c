import Link from "next/link";

export default function AdminTabs({ active }: { active: "users" | "roles" }) {
  const tab = (key: "users" | "roles", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
        active === key ? "bg-brand text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold text-ink">Users &amp; Roles</h1>
      <nav className="flex gap-1">
        {tab("users", "/admin/users", "Users")}
        {tab("roles", "/admin/roles", "Roles & access")}
      </nav>
    </div>
  );
}
