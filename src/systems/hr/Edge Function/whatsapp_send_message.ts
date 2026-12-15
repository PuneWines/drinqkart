import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAYTAPI_PRODUCT_ID = Deno.env.get("MAYTAPI_PRODUCT_ID")!;
const MAYTAPI_TOKEN = Deno.env.get("MAYTAPI_TOKEN")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { phone_id, to_number, message, message_type = "text", media_url, reply_to } = await req.json();

    if (!phone_id || !to_number || !message) {
      return new Response(JSON.stringify({ error: "Missing required parameters: phone_id, to_number, message" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 1. Prepare Maytapi request body
    const maytapiPayload: any = {
      to_number: to_number,
      type: message_type === "media" ? "media" : "text",
      message: message_type === "media" ? media_url : message,
    };

    if (reply_to) {
      maytapiPayload.reply_to = reply_to;
    }

    // 2. Call Maytapi Send API
    const maytapiRes = await fetch(
      `https://api.maytapi.com/api/${MAYTAPI_PRODUCT_ID}/${phone_id}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-maytapi-key": MAYTAPI_TOKEN,
        },
        body: JSON.stringify(maytapiPayload),
      }
    );

    const result = await maytapiRes.json();

    if (!result.success) {
      throw new Error(result.message || "Maytapi API failed to deliver message");
    }

    const { msgId, chatId } = result.data;
    const cid = chatId || `${to_number.replace("+", "").trim()}@c.us`;
    const cleanPhone = to_number.replace("+", "").trim();
    const nowIso = new Date().toISOString();

    // 3. Upsert Contact first so Foreign Key checks never fail for new numbers
    await supabase.from("whatsapp_contacts").upsert(
      {
        id: cid,
        phone_number: cleanPhone,
        name: cleanPhone,
        updated_at: nowIso,
      },
      { onConflict: "id" }
    );

    // 4. Upsert Conversation preview in `whatsapp_conversations`
    await supabase.from("whatsapp_conversations").upsert(
      {
        id: cid,
        contact_id: cid,
        phone_id: phone_id,
        last_message_text: message,
        last_message_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "id" }
    );

    // 5. Save sent message row in `whatsapp_messages`
    const { data: insertedMsg, error: dbErr } = await supabase
      .from("whatsapp_messages")
      .upsert(
        {
          id: msgId,
          conversation_id: cid,
          contact_id: cid,
          from_me: true,
          message_type: message_type,
          content: message,
          media_url: media_url || null,
          quoted_msg_id: reply_to || null,
          status: "sent",
          ack_code: 1,
          timestamp: nowIso,
        },
        { onConflict: "id" }
      )
      .select()
      .single();

    if (dbErr) console.error("Error inserting sent message to DB:", dbErr);

    return new Response(JSON.stringify({ success: true, data: insertedMsg }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Error sending WhatsApp message:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
