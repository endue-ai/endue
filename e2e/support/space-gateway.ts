import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

/** An isolated member gateway for the installed desk spec. Only this test's account can read it. */
export async function spaceGateway() {
  const token = randomUUID(),
    now = new Date().toISOString();
  const space = {
    id: "sp_native",
    key: "native",
    name: "Native collaboration",
    status: "active",
    created_at: now,
    updated_at: now,
  };
  const notes: {
    id: string;
    space_id: string;
    author: { kind: string; is_self: boolean };
    body: string;
    created_at: string;
  }[] = [];
  const projects = {
    items: [
      {
        id: "p_native",
        space_id: space.id,
        code: "QA",
        name: "Gateway project",
        revision: 1,
        status: "active",
        code_provisional: false,
        is_default: false,
        created_at: now,
        updated_at: now,
      },
    ],
    can_create: false,
  };
  const docs = {
    items: [
      {
        id: "doc_native",
        title: "Gateway notes",
        excerpt: "Verified",
        status: "active",
        visibility: "public",
        post_policy: "members",
        revision: 1,
        updated_at: now,
        can_edit: false,
      },
    ],
    total: 1,
    can_create: false,
    can_manage: false,
  };
  const members = [
    { user_id: "usr_reader", display_name: "Reader" },
    { user_id: "usr_owner", display_name: "Space owner", is_owner: true },
    { user_id: "usr_self", display_name: "Desk fixture" },
  ];
  let detail = {
    ...docs.items[0],
    id: "doc_native",
    space_id: space.id,
    body: "Shared notes",
    can_manage: true,
    created_by: { kind: "user", user_id: "usr_self" },
    people: [] as typeof members,
  };
  const server = createServer(async (req, res) => {
    const reply = (code: number, value: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.headers.authorization !== "Bearer " + token) {
      reply(401, { error: { code: "SIGNED_OUT", message: "Sign in." } });
      return;
    }
    const base = "/api/v1/spaces/sp_native";
    if (req.method === "PATCH" && pathname === base + "/documents/doc_native/settings") {
      let text = "";
      for await (const chunk of req) text += chunk;
      const access = JSON.parse(text) as { visibility?: string; people?: string[] };
      if (access.visibility !== "private" || access.people?.join() !== "usr_reader") {
        reply(422, {
          error: { code: "INVALID_GRANTS", message: "Choose the reader from the member roster." },
        });
        return;
      }
      detail = {
        ...detail,
        visibility: "private",
        people: members.filter((p) => p.user_id === "usr_reader"),
      };
      reply(200, { data: detail });
      return;
    }
    if (req.method === "POST" && pathname === base + "/lobby/messages") {
      let text = "";
      for await (const chunk of req) text += chunk;
      const { body, client_key } = JSON.parse(text) as { body: string; client_key: string };
      if (!client_key || !body?.trim()) {
        reply(400, {
          error: { code: "INVALID", message: "A message and retry key are required." },
        });
        return;
      }
      const msg = {
        id: "lb_native",
        space_id: space.id,
        author: { kind: "user", is_self: true },
        body,
        created_at: now,
      };
      notes.push(msg);
      reply(201, { data: { message: msg, replayed: false } });
      return;
    }
    if (req.method === "GET") {
      const reads: Record<string, unknown> = {
        "/api/v1/users/me": {
          id: "usr_self",
          email: "desk@example.invalid",
          display_name: "Desk fixture",
          status: "active",
          created_at: now,
        },
        "/api/v1/spaces": [space],
        [base]: space,
        [base + "/overview"]: {
          counts: { active_work_items: 0, open_attention_items: 0, results: 0 },
        },
        [base + "/rooms"]: [],
        [base + "/members"]: { data: { people: members } },
        [base + "/documents/doc_native"]: { data: detail },
        [base + "/projects"]: { data: projects },
        [base + "/documents"]: { data: docs },
        [base + "/lobby"]: {
          data: {
            space_id: space.id,
            items: notes,
            can_post: true,
            has_more: false,
            unread_count: 0,
          },
        },
        "/api/v1/agents": {
          items: [],
          pagination: { total: 0, page: 1, limit: 50, has_next_page: false },
        },
      };
      if (Object.hasOwn(reads, pathname)) {
        reply(200, reads[pathname]);
        return;
      }
    }
    reply(404, { error: { code: "NOT_FOUND", message: "Unknown fixture resource." } });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No fixture address.");
  return {
    url: `http://127.0.0.1:${address.port}`,
    token,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  };
}
