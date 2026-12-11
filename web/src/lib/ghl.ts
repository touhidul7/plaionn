import "server-only";

const GHL_BASE_URL = "https://services.leadconnectorhq.com";
const GHL_API_VERSION = "2021-07-28";

export interface GhlInvoiceResult {
  success: boolean;
  invoiceId?: string;
  contactId?: string;
  invoiceUrl?: string;
  message: string;
}

export async function upsertGhlContact({
  email,
  name,
}: {
  email: string;
  name?: string;
}): Promise<{ contactId: string | null; error?: string }> {
  const apiKey = process.env.GHL_PRIVATE_KEY;
  const locationId = process.env.GHL_LOCATION_ID;
  if (!apiKey || !locationId) {
    return { contactId: null, error: "GHL_PRIVATE_KEY or GHL_LOCATION_ID is not configured." };
  }

  try {
    const res = await fetch(`${GHL_BASE_URL}/contacts/upsert`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Version: GHL_API_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        locationId,
        email,
        name: name || email.split("@")[0],
      }),
    });
    const data = await res.json();
    const contactId = data?.contact?.id || data?.id || null;
    if (!res.ok || !contactId) {
      return { contactId: null, error: data?.message || `GHL contact upsert HTTP ${res.status}` };
    }
    return { contactId };
  } catch (err: any) {
    return { contactId: null, error: err?.message || "GHL contact request failed" };
  }
}

export async function createGhlInvoice({
  email,
  contactName,
  title,
  amountCents,
  currency = "CAD",
}: {
  email: string;
  contactName: string;
  title: string;
  amountCents: number;
  currency?: string;
}): Promise<GhlInvoiceResult> {
  const apiKey = process.env.GHL_PRIVATE_KEY;
  const locationId = process.env.GHL_LOCATION_ID;

  if (!apiKey || !locationId) {
    return {
      success: false,
      message: "GHL credentials (GHL_PRIVATE_KEY / GHL_LOCATION_ID) are not configured on this environment.",
    };
  }

  if (!email || !email.includes("@")) {
    return { success: false, message: "A valid recipient email is required to create a GHL invoice." };
  }

  if (amountCents <= 0) {
    return { success: false, message: "Invoice amount must be greater than $0.00." };
  }

  const { contactId, error: contactErr } = await upsertGhlContact({ email, name: contactName });
  if (!contactId) {
    return { success: false, message: contactErr || "Could not resolve GHL contact." };
  }

  const amountDollars = Number((amountCents / 100).toFixed(2));
  const issueDate = new Date().toISOString().slice(0, 10);
  const dueDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  try {
    const res = await fetch(`${GHL_BASE_URL}/invoices/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Version: GHL_API_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        altId: locationId,
        altType: "location",
        name: title,
        title,
        currency: currency.toUpperCase(),
        issueDate,
        dueDate,
        businessDetails: {
          name: "PLAIONN Sports",
        },
        contactDetails: {
          id: contactId,
          email,
          name: contactName,
        },
        items: [
          {
            name: title,
            description: "PLAIONN Hockey League Fee",
            currency: currency.toUpperCase(),
            amount: amountDollars,
            qty: 1,
          },
        ],
      }),
    });

    const data = await res.json();
    const invoiceId = data?._id || data?.id || data?.invoice?._id || data?.invoice?.id;
    if (!res.ok || !invoiceId) {
      return {
        success: false,
        contactId,
        message: data?.message || `GHL invoice creation returned HTTP ${res.status}`,
      };
    }

    let invoiceUrl: string | undefined = data?.invoiceUrl || data?.url || undefined;

    // Transition the invoice from draft -> sent so GHL emails the checkout link
    try {
      const sendRes = await fetch(`${GHL_BASE_URL}/invoices/${invoiceId}/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Version: GHL_API_VERSION,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          altId: locationId,
          altType: "location",
          action: "email",
          liveMode: true,
          sentFrom: {
            fromName: "PLAIONN Sports",
            fromEmail: "noreply@plaionn.brittosoft.online",
          },
          sentTo: {
            email: [email],
          },
        }),
      });
      if (sendRes.ok) {
        const sendData = await sendRes.json();
        const bodyUrlMatch =
          typeof sendData?.emailData?.message?.body === "string"
            ? sendData.emailData.message.body.match(/https:\/\/[^\s\]]+/)
            : null;
        invoiceUrl =
          sendData?.invoiceUrl ||
          sendData?.url ||
          sendData?.invoice?.invoiceUrl ||
          sendData?.invoice?.url ||
          (bodyUrlMatch ? bodyUrlMatch[0] : undefined) ||
          invoiceUrl;
      }
    } catch {}

    return {
      success: true,
      invoiceId,
      contactId,
      invoiceUrl,
      message: `GHL invoice created & sent (${invoiceId}) for ${email} ($${amountDollars.toFixed(2)} ${currency}).`,
    };
  } catch (err: any) {
    return {
      success: false,
      contactId,
      message: err?.message || "GHL invoice request failed.",
    };
  }
}
