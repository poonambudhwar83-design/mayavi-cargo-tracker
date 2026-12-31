import { neon } from "@neondatabase/serverless";
import { createHash, randomUUID } from "node:crypto";
import { readSession } from "../../../lib/mayaviAuth.js";
import {
  owner,
  applyStatementDefaults,
  transactions,
  checkFields,
} from "../../../lib/personalAccounts.mjs";
import officeCrypto from "officecrypto-tool";
import { parse, resolveRows } from "../../../lib/personalWorkbook.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error, status = 400) => reply({ error }, status);
async function handle(request) {
  try {
    const s = readSession(request);
    if (!owner(s)) return fail("Owner login required", 403);
    const sql = neon(
      process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.NEON_DATABASE_URL ||
        process.env.DATABASE_URL_UNPOOLED,
    );
    const [u] =
      await sql`SELECT username,role,branch_scope AS "branchScope",session_version,is_active FROM mayavi_users WHERE username=${s.username}`;
    if (
      !u?.is_active ||
      !owner(u) ||
      Number(u.session_version) !== s.sessionVersion
    )
      return fail("Please sign in again", 403);
    await sql`CREATE TABLE IF NOT EXISTS mayavi_personal_statements(id uuid PRIMARY KEY, owner text NOT NULL, digest text NOT NULL, title text NOT NULL, data jsonb NOT NULL, updated timestamptz DEFAULT now(), UNIQUE(owner,digest))`;
    const url = new URL(request.url),
      id = url.searchParams.get("id");
    if (request.method === "GET" && !id) {
      const history =
        await sql`SELECT id,title,updated FROM mayavi_personal_statements WHERE owner=${s.username} ORDER BY updated DESC`;
      return reply({ history });
    }
    if (request.method === "POST") {
      const title = url.searchParams.get("title") || "";
      const contentType = request.headers.get("content-type") || "";
      const multipart = contentType.startsWith("multipart/form-data;");
      if (
        !/\.xlsx?$/i.test(title) ||
        title.length > 255 ||
        (!multipart && contentType !== "application/octet-stream")
      )
        return fail("Choose an Excel statement.");
      if (multipart && request.headers.get("x-statement-upload") !== "1")
        return fail("Invalid upload.");
      const form = multipart ? await request.formData() : null;
      const file = multipart ? form.get("statement") : request;
      if (!file?.arrayBuffer) return fail("Missing statement.");
      const original = Buffer.from(await file.arrayBuffer());
      let bytes = original;
      if (
        bytes.length > 4000000 ||
        !(
          (bytes[0] === 80 && bytes[1] === 75) ||
          (bytes[0] === 208 && bytes[1] === 207)
        )
      )
        return fail("Please use a valid .xls or .xlsx under 4 MB.");
      if (bytes[0] === 208) {
        try {
          if (officeCrypto.isEncrypted(bytes)) {
            const password = form?.get("password");
            if (!password) return reply({ passwordRequired: true }, 422);
            bytes = await officeCrypto.decrypt(bytes, { password });
          }
        } catch {
          return reply(
            {
              passwordRequired: true,
              error: "Incorrect password or unsupported Excel protection.",
            },
            422,
          );
        }
      }
      const digest = createHash("sha256").update(bytes).digest("hex");
      await sql`CREATE TABLE IF NOT EXISTS mayavi_personal_workbooks (statement_id uuid PRIMARY KEY REFERENCES mayavi_personal_statements(id) ON DELETE CASCADE, workbook bytea NOT NULL)`;
      const source = original.toString("base64");
      const [saved] =
        await sql`SELECT data FROM mayavi_personal_statements WHERE owner=${s.username} AND digest=${digest}`;
      if (saved) {
        await sql`WITH stored AS (INSERT INTO mayavi_personal_workbooks(statement_id,workbook) SELECT id,decode(${source},'base64') FROM mayavi_personal_statements WHERE owner=${s.username} AND digest=${digest} ON CONFLICT(statement_id) DO NOTHING RETURNING statement_id)
        UPDATE mayavi_personal_statements SET data=jsonb_set(data,'{hasOriginal}','true'::jsonb) WHERE owner=${s.username} AND id IN (SELECT statement_id FROM stored)`;
        return reply({
          doc: { ...applyStatementDefaults(saved.data), hasOriginal: true },
          duplicate: true,
        });
      }
      let doc;
      try {
        doc = applyStatementDefaults(parse(bytes, randomUUID(), title));
        doc.hasOriginal = true;
      } catch (e) {
        return fail(e.message);
      }
      const data = JSON.stringify(doc);
      if (Buffer.byteLength(data) > 3900000)
        return fail("Statement too large. Upload a shorter date range.");
      const result =
        await sql`WITH inserted AS (INSERT INTO mayavi_personal_statements(id,owner,digest,title,data) VALUES (${doc.id},${s.username},${digest},${title},${data}::jsonb) ON CONFLICT(owner,digest) DO NOTHING RETURNING id)
        INSERT INTO mayavi_personal_workbooks(statement_id,workbook) SELECT id,decode(${source},'base64') FROM inserted RETURNING statement_id`;
      return result.length
        ? reply({ doc })
        : fail("Already imported. Reopen from history.", 409);
    }
    if (!/^[a-f0-9-]{36}$/i.test(id)) return fail("Invalid statement");
    if (request.method === "DELETE") {
      if (request.headers.get("content-type") !== "application/json")
        return fail("JSON required");
      const { version, confirmId } = await request.json();
      if (confirmId !== id || !Number.isSafeInteger(version))
        return fail("Confirm the selected statement.");
      const deleted =
        await sql`DELETE FROM mayavi_personal_statements WHERE id=${id} AND owner=${s.username} AND (data->>'version')=${String(version)} RETURNING id`;
      return deleted.length
        ? reply({ deleted: id })
        : fail(
            "Statement changed or no longer available. Reopen it first.",
            409,
          );
    }
    if (request.method === "GET" && url.searchParams.get("original") === "1") {
      const [file] =
        await sql`SELECT encode(w.workbook,'base64') AS source FROM mayavi_personal_workbooks w JOIN mayavi_personal_statements s ON s.id=w.statement_id WHERE s.owner=${s.username} AND s.id=${id}`;
      if (!file) return fail("Original workbook unavailable.", 404);
      return new Response(Buffer.from(file.source, "base64"), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment",
          "Cache-Control": "private, no-store",
        },
      });
    }
    const [record] =
      await sql`SELECT data FROM mayavi_personal_statements WHERE id=${id} AND owner=${s.username}`;
    if (!record) return fail("Statement unavailable", 404);
    const doc = applyStatementDefaults(record.data);
    if (request.method === "GET") return reply({ doc });
    if (request.headers.get("content-type") !== "application/json")
      return fail("JSON required");
    const { version, edits, decisions, rowId, fields } = await request.json(),
      rows = transactions(doc);
    if (rowId !== undefined) {
      const t = rows.find((r) => r.id === rowId);
      if (!t) return fail("Unknown transaction");
      try {
        checkFields(t, fields);
      } catch (e) {
        return fail(e.message);
      }
      t.fields = fields;
    } else if (doc.review?.length && !edits) {
      try {
        resolveRows(doc, decisions);
      } catch (e) {
        return fail(e.message);
      }
    } else {
      if (!edits || Object.keys(edits).length !== rows.length)
        return fail("Incomplete statement");
      for (const t of rows) {
        try {
          checkFields(t, edits[t.id]);
        } catch (e) {
          return fail(e.message);
        }
        t.fields = edits[t.id];
      }
    }
    doc.version++;
    const data = JSON.stringify(doc);
    if (Buffer.byteLength(data) > 3900000)
      return fail("Statement exceeds storage limit");
    const result =
      await sql`UPDATE mayavi_personal_statements SET data=${data}::jsonb,updated=now() WHERE owner=${s.username} AND id=${id} AND (data->>'version')::int=${doc.version - 1} AND (data->>'version')=${String(version)} RETURNING id`;
    return result.length
      ? reply(
          rowId !== undefined
            ? { version: doc.version, rowId, fields }
            : { doc },
        )
      : fail("Newer changes saved. Reopen the statement.", 409);
  } catch {
    return fail("Personal statement storage unavailable.", 503);
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
