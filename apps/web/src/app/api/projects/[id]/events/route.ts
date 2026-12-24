import { and, eq } from "drizzle-orm";
import { db, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return new Response("Unauthorized", { status: 401 });

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
      });

      const send = (payload: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      for (let tick = 0; tick < 180 && !closed; tick++) {
        const [proj] = await db
          .select({
            id: projects.id,
            status: projects.status,
            progress: projects.progress,
            stageMessage: projects.stageMessage,
            errorMessage: projects.errorMessage,
          })
          .from(projects)
          .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)))
          .limit(1);

        if (!proj) {
          send({ status: "NOT_FOUND" });
          break;
        }
        send(proj);
        if (proj.status === "COMPLETED" || proj.status === "FAILED") {
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }

      if (!closed) controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
