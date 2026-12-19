/**
 * @param {import("fastify").FastifyInstance} fastify
 * @param {{ pool: import("pg").Pool }} opts
 */
export default async function probes(fastify, { pool }) {
  fastify.get("/livez", () => ({ ok: true }));

  fastify.get("/readyz", async (_, reply) => {
    try {
      await pool.query("SELECT 1");
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });
}
