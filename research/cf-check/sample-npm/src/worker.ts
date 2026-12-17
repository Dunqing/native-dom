export interface Env { KV: KVNamespace }
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const key = new URL(req.url).pathname;
    await env.KV.put(key, "hello");
    return new Response(`stored:${await env.KV.get(key)}`);
  }
};
