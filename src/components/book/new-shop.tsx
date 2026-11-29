"use client";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { ShopForm, type ShopFormValue } from "./forms";

export function NewShop({
  admin,
  traders,
  traderId,
}: {
  admin: boolean;
  traders?: { id: string; name: string }[];
  traderId?: string;
}) {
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
      <ShopForm
        admin={admin}
        traders={traders}
        traderId={traderId}
        onDone={(id) =>
          router.push(traderId ? `/traders/${traderId}` : `/shops/${id}`)
        }
      />
    </section>
  );
}

export function EditShop({
  initial,
  traders,
}: {
  initial: ShopFormValue;
  traders?: { id: string; name: string }[];
}) {
  return <ShopForm admin initial={initial} traders={traders} />;
}
