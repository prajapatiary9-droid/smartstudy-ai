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

    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get("Content-Type") || "";
    if (!contentType.includes("text/html") || request.method !== "GET") return assetResponse;
    const html = await assetResponse.text();
    if (html.includes('id="nexora-studio-system"')) return new Response(html, assetResponse);
    const upgraded = html.replace(/<\\/head>/i, "<style id=\"nexora-studio-system\">\n:root{--nx-bg:#f5f7fc;--nx-surface:#fff;--nx-ink:#111a2e;--nx-muted:#68748a;--nx-line:#e5eaf3;--nx-primary:#5b5cf0;--nx-primary2:#8b5cf6;--nx-soft:#eef0ff;--nx-shadow:0 18px 55px rgba(25,35,75,.09);--nx-radius:22px;color-scheme:light}\n*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:90px}body{background:radial-gradient(ellipse at 12% 0%,rgba(112,105,255,.11),transparent 32rem),radial-gradient(ellipse at 90% 8%,rgba(40,190,190,.08),transparent 28rem),var(--nx-bg)!important;color:var(--nx-ink)!important;font-family:Inter,ui-sans-serif,system-ui,-apple-system,\"Segoe UI\",sans-serif!important;line-height:1.65;letter-spacing:-.012em}body:before{content:\"\";position:fixed;inset:0;pointer-events:none;z-index:-1;background-image:linear-gradient(rgba(92,100,145,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(92,100,145,.025) 1px,transparent 1px);background-size:34px 34px}\nheader{position:sticky!important;top:0;z-index:30;background:rgba(255,255,255,.86)!important;backdrop-filter:blur(18px);border-bottom:1px solid rgba(220,226,240,.85)!important;box-shadow:0 4px 24px rgba(30,40,80,.035)}header .nav{min-height:72px!important}.brand{font-weight:850!important;letter-spacing:-.045em!important;color:#171d36!important}.brand .mark,.brand-mark{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:12px;background:linear-gradient(135deg,var(--nx-primary),var(--nx-primary2))!important;color:white!important;box-shadow:0 7px 18px rgba(91,92,240,.27);font-weight:900}.nav a,.navlinks a{font-weight:650}\nmain{padding-bottom:64px!important}.wrap{width:min(1120px,calc(100% - 40px))!important;margin-inline:auto!important}.hero,.intro{padding:clamp(34px,6vw,76px) 0 30px!important}.hero h1,.intro h1{font-size:clamp(2.15rem,5vw,4rem)!important;line-height:1.06!important;letter-spacing:-.065em!important;font-weight:850!important;max-width:850px}.hero p,.intro p{font-size:clamp(1rem,1.6vw,1.16rem)!important;color:var(--nx-muted)!important;max-width:700px;line-height:1.8}.crumb,.eyebrow,.kicker{color:var(--nx-primary)!important;font-weight:800!important;letter-spacing:.09em!important;text-transform:uppercase;font-size:.75rem!important}\n.panel,.box,.calculator,.category,.tool-card,.result,.display{background:var(--nx-surface)!important;border:1px solid var(--nx-line)!important;border-radius:var(--nx-radius)!important;box-shadow:var(--nx-shadow)!important}.panel,.box{padding:clamp(20px,3vw,32px)!important}.panel h2,.box h2{font-weight:800!important;letter-spacing:-.035em!important}.grid,.layout,.categories{gap:18px!important}.category{padding:22px!important;transition:transform .2s,box-shadow .2s,border-color .2s!important}.category:hover,.panel:hover{transform:translateY(-2px);box-shadow:0 22px 60px rgba(25,35,75,.12)!important;border-color:#c9ccff!important}.emoji{display:grid;place-items:center;width:48px;height:48px;border-radius:15px;background:var(--nx-soft);font-size:1.35rem!important;margin-bottom:14px}\nbutton,.btn,.ghost,.back,.searchbox button{font:inherit!important;font-weight:750!important;border-radius:13px!important;min-height:44px;transition:transform .16s,box-shadow .16s,background .16s!important}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid rgba(91,92,240,.32)!important;outline-offset:3px}.btn,.searchbox button,.key.action{background:linear-gradient(135deg,var(--nx-primary),var(--nx-primary2))!important;color:#fff!important;border:0!important;box-shadow:0 9px 20px rgba(91,92,240,.2)!important}.btn:hover,.searchbox button:hover{transform:translateY(-1px);box-shadow:0 13px 25px rgba(91,92,240,.28)!important}.ghost,.back,.icon-btn,.theme,.tiny{background:#f1f3fb!important;color:#303a59!important;border:1px solid var(--nx-line)!important}.field,input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),select,textarea{max-width:100%;border:1px solid #dfe4ef!important;border-radius:13px!important;background:#fbfcff!important;color:var(--nx-ink)!important;padding:13px 15px!important;min-height:46px;font:inherit!important;box-shadow:inset 0 1px 2px rgba(20,30,60,.025)}textarea{min-height:150px;resize:vertical}label{font-weight:700!important;color:#3c4660}.status,.note,.hint{color:var(--nx-muted)!important;line-height:1.7}.status{padding:12px 14px;border-radius:12px;background:#f4f6fc;margin-top:14px}.result{padding:22px!important}.tabs{display:flex;flex-wrap:wrap;gap:8px}.tab{border:1px solid var(--nx-line)!important;background:#f4f6fc!important;color:#46516c!important;padding:9px 14px!important}.tab.active{background:var(--nx-soft)!important;color:var(--nx-primary)!important;border-color:#c9caff!important}\nfooter{border-top:1px solid var(--nx-line)!important;color:var(--nx-muted)!important;padding:28px 0!important;margin-top:44px!important;background:rgba(255,255,255,.5)!important}.searchbox{border:1px solid #dfe3f0!important;background:#fff!important;border-radius:18px!important;box-shadow:0 16px 42px rgba(30,40,80,.11)!important;padding:7px!important}.searchbox input{border:0!important;box-shadow:none!important;background:transparent!important}\n@media(max-width:700px){.wrap{width:min(100% - 28px,1120px)!important}.hero,.intro{padding-top:36px!important}.hero h1,.intro h1{font-size:2.35rem!important}.navlinks{gap:12px}.panel,.box{padding:19px!important}.row{flex-wrap:wrap}.row>*{max-width:100%}.categories{grid-template-columns:repeat(2,minmax(0,1fr))!important}}\n@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;transition:none!important;animation:none!important}}\n</style>" + "</head>");
    const headers = new Headers(assetResponse.headers);
    headers.delete("Content-Length");
    headers.set("Cache-Control", "public, max-age=300, s-maxage=900");
    return new Response(upgraded, { status: assetResponse.status, statusText: assetResponse.statusText, headers });
  }
};
