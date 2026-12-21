export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({
        status: "success",
        message: "SmartStudy AI backend is running"
      });
    }

    return env.ASSETS.fetch(request);
  }
};