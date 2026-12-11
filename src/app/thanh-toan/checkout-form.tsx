"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/cart/cart-context";
import { FreeshipBar } from "@/components/cart/freeship-bar";
import { StorefrontImage } from "@/components/product/storefront-image";
import { useStorefrontUi } from "@/components/cms/storefront-layout-context";
import { LoyaltyFields } from "@/components/checkout/loyalty-fields";
import { ConsentFields, consentsFromForm } from "@/components/legal/consent-fields";
import { trackStoreEvent } from "@/components/legal/measurement";
import { NOT_FOR_SALE_MESSAGE } from "@/lib/catalog-visibility";
import { formatVnd } from "@/lib/format";
import { codCeilingNotice } from "@/lib/payments/policy";
import { SHIPPING_PENDING_COPY, TOTAL_EXCLUDES_SHIPPING_COPY } from "@/lib/shop/profile";
import { normalizeVnPhone } from "@/lib/phone";
import { shouldQuoteShipping } from "@/lib/shipping/quote-client";

type PaymentOptions = {
  codEnabled: boolean;
  codMaxAmount: number;
  bankVisible: boolean;
  bankReady: boolean;
  payosEnabled: boolean;
  vietqr: boolean;
  momo: boolean;
  zalopay: boolean;
};

export function CheckoutForm({ initialOptions }: { initialOptions: PaymentOptions }) {
  const { items, clear, loading: cartLoading } = useCart();
  const payable = items.filter((item) => item.forSale !== false);
  const subtotal = payable.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const bundleDiscount = payable.reduce((sum, item) => sum + (item.bundleDiscountShare || 0), 0);
  const blocksCoupon = payable.some((item) => item.bundleBlocksCoupon);
  const goods = Math.max(0, subtotal - bundleDiscount);
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"" | "COD" | "BANK_TRANSFER" | "PAYOS" | "VIETQR" | "MOMO" | "ZALOPAY">("");
  const [options, setOptions] = useState<PaymentOptions>(initialOptions);
  const [provinces, setProvinces] = useState<{ code: string; name: string }[]>([]);
  const [wards, setWards] = useState<{ code: string; name: string }[]>([]);
  const [provinceCode, setProvinceCode] = useState("");
  const [wardCode, setWardCode] = useState("");
  const [shipping, setShipping] = useState<number | null>(null);
  const [freeFrom, setFreeFrom] = useState<number | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [discount, setDiscount] = useState(0);
  const [couponMsg, setCouponMsg] = useState("");
  const ui = useStorefrontUi();
  const ck = ui.checkout;
  const shippingNote = ui.cart.shippingNote;

  useEffect(() => {
    void fetch("/api/payments/options")
      .then((res) => res.json())
      .then((data) => {
        setOptions({
          codEnabled: Boolean(data.codEnabled),
          codMaxAmount: Number(data.codMaxAmount) || 0,
          bankVisible: Boolean(data.bankVisible),
          bankReady: Boolean(data.bankReady),
          payosEnabled: Boolean(data.payosEnabled),
          vietqr: Boolean(data.vietqr),
          momo: Boolean(data.momo),
          zalopay: Boolean(data.zalopay),
        });
      })
      .catch(() => setOptions(initialOptions));
    void fetch("/api/address")
      .then((res) => res.json())
      .then((data) => setProvinces(data.provinces || []))
      .catch(() => setProvinces([]));
  }, [initialOptions]);

  useEffect(() => {
    if (!provinceCode) return;
    void fetch(`/api/address?province=${encodeURIComponent(provinceCode)}`)
      .then((res) => res.json())
      .then((data) => setWards(data.wards || []))
      .catch(() => setWards([]));
  }, [provinceCode]);

  useEffect(() => {
    if (!shouldQuoteShipping({ loading: cartLoading, itemCount: payable.length })) return;
    const controller = new AbortController();
    let cancelled = false;
    const requestedSubtotal = goods;
    const params = new URLSearchParams({ subtotal: String(requestedSubtotal) });
    if (provinceCode) params.set("provinceCode", provinceCode);
    if (wardCode) params.set("wardCode", wardCode);
    void fetch(`/api/shipping/quote?${params}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled || requestedSubtotal !== goods) return;
        setShipping(typeof data.fee === "number" ? data.fee : null);
        setFreeFrom(typeof data.freeShipThreshold === "number" ? data.freeShipThreshold : null);
      })
      .catch((err: unknown) => {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        if (requestedSubtotal !== goods) return;
        setShipping(null);
        setFreeFrom(null);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cartLoading, payable.length, goods, provinceCode, wardCode]);

  const beganCheckout = useRef(false);
  useEffect(() => {
    if (beganCheckout.current || cartLoading || payable.length === 0) return;
    beganCheckout.current = true;
    void trackStoreEvent("begin_checkout", { value: subtotal });
  }, [cartLoading, payable.length, subtotal]);

  useEffect(() => {
    if (!paymentMethod) return;
    void trackStoreEvent("add_payment_info", { payment_type: paymentMethod });
  }, [paymentMethod]);

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="type-title text-2xl font-bold">{ck.emptyTitle}</h1>
        <Link href="/san-pham" className="mt-6 inline-block text-[var(--accent)]">
          {ck.emptyCta}
        </Link>
      </div>
    );
  }

  const total = Math.max(0, goods + (shipping ?? 0) - (blocksCoupon ? 0 : discount));
  const codAllowed = Boolean(options.codEnabled && total <= options.codMaxAmount);
  const bankAllowed = Boolean(options.bankVisible);
  const payosAllowed = Boolean(options.payosEnabled);
  const codLimitNote = codCeilingNotice(total, options);
  const selected =
    paymentMethod === "VIETQR" && options.vietqr
      ? "VIETQR"
      : paymentMethod === "MOMO" && options.momo
        ? "MOMO"
        : paymentMethod === "ZALOPAY" && options.zalopay
          ? "ZALOPAY"
          : paymentMethod === "PAYOS" && payosAllowed
            ? "PAYOS"
            : paymentMethod === "BANK_TRANSFER" && bankAllowed
              ? "BANK_TRANSFER"
              : paymentMethod === "COD" && codAllowed
                ? "COD"
                : codAllowed
                  ? "COD"
                  : bankAllowed
                    ? "BANK_TRANSFER"
                    : payosAllowed
                      ? "PAYOS"
                      : options.vietqr
                        ? "VIETQR"
                        : options.momo
                          ? "MOMO"
                          : options.zalopay
                            ? "ZALOPAY"
                            : "";

  async function applyCoupon() {
    if (blocksCoupon) {
      setDiscount(0);
      setCouponMsg("Mã giảm không cộng với giá combo.");
      return;
    }
    setCouponMsg("");
    const res = await fetch("/api/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: couponCode, subtotal: goods }),
    });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      setDiscount(0);
      setCouponMsg(data.error || "Mã không hợp lệ");
      return;
    }
    setDiscount(data.discount || 0);
    setCouponMsg(data.description || `Giảm ${formatVnd(data.discount)}`);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (payable.length === 0) {
      setError(NOT_FOR_SALE_MESSAGE);
      return;
    }
    setLoading(true);
    setError("");

    const form = new FormData(e.currentTarget);
    const phone = normalizeVnPhone(String(form.get("phone") || ""));
    if (!phone) {
      setLoading(false);
      setError("Số điện thoại không hợp lệ");
      return;
    }
    const payload = {
      customerName: String(form.get("name") || ""),
      customerPhone: phone,
      customerEmail: String(form.get("email") || ""),
      address: String(form.get("address") || ""),
      provinceCode: String(form.get("provinceCode") || ""),
      wardCode: String(form.get("wardCode") || ""),
      note: String(form.get("note") || ""),
      paymentMethod: selected,
      invoiceCompanyName: String(form.get("invoiceCompanyName") || ""),
      invoiceTaxCode: String(form.get("invoiceTaxCode") || ""),
      invoiceAddress: String(form.get("invoiceAddress") || ""),
      invoiceEmail: String(form.get("invoiceEmail") || ""),
      couponCode: blocksCoupon ? undefined : couponCode || undefined,
      loyaltyPoints: Number(form.get("loyaltyPoints") || 0) || undefined,
      referralCode: String(form.get("referralCode") || "") || undefined,
      consents: consentsFromForm(form),
      items: payable.map((i) => ({
        variantId: i.variantId,
        quantity: i.quantity,
        bundleId: i.bundleId || undefined,
      })),
    };

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không tạo được đơn");
      clear();
      const token = data.receiptToken ? `&token=${encodeURIComponent(data.receiptToken)}` : "";
      router.push(`/dat-hang-thanh-cong?order=${encodeURIComponent(data.orderNumber)}${token}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
      <h1 className="type-title text-3xl font-bold">
        {ck.title}
      </h1>

      <form
        onSubmit={onSubmit}
        className="mt-8 grid gap-10 lg:grid-cols-[1.4fr_0.9fr]"
      >
        <div className="min-w-0 space-y-5 border border-neutral-100 bg-white p-6">
          <h2 className="font-semibold">{ck.shippingSectionTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={ck.fieldName} name="name" required />
            <Field label={ck.fieldPhone} name="phone" required inputMode="tel" autoComplete="tel" />
          </div>
          <Field label={ck.fieldEmail} name="email" type="email" />
          <Field label="Số nhà, đường" name="address" required />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1.5 block text-neutral-600">Tỉnh / thành phố</span>
              <select
                name="provinceCode"
                required
                value={provinceCode}
                onChange={(e) => {
                  setProvinceCode(e.target.value);
                  setWardCode("");
                }}
                className="w-full rounded border border-neutral-200 px-3 py-2.5 outline-none focus:border-neutral-900"
              >
                <option value="">Chọn tỉnh</option>
                {provinces.map((province) => (
                  <option key={province.code} value={province.code}>{province.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block text-neutral-600">Phường / xã</span>
              <select
                name="wardCode"
                required
                value={wardCode}
                onChange={(e) => setWardCode(e.target.value)}
                className="w-full rounded border border-neutral-200 px-3 py-2.5 outline-none focus:border-neutral-900"
              >
                <option value="">Chọn phường/xã</option>
                {wards.map((ward) => (
                  <option key={ward.code} value={ward.code}>{ward.name}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1.5 block text-neutral-600">{ck.fieldNote}</span>
            <textarea
              name="note"
              rows={3}
              className="w-full rounded border border-neutral-200 px-3 py-2.5 outline-none focus:border-neutral-900"
            />
          </label>

          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Yêu cầu hoá đơn công ty</summary>
            <div className="mt-3 grid gap-3">
              <Field label="Tên công ty" name="invoiceCompanyName" />
              <Field label="Mã số thuế" name="invoiceTaxCode" />
              <Field label="Địa chỉ hoá đơn" name="invoiceAddress" />
              <Field label="Email nhận hoá đơn" name="invoiceEmail" type="email" />
            </div>
          </details>

          <div>
            <p className="mb-2 text-sm font-medium">{ck.paymentSectionTitle}</p>
            <div className="space-y-2">
              {codAllowed ? (
                <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                  <input type="radio" checked={selected === "COD"} onChange={() => setPaymentMethod("COD")} />
                  {ck.paymentCod}
                </label>
              ) : null}
              {codLimitNote ? <p className="text-sm text-neutral-600">{codLimitNote}</p> : null}
              {bankAllowed ? (
              <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                <input type="radio" checked={selected === "BANK_TRANSFER"} onChange={() => setPaymentMethod("BANK_TRANSFER")} />
                {ck.paymentBank}
              </label>
              ) : null}
              {payosAllowed ? (
                <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                  <input type="radio" checked={selected === "PAYOS"} onChange={() => setPaymentMethod("PAYOS")} />
                  payOS
                </label>
              ) : null}
              {options.vietqr ? (
                <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                  <input type="radio" checked={selected === "VIETQR"} onChange={() => setPaymentMethod("VIETQR")} />
                  VietQR
                </label>
              ) : null}
              {options.momo ? (
                <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                  <input type="radio" checked={selected === "MOMO"} onChange={() => setPaymentMethod("MOMO")} />
                  MoMo
                </label>
              ) : null}
              {options.zalopay ? (
                <label className="flex items-center gap-3 border border-neutral-200 p-3 text-sm">
                  <input type="radio" checked={selected === "ZALOPAY"} onChange={() => setPaymentMethod("ZALOPAY")} />
                  ZaloPay
                </label>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="h-fit min-w-0 border border-neutral-100 bg-white p-6">
          <h2 className="font-semibold">
            {ck.orderSummaryTitle} ({items.length})
          </h2>
          <ul className="mt-4 space-y-3 text-sm">
            {items.map((i) => (
              <li key={i.variantId} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-3 text-neutral-600">
                  <span className="relative h-14 w-12 shrink-0 overflow-hidden bg-neutral-100">
                    {i.image ? (
                      <StorefrontImage src={i.image} alt="" fill className="object-cover" sizes="48px" />
                    ) : null}
                  </span>
                  <span className="min-w-0">
                    {i.name} × {i.quantity}
                    <span className="block text-xs text-neutral-400">
                      {i.color} / {i.size}
                    </span>
                    {i.forSale === false ? (
                      <span className="block text-xs text-red-600">{NOT_FOR_SALE_MESSAGE}</span>
                    ) : null}
                  </span>
                </span>
                <span className="font-medium">
                  {i.forSale === false ? "—" : formatVnd(i.price * i.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex gap-2">
            <input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder={ck.couponPlaceholder}
              className="min-w-0 flex-1 rounded border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            />
            <button
              type="button"
              onClick={() => void applyCoupon()}
              className="rounded border border-neutral-900 px-3 py-2 text-xs font-semibold"
            >
              {ck.couponApply}
            </button>
          </div>
          {couponMsg ? (
            <p className="mt-2 text-xs text-neutral-600">{couponMsg}</p>
          ) : null}

          <div className="mt-5 space-y-2 border-t border-neutral-100 pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-neutral-500">Tạm tính</span>
              <span>{formatVnd(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Ship</span>
              <span>{shipping == null ? SHIPPING_PENDING_COPY : shipping === 0 ? "Miễn phí" : formatVnd(shipping)}</span>
            </div>
            {shipping == null ? <p className="text-xs text-neutral-500">{TOTAL_EXCLUDES_SHIPPING_COPY}</p> : null}
            <FreeshipBar subtotal={goods} threshold={freeFrom} />
            {shippingNote ? <p className="text-xs text-neutral-500">{shippingNote}</p> : null}
            {bundleDiscount > 0 ? (
              <div className="flex justify-between text-emerald-700">
                <span>Giảm combo</span>
                <span>-{formatVnd(bundleDiscount)}</span>
              </div>
            ) : null}
            {discount > 0 && !blocksCoupon ? (
              <div className="flex justify-between text-emerald-700">
                <span>Giảm giá</span>
                <span>-{formatVnd(discount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between text-base font-semibold">
              <span>Tổng</span>
              <span>{formatVnd(total)}</span>
            </div>
          </div>
          {error ? (
            <p className="mt-3 text-sm text-red-600">{error}</p>
          ) : null}
          <LoyaltyFields />
          <div className="mt-4">
            <ConsentFields />
          </div>
          <button
            type="submit"
            disabled={loading || payable.length === 0}
            className="mt-6 w-full rounded bg-[var(--accent)] py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            {loading ? ck.submitLoading : ck.submitLabel}
          </button>
          <p className="mt-2 text-xs leading-relaxed text-neutral-500">
            Dữ liệu đơn được dùng để xuất hóa đơn và chứng từ theo nghĩa vụ pháp luật.{" "}
            <Link href="/chinh-sach-bao-mat" className="underline">
              Chính sách bảo mật
            </Link>
          </p>
        </aside>
      </form>
    </div>
  );
}

function Field({
  label,
  name,
  type = "text",
  required,
  inputMode,
  autoComplete,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  inputMode?: "tel" | "email" | "text";
  autoComplete?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block text-neutral-600">{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        inputMode={inputMode}
        autoComplete={autoComplete}
        className="w-full rounded border border-neutral-200 px-3 py-2.5 outline-none focus:border-neutral-900"
      />
    </label>
  );
}
