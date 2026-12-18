"use client";

import { createContext, useContext, useEffect, useState } from "react";

type Brand = { userId: string; id: string; name: string; logoUrl: string | null };
const BrandContext = createContext<Brand>({ userId: "", id: "", name: "", logoUrl: null });

export function OrganizationBrand({ initial, children }: { initial: Brand; children: React.ReactNode }) {
  const [brand, setBrand] = useState(initial);
  useEffect(() => setBrand(initial), [initial]);
  useEffect(() => {
    const update = (event: Event) => {
      const next = (event as CustomEvent<Brand>).detail;
      if (next?.id === initial.id) setBrand({ ...next, userId: initial.userId });
    };
    window.addEventListener("rkonekte_organization_updated", update);
    return () => window.removeEventListener("rkonekte_organization_updated", update);
  }, [initial.id, initial.userId]);
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export const useOrganizationBrand = () => useContext(BrandContext);

export function useSignatureKey() {
  const { id, userId } = useOrganizationBrand();
  return "rk_signature:" + JSON.stringify([id, userId]);
}
