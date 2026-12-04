import { NextRequest, NextResponse } from "next/server";
import { recordGhlPaymentWebhook } from "@/lib/ghl-billing";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const invoiceId =
      body.invoiceId ||
      body.invoice_id ||
      body.id ||
      body._id ||
      body.invoice?._id ||
      body.invoice?.id ||
      body.customData?.invoiceId ||
      null;
    const contactEmail =
      body.email ||
      body.contactEmail ||
      body.contact?.email ||
      body.contactDetails?.email ||
      body.customData?.email ||
      null;
    const rawAmount =
      body.amountPaid ??
      body.amount_paid ??
      body.amount ??
      body.customData?.amountPaid ??
      null;
    const amountPaidCents =
      rawAmount !== null && rawAmount !== undefined
        ? Number(rawAmount) > 1000
          ? Math.round(Number(rawAmount))
          : Math.round(Number(rawAmount) * 100)
        : null;

    if (!invoiceId && !contactEmail) {
      return NextResponse.json(
        { success: false, message: "Missing invoiceId or contactEmail in GHL payment webhook." },
        { status: 400 }
      );
    }

    const res = await recordGhlPaymentWebhook({
      invoiceId,
      contactEmail,
      amountPaidCents,
    });

    return NextResponse.json({
      success: true,
      ...res,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || "Invalid GHL payment webhook payload." },
      { status: 500 }
    );
  }
}
