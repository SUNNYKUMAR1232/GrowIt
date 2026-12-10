"use client";
import { AppWindow, UserCircle } from "lucide-react";
import { useExtracted } from "next-intl";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";

export function NavigationSidebar() {
  const t = useExtracted();
  const pathname = usePathname();

  return (
    <Sidebar.Root>
      <Sidebar.Items>
        <Sidebar.Item
          label={t("Properties")}
          active={pathname === "/"}
          href="/"
          icon={<AppWindow className="w-4 h-4" />}
        />
        <Sidebar.SectionHeader>{t("Personal")}</Sidebar.SectionHeader>
        <Sidebar.Item
          label={t("Account")}
          active={pathname.startsWith("/settings/account")}
          href="/settings/account"
          icon={<UserCircle className="w-4 h-4" />}
        />
      </Sidebar.Items>
    </Sidebar.Root>
  );
}
