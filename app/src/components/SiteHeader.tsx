
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectWalletButton } from "./ConnectWalletButton";

const navigation = [
  { href: "/", label: "Home" },
  { href: "/customer", label: "Customer" },
  { href: "/merchant", label: "Merchant" },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="shared-header">
      <div className="shared-header-top">
        <Link href="/" className="brand">
          BNPL on Solana
        </Link>

        <span className="network-badge">
          DEVNET
        </span>
      </div>

      <div className="shared-header-bottom">
        <nav
          className="main-navigation"
          aria-label="Main navigation"
        >
          {navigation.map((item) => {
            const isActive = pathname === item.href;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={
                  isActive
                    ? "nav-link nav-link-active"
                    : "nav-link"
                }
                aria-current={
                  isActive ? "page" : undefined
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <ConnectWalletButton />
      </div>
    </header>
  );
}
