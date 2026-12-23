export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ status: "success", message: "Nexora backend is running" });
    }

    if (url.pathname === "/api/feedback") {
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed." }, { status: 405, headers: { Allow: "POST" } });
      }
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
      if (!env.FEEDBACK_ENDPOINT || !/^https:\/\/formspree\.io\/f\/[A-Za-z0-9]+$/.test(env.FEEDBACK_ENDPOINT)) {
        return Response.json({ error: "Feedback delivery is not configured yet. Please try again later." }, { status: 503 });
      }
      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > 8192) return Response.json({ error: "Feedback is too large." }, { status: 413 });
      try {
        const body = await request.json();
        if (body.website) return Response.json({ success: true });
        const message = typeof body.message === "string" ? body.message.trim() : "";
        const startedAt = Number(body.startedAt);
        const rating = Number(body.rating);
        const type = typeof body.type === "string" ? body.type.slice(0, 60) : "General feedback";
        if (!message || message.length > 2000 || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
            !Number.isFinite(startedAt) || Date.now() - startedAt < 2500 || Date.now() - startedAt > 86400000) {
          return Response.json({ error: "Please check your feedback and try again." }, { status: 400 });
        }
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const cache = caches.default;
        const rateKey = new Request("https://nexora-feedback-rate-limit.invalid/" + encodeURIComponent(ip));
        if (await cache.match(rateKey)) return Response.json({ error: "Please wait a little before sending another message." }, { status: 429 });
        await cache.put(rateKey, new Response("1", { headers: { "Cache-Control": "max-age=60" } }));
        const delivery = await fetch(env.FEEDBACK_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ _subject: "Nexora website feedback", type, rating, message, website_name: "Nexora" })
        });
        if (!delivery.ok) {
          console.error("Feedback provider returned status", delivery.status);
          return Response.json({ error: "Feedback provider could not accept the message. Please try again later." }, { status: 502 });
        }
        return Response.json({ success: true });
      } catch (error) {
        console.error("Feedback submission failed:", error);
        return Response.json({ error: "Feedback could not be sent. Please try again later." }, { status: 400 });
      }
    }

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed." }, { status: 405, headers: { Allow: "POST" } });
      }
      if (!env.AI) {
        return Response.json({ error: "Nexora AI is not configured yet. Please try again later." }, { status: 503 });
      }
      try {
        const body = await request.json();
        if (!Array.isArray(body.messages) || body.messages.length === 0) {
          return Response.json({ error: "Please enter a message." }, { status: 400 });
        }
        const messages = body.messages.slice(-8).filter((item) =>
          item && ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string" && item.content.trim().length > 0 &&
          item.content.length <= 3000
        );
        if (!messages.length || messages[messages.length - 1].role !== "user") {
          return Response.json({ error: "Please send a valid message." }, { status: 400 });
        }
        const totalChars = messages.reduce((sum, item) => sum + item.content.length, 0);
        if (totalChars > 12000) {
          return Response.json({ error: "This conversation is too long. Start a new chat." }, { status: 413 });
        }
        const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
          messages: [
            {
              role: "system",
              content: "You are Nexora AI, the helpful assistant inside Nexora, an all-in-one digital workspace. Be clear, accurate, friendly, and concise. Support English and other languages when asked. Explain uncertainty and never invent sources or claim to browse the web. For important decisions, encourage checking reliable sources. Do not ask for passwords, private credentials, or sensitive personal information."
            },
            ...messages
          ],
          max_tokens: 600,
          temperature: 0.6
        });
        const answer = result && typeof result.response === "string" ? result.response.trim() : "";
        if (!answer) throw new Error("The AI returned an empty response.");
        return Response.json({ response: answer }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("Nexora AI request failed:", error);
        return Response.json({ error: "Nexora AI could not reply right now. Please try again shortly." }, { status: 502 });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
