export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ status: "success", message: "Nexora backend is running" });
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
