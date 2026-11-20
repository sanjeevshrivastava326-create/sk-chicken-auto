"use client";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { ShopForm, type ShopFormValue } from "./forms";

export function NewShop({ admin }: { admin: boolean }) {
  const router = useRouter();
  return (
    <section className="bk-card bk-new-shop" aria-labelledby="new-shop">
      <div className="bk-section-head">
        <h2 id="new-shop">Add a shop</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          onClick={() => router.replace("/shops", { scroll: false })}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <ShopForm admin={admin} onDone={(id) => router.push(`/shops/${id}`)} />
    </section>
  );
}

export function EditShop({ initial }: { initial: ShopFormValue }) {
  return <ShopForm admin initial={initial} />;
}
